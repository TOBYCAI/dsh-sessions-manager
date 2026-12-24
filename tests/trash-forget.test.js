// issue #34：回收站里的幽灵条目（日志已被插件之外删除/移走）需要一个明确出口。
//
// 这条通道的风险不在「删不掉」，而在「太容易删」——如果它允许在日志仍然存在时
// 移除记录，就等于绕过彻底删除，把真实数据留成谁都看不见的孤儿。所以这里的
// 用例重点不是 happy path，而是两个拒绝分支。
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Readable } from 'node:stream'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

let root
let routes
let sp

const TRASH_INDEX = () => join(root, 'trash', 'index.json')

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsm-forget-'))
  process.env.DSH_SESSIONS_MANAGER_TRASH_DIR = join(root, 'trash')
  process.env.DSH_SESSIONS_MANAGER_STAR_DIR = join(root, 'state')
  process.env.DSH_SESSIONS_MANAGER_PENDING_DIR = join(root, 'pending')
  await mkdir(join(root, 'trash'), { recursive: true })
  // alive-1 的日志必须**真的存在**：拒绝分支靠 stat 命中说话，
  // 只写 originalPath 而不落文件，就会退化成「幽灵」而误判成可移除。
  await mkdir(join(root, 'gone'), { recursive: true })
  await writeFile(join(root, 'gone', 'session.v2.jsonl.zstd'), Buffer.from('zstd-frame-placeholder'))

  const { apply } = await import(`../src/index.js?forget=${Date.now()}`)
  routes = new Map()

  // 幽灵条目：originalPath 指向一个不存在的文件
  await writeFile(TRASH_INDEX(), JSON.stringify({
    schemaVersion: 3,
    settings: { retentionDays: 0 },
    items: [
      { sessionId: 'ghost-1', title: '幽灵', deletedAt: 1, originalPath: join(root, 'nowhere', 'session.v2.jsonl.zstd') },
      { sessionId: 'alive-1', title: '还在', deletedAt: 2, originalPath: join(root, 'gone', 'session.v2.jsonl.zstd') },
      { sessionId: 'known-1', title: '后端还认', deletedAt: 3, originalPath: join(root, 'gone2', 'session.v2.jsonl.zstd') },
    ],
    purgedSessionIds: [],
  }, null, 2))

  sp = {
    root,
    // 三个会话都不在 list 里：list 为空是「幽灵」与「后端仍认」的共同前提，
    // 差异由 stat 决定（后端索引滞后时会话仍能 stat 到 header）。
    async list() { return [] },
    async stat(id) {
      if (String(id) === 'known-1') {
        return { header: { id: 'known-1', cwd: join(root, 'ws-known'), createdAt: 1 }, revision: 'r', eventCount: 0 }
      }
      throw new Error('no such session')
    },
    // capabilities 需要 open 才判定 physicalPurge 可用；本用例不走到真实删除。
    async open() { throw new Error('not used') },
  }

  const ctx = {
    workspaceRegistry: {
      list: () => [],
      state: { archivedSessionIds: [] },
      archiveSession: async () => {},
      create: async () => { throw new Error('not used') },
      headers: new Map(),
      sessionPaths: new Map(),
      replaceHeaderIndex: async () => {},
      rebuildEntities() {},
    },
    sessionPersistence: sp,
    sessionQuery: { readTitleSnapshots: async () => [] },
    storageDomain: { get: () => ({ global: { get: () => ({}), set: async () => {} } }) },
    webServer: { register: (route) => { routes.set(route.path, route.handler); return () => {} } },
    get: () => null,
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

async function readStore() {
  return JSON.parse(await readFile(TRASH_INDEX(), 'utf8'))
}

test('forget: 缺少 sessionIds 直接 400', async () => {
  const { status } = await call('/archived-sessions/trash/forget', {})
  assert.equal(status, 400)
})

test('forget: 日志还在磁盘上时拒绝，条目保留', async () => {
  const { status, body } = await call('/archived-sessions/trash/forget', { sessionIds: ['alive-1'] })
  assert.equal(status, 200)
  assert.equal(body.forgotten, 0)
  assert.equal(body.results[0].code, 'DSM_SESSION_LOG_PRESENT')
  const store = await readStore()
  assert.ok(store.items.some((t) => t.sessionId === 'alive-1'), '被拒绝的条目必须留在回收站')
  assert.ok(!store.purgedSessionIds.includes('alive-1'), '被拒绝时不该写墓碑')
})

test('forget: 后端仍能读到该会话时拒绝（避免造出看不见的孤儿）', async () => {
  const { status, body } = await call('/archived-sessions/trash/forget', { sessionIds: ['known-1'] })
  assert.equal(status, 200)
  assert.equal(body.forgotten, 0)
  assert.equal(body.results[0].code, 'DSM_SESSION_STILL_KNOWN')
  const store = await readStore()
  assert.ok(store.items.some((t) => t.sessionId === 'known-1'))
})

test('forget: 确认日志不存在时移除记录并写墓碑', async () => {
  const { status, body } = await call('/archived-sessions/trash/forget', { sessionIds: ['ghost-1'] })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.forgotten, 1)
  assert.equal(body.results[0].ok, true)
  const store = await readStore()
  assert.ok(!store.items.some((t) => t.sessionId === 'ghost-1'), '条目应从回收站移除')
  assert.ok(store.purgedSessionIds.includes('ghost-1'), '必须写墓碑，防止该 id 回魂')
})

test('forget: 对不存在的条目报 404 而不是静默成功', async () => {
  const { body } = await call('/archived-sessions/trash/forget', { sessionIds: ['nope-404'] })
  assert.equal(body.forgotten, 0)
  assert.match(String(body.results[0].error), /找不到/)
})