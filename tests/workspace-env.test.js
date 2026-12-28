import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Readable } from 'node:stream'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// PR #35 回归：DSH 0.4 的 Workspace 实体没有 path，归属改由
// environments.mainDirectory(defaultEnvironmentId) 与 resolveBySession() 提供。
// 插件若继续按 cwd 反查，会把每个会话都标成「工作区已删」。

let root
let routes
let domainState
let mainDirectoryCalls

const SHARED_DIR = '/repo/shared'
const HEADERS = [
  { id: 's-owned', cwd: SHARED_DIR, title: '归属明确', createdAt: 1 },
  { id: 's-orphan', cwd: SHARED_DIR, title: '无人认领', createdAt: 2 },
  { id: 's-other', cwd: SHARED_DIR, title: '另一个工作区', createdAt: 3 },
]
// 两个工作区共用同一个主目录 —— 0.4 允许这种配置，正是「按 path 猜」失效的场景。
const WORKSPACES = {
  'ws-a': { id: 'ws-a', title: '工作区 A', defaultEnvironmentId: 'env-a' },
  'ws-b': { id: 'ws-b', title: '工作区 B', defaultEnvironmentId: 'env-b' },
}
const OWNERSHIP = { 's-owned': 'ws-a', 's-other': 'ws-b' } // s-orphan 刻意无归属

function attachWorkspaceMethods(workspace, directory) {
  workspace.directory = directory
  workspace.attachSession = async (sid) => { OWNERSHIP[sid] = workspace.id }
  workspace.detachSession = async (sid) => {
    if (OWNERSHIP[sid] === workspace.id) delete OWNERSHIP[sid]
  }
  return workspace
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsm-wsenv-'))
  process.env.DSH_SESSIONS_MANAGER_TRASH_DIR = join(root, 'trash')
  process.env.DSH_SESSIONS_MANAGER_STAR_DIR = join(root, 'state')
  process.env.DSH_SESSIONS_MANAGER_PENDING_DIR = join(root, 'pending')
  await mkdir(process.env.DSH_SESSIONS_MANAGER_TRASH_DIR, { recursive: true })
  await mkdir(process.env.DSH_SESSIONS_MANAGER_STAR_DIR, { recursive: true })
  await mkdir(process.env.DSH_SESSIONS_MANAGER_PENDING_DIR, { recursive: true })

  const { apply } = await import(`../src/index.js?test=${Date.now()}`)
  routes = new Map()
  domainState = { archivedSessionIds: [] }
  mainDirectoryCalls = 0
  for (const workspace of Object.values(WORKSPACES)) attachWorkspaceMethods(workspace, SHARED_DIR)
  const headerById = new Map(HEADERS.map((h) => [h.id, h]))
  const sessions = {
    get: (id) => (headerById.has(id) ? { id, header: headerById.get(id), events: [] } : undefined),
    list: () => HEADERS.map((h) => ({ id: h.id, header: h, events: [] })),
    flush: async () => true,
    store: new Map(),
  }
  const ctx = {
    workspaceRegistry: {
      list: () => Object.values(WORKSPACES),
      state: domainState,
      archiveSession: async (sid) => { if (!domainState.archivedSessionIds.includes(sid)) domainState.archivedSessionIds.push(sid) },
      unarchiveSession: async (sid) => { domainState.archivedSessionIds = domainState.archivedSessionIds.filter((x) => x !== sid) },
      // 0.4 的归属查询：只认记账，不看 cwd。
      resolveBySession: (sid) => WORKSPACES[OWNERSHIP[sid]],
      get: (id) => WORKSPACES[id],
      create: async (path) => {
        const workspace = attachWorkspaceMethods({
          id: 'ws-created', title: '新建工作区', defaultEnvironmentId: 'env-created',
        }, path)
        WORKSPACES[workspace.id] = workspace
        return workspace
      },
      // 0.4 的路径来源：实体字段没了，只能问 environments。
      environments: {
        mainDirectory: (envId) => {
          mainDirectoryCalls += 1
          const hit = Object.values(WORKSPACES).find((w) => w.defaultEnvironmentId === envId)
          return hit ? hit.directory : null
        },
      },
    },
    sessionPersistence: {
      root,
      list: async () => HEADERS,
      locate: () => null,
      open: async (sid) => (headerById.has(sid)
        ? { header: headerById.get(sid), async read() { return [] }, async close() {} }
        : (() => { throw new Error('missing') })()),
    },
    sessionQuery: {
      readTitleSnapshot: async (id) => ({ session: headerById.get(id), title: { title: headerById.get(id)?.title } }),
      readTitleSnapshots: async (ids) => ids.map((id) => ({ status: 'fulfilled', value: { session: headerById.get(id), title: { title: headerById.get(id)?.title } } })),
    },
    storageDomain: { get: () => ({ global: { get: () => domainState, set: async (next) => Object.assign(domainState, next) } }) },
    webServer: { register: (route) => { routes.set(route.path, route.handler); return () => {} } },
    get: (name) => (name === 'sessions' ? sessions : null),
    effect: (fn) => fn(),
  }
  apply(ctx)
})

after(async () => { await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }) })

async function call(path, body = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  let status = 200
  let text = ''
  const res = { writeHead: (value) => { status = value }, end: (value) => { text += value || '' } }
  await routes.get(path)(req, res)
  return { status, body: JSON.parse(text) }
}

async function listSessions() {
  const r = await call('/archived-sessions/sessions', {})
  assert.equal(r.status, 200)
  return r.body.items || r.body.sessions || []
}

test('0.4 归属按 resolveBySession 输出 workspaceId，而不是按 cwd 反查', async () => {
  const items = await listSessions()
  const owned = items.find((it) => it.sessionId === 's-owned')
  assert.ok(owned, '应返回 s-owned')
  assert.equal(owned.workspaceId, 'ws-a')
  assert.equal(owned.workspaceTitle, '工作区 A')
  assert.equal(owned.workspaceGone, false)
  assert.equal(owned.hasWorkspace, true)

  // 同一主目录下的另一工作区不能被串成 ws-a
  const other = items.find((it) => it.sessionId === 's-other')
  assert.equal(other.workspaceId, 'ws-b')
  assert.equal(other.workspaceTitle, '工作区 B')
})

test('0.4 拿不到归属时不误报「工作区已删」', async () => {
  const items = await listSessions()
  const orphan = items.find((it) => it.sessionId === 's-orphan')
  assert.ok(orphan, '应返回 s-orphan')
  // 这是 PR #35 的核心：cwd 有值但注册表没有归属 → 旧代码 workspaceGone=true，
  // 于是整屏会话都被标成「工作区已删」。
  assert.equal(orphan.workspaceGone, false)
  assert.equal(orphan.workspaceId, null)
  assert.equal(orphan.hasWorkspace, false)
})

test('0.4 工作区列表的 path 走 environments.mainDirectory', async () => {
  const r = await call('/archived-sessions/workspaces', {})
  assert.equal(r.status, 200)
  const items = r.body.items || []
  assert.equal(items.length, 2)
  for (const it of items) {
    assert.equal(it.path, SHARED_DIR, '实体没有 path 时必须由 mainDirectory 补上')
    assert.ok(it.workspaceId)
  }
  assert.ok(mainDirectoryCalls > 0, '应当真的问了 environments')
})

test('0.4 targetPath 移动会创建并归属新工作区，不再误丢路径参数', async () => {
  const targetPath = join(root, 'new-workspace')
  const r = await call('/archived-sessions/move', { sessionId: 's-orphan', targetPath })
  assert.equal(r.status, 200, r.body.error)
  assert.equal(r.body.moved, true)
  assert.equal(r.body.workspaceId, 'ws-created')
  assert.equal(OWNERSHIP['s-orphan'], 'ws-created')

  const orphan = (await listSessions()).find((it) => it.sessionId === 's-orphan')
  assert.equal(orphan.workspaceId, 'ws-created')
  assert.equal(orphan.workspaceTitle, '新建工作区')
  const workspaces = await call('/archived-sessions/workspaces')
  const created = workspaces.body.items.find((it) => it.workspaceId === 'ws-created')
  assert.ok(created)
  assert.ok(created.path.endsWith('new-workspace'))
})

test('0.4 按 workspace id 移动会先脱离旧归属再接入新归属', async () => {
  const r = await call('/archived-sessions/move', { sessionId: 's-owned', targetWorkspaceId: 'ws-b' })
  assert.equal(r.status, 200, r.body.error)
  assert.equal(r.body.moved, true)
  assert.equal(r.body.workspaceId, 'ws-b')
  assert.equal(OWNERSHIP['s-owned'], 'ws-b')

  const again = await call('/archived-sessions/move', { sessionId: 's-owned', targetWorkspaceId: 'ws-b' })
  assert.equal(again.status, 200)
  assert.equal(again.body.already, true)
})