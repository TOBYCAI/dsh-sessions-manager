// DSH 0.4（workspace 存储域 v3 / 环境模型）工作区归属回归测试。
//
// 覆盖两点：
//  1. 纯函数 hasEnvWorkspaceRegistry / wsMainDir / wsOfSession 在新旧注册表下的分流与边界；
//  2. 真实挂载 host apply() 后走 HTTP 路由：列表、归档列表、/workspaces 下拉、回收站恢复提示
//     在 Workspace.path === undefined、按 sessionIds 记账的注册表上不再误报「工作区已删」。
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Readable } from 'node:stream'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { hasEnvWorkspaceRegistry, wsMainDir, wsOfSession } from '../src/index.js'
import { projectKeyFor, encodeSegmentFor } from '../src/handle-era-paths.js'

let root
let routes
let domainState
let ownerBySession
let listSessions

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsm-env-ws-'))
  process.env.DSH_SESSIONS_MANAGER_TRASH_DIR = join(root, 'trash')
  process.env.DSH_SESSIONS_MANAGER_STAR_DIR = join(root, 'state')
  process.env.DSH_SESSIONS_MANAGER_PENDING_DIR = join(root, 'pending')
  await mkdir(process.env.DSH_SESSIONS_MANAGER_TRASH_DIR, { recursive: true })

  const cwdA = join(root, 'dir-a')
  const cwdB = join(root, 'dir-b')
  const cwdC = join(root, 'dir-c')
  await mkdir(cwdA, { recursive: true })
  await mkdir(cwdB, { recursive: true })
  await mkdir(cwdC, { recursive: true })

  // 0.4 真实形态：Workspace 只有 id / title / defaultEnvironmentId / sessionIds，没有 path。
  // 目录全部挂在 defaultEnvironmentId 对应的 environments 表里。
  const envDirs = {
    'env-a': [cwdA, join(root, 'dir-a-extra')],
    'env-b': [cwdB],
  }
  const wsA = { id: 'ws-a', title: '项目 A', defaultEnvironmentId: 'env-a', get sessionIds() { return [] } }
  const wsB = { id: 'ws-b', title: '项目 B', defaultEnvironmentId: 'env-b', get sessionIds() { return [] } }
  const entities = new Map([['ws-a', wsA], ['ws-b', wsB]])

  const registry = {
    // 故意不挂 path 字段，也不带旧版的 headers / sessionPaths / replaceHeaderIndex。
    list: () => [wsA, wsB],
    get: (id) => entities.get(id),
    environments: {
      mainDirectory: (envId) => {
        const dirs = envDirs[envId]
        if (!dirs) throw new Error('unknown environment: ' + envId)
        return dirs[0]
      },
      get: (envId) => (envDirs[envId] ? { id: envId, resources: envDirs[envId].map((path) => ({ kind: 'dir', path })) } : undefined),
    },
    resolveBySession: (sid) => {
      const wsId = ownerBySession.get(String(sid))
      return wsId ? entities.get(wsId) : undefined
    },
    archiveSession: async (sid) => { if (!domainState.archivedSessionIds.includes(sid)) domainState.archivedSessionIds.push(sid) },
    unarchiveSession: async (sid) => { domainState.archivedSessionIds = domainState.archivedSessionIds.filter((x) => x !== sid) },
  }

  domainState = { archivedSessionIds: ['s-ungrouped-archived'] }
  // s-a / s-archived 归属项目 A；s-b 归属项目 B；s-ungrouped / s-ungrouped-archived 无归属但带 cwd。
  ownerBySession = new Map([
    ['s-a', 'ws-a'],
    ['s-b', 'ws-b'],
    ['s-archived', 'ws-a'],
  ])

  const mkHeader = (id, cwd, title) => ({ id, cwd, title, createdAt: 1700000000000, version: 4, isSeeded: false })
  const headers = new Map([
    ['s-a', mkHeader('s-a', cwdA, '会话 A')],
    ['s-b', mkHeader('s-b', cwdB, '会话 B')],
    ['s-ungrouped', mkHeader('s-ungrouped', cwdA, '同目录未分组')],
    ['s-gone-cwd-same-as-a', mkHeader('s-gone-cwd-same-as-a', cwdA, '曾被删工作区的会话')],
    ['s-archived', mkHeader('s-archived', cwdC, '已归档会话 A')],
    ['s-ungrouped-archived', mkHeader('s-ungrouped-archived', cwdC, '未分组归档会话')],
  ])

  // 造最小日志文件供 locateVerified 的 stat 校验通过；仅回收站夹具需要。
  for (const id of ['s-a', 's-ungrouped']) {
    const p = join(root, projectKeyFor(headers.get(id).cwd), encodeSegmentFor(id), 'session.v4.jsonl.zstd')
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, 'log')
  }

  listSessions = () => [...headers.values()].map((header) => ({ header, revision: 'r1', sizeBytes: 3 }))

  const ctx = {
    workspaceRegistry: registry,
    sessionPersistence: {
      root,
      list: async () => listSessions(),
      stat: async (id) => headers.has(id) ? { header: headers.get(id), revision: 'r1', sizeBytes: 3 } : undefined,
      open: async (id, access) => {
        assert.equal(access, 'read')
        const header = headers.get(id)
        if (!header) throw new Error('missing ' + id)
        return { header, inheritedEventCount: 0, async read() { return [] }, async close() {} }
      },
      locate: (header) => {
        const p = join(root, projectKeyFor(header.cwd), encodeSegmentFor(header.id), 'session.v4.jsonl.zstd')
        return existsSync(p) ? { path: p } : null
      },
    },
    sessionQuery: {
      readTitleSnapshots: async (ids) => ids.map((id) => ({ status: 'fulfilled', value: { session: headers.get(id), title: { title: headers.get(id).title } } })),
    },
    storageDomain: { get: () => ({ global: { get: () => domainState, set: async (next) => Object.assign(domainState, next) } }) },
    webServer: { register: (route) => { routes.set(route.path, route.handler); return () => {} } },
    get: () => null,
    effect: (fn) => fn(),
  }
  routes = new Map()
  const { apply } = await import(`../src/index.js?wsenv=${Date.now()}`)
  apply(ctx)
})

after(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
})

async function call(path, body = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  let status = 200
  let text = ''
  const res = { writeHead: (value) => { status = value }, end: (value) => { text += value || '' } }
  await routes.get(path)(req, res)
  return { status, body: JSON.parse(text) }
}

test('hasEnvWorkspaceRegistry distinguishes env model from legacy registries', () => {
  assert.equal(hasEnvWorkspaceRegistry(null), false)
  assert.equal(hasEnvWorkspaceRegistry({ list: () => [] }), false)
  assert.equal(hasEnvWorkspaceRegistry({ environments: { mainDirectory: () => '/x' } }), false)
  assert.equal(hasEnvWorkspaceRegistry({
    environments: { mainDirectory: () => '/x' },
    resolveBySession: () => undefined,
  }), true)
})

test('wsMainDir reads legacy path first and falls back to environments.mainDirectory', () => {
  const legacyEnt = { id: 'w1', path: '/legacy/dir', defaultEnvironmentId: 'env-1' }
  assert.equal(wsMainDir({ environments: { mainDirectory: () => '/env/main' } }, legacyEnt), '/legacy/dir')
  assert.equal(wsMainDir({ environments: { mainDirectory: () => '/env/main' } }, { id: 'w1', defaultEnvironmentId: 'env-1' }), '/env/main')
  assert.equal(wsMainDir({ environments: { mainDirectory: () => { throw new Error('gone') } } }, { id: 'w1', defaultEnvironmentId: 'env-missing' }), null)
  assert.equal(wsMainDir({}, { id: 'w1' }), null)
})

test('wsOfSession in env model never falls back to cwd matching (ungrouped stays ungrouped)', () => {
  const wsA = { id: 'ws-a', title: 'A' }
  const legacyMap = { '/dir-a': { id: 'ws-legacy', title: 'Legacy A' } }
  const registry = {
    environments: { mainDirectory: (id) => '/dir-a' },
    resolveBySession: (sid) => (sid === 'owned' ? wsA : undefined),
  }
  assert.equal(wsOfSession(registry, legacyMap, 'owned', '/dir-a'), wsA)
  // cwd 与 wsA 主目录完全相同，但 sessionIds 未记账 → 必须返回 null 而不是按路径猜
  assert.equal(wsOfSession(registry, legacyMap, 'stranger', '/dir-a'), null)
  assert.equal(wsOfSession(registry, legacyMap, 'stranger', null), null)

  // 旧版注册表仍按 cwd 查 wsByPath
  assert.equal(wsOfSession({ list: () => [] }, legacyMap, 'any', '/dir-a').id, 'ws-legacy')
  assert.equal(wsOfSession({ list: () => [] }, legacyMap, 'any', '/unknown'), null)
})

test('/archived-sessions/sessions reports real workspace title by sessionIds and never workspaceGone in 0.4', async () => {
  // 先软删除一条会话进回收站测试恢复提示，然后恢复（在列表前做，避免干扰列表断言）。
  const del = await call('/archived-sessions/delete', { sessionId: 's-a' })
  assert.equal(del.status, 200)
  assert.equal(del.body.trashed, true)
  const restore = await call('/archived-sessions/trash/restore', { sessionId: 's-a' })
  assert.equal(restore.status, 200)
  assert.equal(restore.body.restored, true)
  assert.equal(restore.body.workspaceGone, false, '0.4 软删除未摘除 sessionIds，恢复不得报 workspaceGone')

  const res = await call('/archived-sessions/sessions', {})
  assert.equal(res.status, 200)
  const byId = new Map(res.body.items.map((it) => [it.sessionId, it]))
  assert.equal(byId.size, 6)

  assert.equal(byId.get('s-a').workspaceTitle, '项目 A')
  assert.equal(byId.get('s-a').workspaceId, 'ws-a')
  assert.equal(byId.get('s-a').workspaceGone, false)
  assert.equal(byId.get('s-a').hasWorkspace, true)

  assert.equal(byId.get('s-b').workspaceTitle, '项目 B')
  assert.equal(byId.get('s-b').workspaceId, 'ws-b')
  assert.equal(byId.get('s-b').workspaceGone, false)

  // 关键边界：cwd 恰好等于项目 A 主目录、但 sessionIds 未记账的会话 → 未分组而不是项目 A
  for (const id of ['s-ungrouped', 's-gone-cwd-same-as-a']) {
    const it = byId.get(id)
    assert.equal(it.workspaceId, null, id + ' must have null workspaceId')
    assert.equal(it.workspaceTitle, null, id + ' must have null workspaceTitle')
    assert.equal(it.hasWorkspace, false, id + ' must not count as belonging to the workspace at its cwd')
    assert.equal(it.workspaceGone, false, id + ' must not be labeled workspaceGone')
    assert.equal(it.workspacePath.endsWith('dir-a'), true, 'cwd is still reported for search/display')
  }

  // 已归档的会话同样按 sessionIds 找回工作区
  assert.equal(byId.get('s-archived').workspaceTitle, '项目 A')
  assert.equal(byId.get('s-archived').hasWorkspace, true)
  assert.equal(byId.get('s-ungrouped-archived').hasWorkspace, false)
  assert.equal(byId.get('s-ungrouped-archived').workspaceGone, false)
})

test('/archived-sessions/workspaces returns mainDirectory from environment resources', async () => {
  const res = await call('/archived-sessions/workspaces', {})
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.items, [
    { workspaceId: 'ws-a', title: '项目 A', path: root ? join(root, 'dir-a') : null },
    { workspaceId: 'ws-b', title: '项目 B', path: root ? join(root, 'dir-b') : null },
  ])
  for (const w of res.body.items) assert.notEqual(w.path, undefined)
})

test('legacy registry still uses ent.path and wsByPath (no regression on 0.2/0.3)', async () => {
  const cwd = join(root, 'legacy-dir')
  await mkdir(cwd, { recursive: true })
  const domain = { archivedSessionIds: [] }
  const legacyRoutes = new Map()
  const legacyRegistry = {
    list: () => [{ id: 'legacy-ws', title: '旧工作区', path: cwd }],
    archiveSession: async () => {},
  }
  const header = { id: 'legacy-s', cwd, createdAt: 1, version: 4 }
  const ctx = {
    workspaceRegistry: legacyRegistry,
    sessionPersistence: {
      root,
      list: async () => [{ header, revision: 'r1', sizeBytes: 2 }],
      open: async () => { throw new Error('not used') },
    },
    sessionQuery: { readTitleSnapshots: async () => [] },
    storageDomain: { get: () => ({ global: { get: () => domain, set: async (n) => Object.assign(domain, n) } }) },
    webServer: { register: (r) => { legacyRoutes.set(r.path, r.handler); return () => {} } },
    get: () => null,
    effect: (fn) => fn(),
  }
  const { apply } = await import(`../src/index.js?legacyws=${Date.now()}`)
  apply(ctx)
  const req = Readable.from([Buffer.from('{}')])
  let text = ''
  await legacyRoutes.get('/archived-sessions/sessions')(req, { writeHead() {}, end: (t) => { text += t || '' } })
  const it = JSON.parse(text).items.find((x) => x.sessionId === 'legacy-s')
  assert.ok(it)
  assert.equal(it.workspaceTitle, '旧工作区')
  assert.equal(it.workspaceGone, false)
  assert.equal(it.hasWorkspace, true)
})
