// 回归（承接 issue #36）：DSH 0.4 归档（含 stopActivity）只取消运行中的回合，不销毁普通会话的驻留 Agent。
// Web 端 resume 后又丢弃了 AgentHandle.dispose，写句柄仍被持有到进程退出，导致回收站彻底删除报 409。
// 本文件验证：
//   1) 移入回收站与彻底删除都会通过 releaseResidentAgent 释放驻留写句柄（已归档会话同样释放）；
//   2) 释放失败时不删日志文件、回收站条目保留可重试；
//   3) purge / purge-many 失败结果携带 code，供前端判断重试。
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Readable } from 'node:stream'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { releaseResidentAgent } from '../src/index.js'

const EFFECT_META = Symbol.for('cordis.effect')

// 模拟 Cordis Fiber 的 _disposables 项：函数上挂 Symbol.for('cordis.effect') 元数据。
function fakeFiberWithEffects(effectsByLabel) {
  const disposables = new Set()
  for (const [label, fn] of Object.entries(effectsByLabel)) {
    const wrapper = (...args) => fn(...args)
    wrapper[EFFECT_META] = { label, children: [] }
    disposables.add(wrapper)
  }
  return {
    _disposables: disposables,
    getEffects() { return [...disposables].map((d) => d[EFFECT_META]) },
  }
}

test('releaseResidentAgent invokes the matching lifecycle disposer once and is idempotent', async () => {
  let calls = 0
  const sid = 's-release'
  const fiber = fakeFiberWithEffects({
    'agentLoop.lifecycle(other)': () => { throw new Error('must not dispose other agent') },
    [`agentLoop.lifecycle(${sid})`]: async () => {
      calls++
      fiber._disposables.clear() // 与真实 teardown 一样移除自身 effect
    },
  })
  const ctx = { registry: { values: () => [{ fibers: [fiber] }] } }

  assert.equal(await releaseResidentAgent(ctx, sid), true)
  assert.equal(calls, 1)
  assert.equal(await releaseResidentAgent(ctx, sid), false)
  assert.equal(calls, 1)
  assert.equal(await releaseResidentAgent({}, sid), false, '无 registry 的宿主安全降级')
})

test('trash delete and purge release resident writers, and failed release keeps entry retryable', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-resident-purge-'))
  const trashDir = join(root, 'trash')
  await mkdir(trashDir, { recursive: true })
  process.env.DSH_SESSIONS_MANAGER_TRASH_DIR = trashDir
  process.env.DSH_SESSIONS_MANAGER_STAR_DIR = join(root, 'state')
  process.env.DSH_SESSIONS_MANAGER_PENDING_DIR = join(root, 'pending')
  t.after(async () => { await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }) })

  const { apply } = await import(`../src/index.js?resident=${Date.now()}`)
  const { projectKeyFor, encodeSegmentFor } = await import('../src/handle-era-paths.js')

  const archivedSet = new Set()
  const residentFibers = new Map() // sid -> fiber
  const writerClosed = new Set()
  let failReleaseSid = null

  // 模拟驻留 Agent：持有内存活跃标记与磁盘占用标记，只有 lifecycle disposer 才释放写锁。
  function addResident(sid, cwd) {
    const header = { id: sid, cwd, createdAt: 1, version: 4 }
    const sessionDir = join(root, projectKeyFor(cwd), encodeSegmentFor(sid))
    return { header, sessionDir }
  }

  async function writeLog(sessionDir) {
    await mkdir(sessionDir, { recursive: true })
    const logPath = join(sessionDir, 'session.v4.jsonl.zstd')
    await writeFile(logPath, 'placeholder')
    return logPath
  }

  const workspaceRegistry = {
    list: () => [{ id: 'ws1', attachSession: async () => {} }],
    get: (id) => (id === 'ws1' ? { id: 'ws1' } : undefined),
    resolveBySession: () => null,
    get archivedSessionIds() { return [...archivedSet] },
    archiveSession: async (sid, options) => {
      archivedSet.add(sid)
      assert.deepEqual(options, { stopActivity: true })
      // 官方 archiveSession(stopActivity) 只取消回合，不释放写句柄：此处故意不关闭 writer。
    },
    unarchiveSession: async (sid) => { archivedSet.delete(sid) },
    unpinSession: async () => {},
  }

  const sp = {
    root,
    capabilities: () => ({ delete: true }),
    async list() {
      return fixtures.filter((f) => existsSync(f.sessionDir)).map((f) => ({ header: f.header, revision: 'r1' }))
    },
    async stat(id) {
      const f = fixtures.find((item) => item.header.id === id)
      return f && existsSync(f.sessionDir) ? { header: f.header, revision: 'r1' } : undefined
    },
    async open(id, access) {
      if (access === 'write' && residentFibers.has(id)) {
        const e = new Error(`session "${id}" is already owned by an active write handle`)
        e.name = 'SessionAlreadyOwnedError'
        throw e
      }
      const f = fixtures.find((item) => item.header.id === id)
      return { header: f.header, inheritedEventCount: 0, async read() { return [] }, async close() {} }
    },
    async reserveDeletion(id) {
      if (residentFibers.has(id)) {
        const e = new Error(`session "${id}" is already owned by an active write handle`)
        e.name = 'SessionAlreadyOwnedError'
        throw e
      }
      const f = fixtures.find((item) => item.header.id === id)
      const dir = f && existsSync(f.sessionDir) ? f.sessionDir : null
      return {
        async delete() { if (dir) await rm(dir, { recursive: true, force: true }) },
        async release() {},
      }
    },
  }

  const domainState = { archivedSessionIds: [] }
  const routes = new Map()
  const ctx = {
    registry: { values: () => [{ fibers: [...residentFibers.values()] }] },
    workspaceRegistry,
    sessionPersistence: sp,
    sessionQuery: { readTitleSnapshots: async (ids) => ids.map(() => ({ status: 'rejected' })) },
    storageDomain: { get: () => ({ global: { get: () => domainState, set: async (next) => Object.assign(domainState, next) } }) },
    webServer: { register: (route) => { routes.set(route.path, route.handler); return () => {} } },
    get: () => null,
    effect: (fn) => fn(),
  }
  apply(ctx)

  function registerResident(sid, cwd) {
    const fixture = addResident(sid, cwd)
    fixtures.push(fixture)
    const fiber = fakeFiberWithEffects({
      [`agentLoop.lifecycle(${sid})`]: async () => {
        if (failReleaseSid === sid) throw new Error(`release failed for ${sid}`)
        writerClosed.add(sid)
        residentFibers.delete(sid)
        fiber._disposables.clear()
      },
    })
    residentFibers.set(sid, fiber)
    return fixture
  }

  const fixtures = []
  const cwd = join(root, 'ws')

  async function call(path, body = {}) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    let status = 200
    let text = ''
    const res = { writeHead: (value) => { status = value }, end: (value) => { text += value || '' } }
    await routes.get(path)(req, res)
    return { status, body: JSON.parse(text) }
  }

  await t.test('move to trash releases writer even if already archived, restore keeps data, purge then deletes', async () => {
    const sid = 's-trash-flow'
    const fixture = registerResident(sid, cwd)
    const logPath = await writeLog(fixture.sessionDir)
    archivedSet.add(sid) // 移入回收站前已处于归档态，但驻留 Agent 仍在

    const del = await call('/archived-sessions/delete', { sessionId: sid })
    assert.equal(del.status, 200, JSON.stringify(del.body))
    assert.ok(writerClosed.has(sid), '移入回收站必须释放驻留写句柄（即使此前已归档）')
    assert.ok(existsSync(logPath), '移入回收站不应删除磁盘日志')
    assert.ok(archivedSet.has(sid))

    // 释放后不持有写锁，可正常删除；删除后归档与回收站条目清理完成。
    const purge = await call('/archived-sessions/trash/purge', { sessionId: sid })
    assert.equal(purge.status, 200, JSON.stringify(purge.body))
    assert.equal(existsSync(fixture.sessionDir), false)
    assert.ok(!archivedSet.has(sid), '删除后应清理归档状态')
  })

  await t.test('trashed session that becomes resident again releases writer on purge without re-archiving', async () => {
    const sid = 's-reopened-in-trash'
    const first = registerResident(sid, cwd)
    await writeLog(first.sessionDir)
    assert.equal((await call('/archived-sessions/delete', { sessionId: sid })).status, 200)
    assert.ok(!residentFibers.has(sid), '移入回收站后已释放')

    // 模拟回收站中的会话后来又被重新打开，产生新的驻留 Agent 并重新持有写句柄：
    await writeLog(first.sessionDir)
    const fixture = registerResident(sid, cwd)

    let archiveCalls = 0
    const origArchive = workspaceRegistry.archiveSession
    workspaceRegistry.archiveSession = async (...args) => { archiveCalls++; return origArchive(...args) }
    const purge = await call('/archived-sessions/trash/purge', { sessionId: sid })
    workspaceRegistry.archiveSession = origArchive

    assert.equal(purge.status, 200, JSON.stringify(purge.body))
    assert.equal(archiveCalls, 0, '已归档条目无需重复归档')
    assert.ok(writerClosed.has(sid), 'purge 兜底释放了重新驻留的写句柄')
    assert.equal(existsSync(fixture.sessionDir), false)
  })

  await t.test('failed release keeps log and trash entry, and purge-many failure result carries code', async () => {
    // 模拟释放后仍被外部进程占用导致的 409（reserveDeletion 抛 already owned）：purge-many 需带 code。
    const sid = 's-ext-busy'
    const fixture = addResident(sid, cwd)
    fixtures.push(fixture)
    await writeLog(fixture.sessionDir)
    archivedSet.add(sid)
    // 先放入回收站（此会话未驻留，delete 直接成功）
    const del = await call('/archived-sessions/delete', { sessionId: sid })
    assert.equal(del.status, 200, JSON.stringify(del.body))

    // 外部进程持有写锁：模拟 reserveDeletion 始终抛 already owned
    const origReserve = sp.reserveDeletion
    sp.reserveDeletion = async () => {
      const e = new Error('session is already owned by another process')
      e.name = 'SessionAlreadyOwnedError'
      throw e
    }
    const batch = await call('/archived-sessions/trash/purge-many', { sessionIds: [sid] })
    sp.reserveDeletion = origReserve

    assert.equal(batch.status, 200)
    assert.equal(batch.body.purged, 0)
    assert.equal(batch.body.results[0].ok, false)
    assert.equal(batch.body.results[0].code, 'DSM_SESSION_BUSY', '失败项必须携带 DSM_SESSION_BUSY 供前端重试判断')
    assert.ok(existsSync(fixture.sessionDir), '删除失败时磁盘日志必须保留')
    const store = JSON.parse(readFileSync(join(trashDir, 'index.json'), 'utf8'))
    assert.ok(store.items.some((item) => item.sessionId === sid), '删除失败时回收站条目必须保留')
    assert.ok(!store.purgedSessionIds.includes(sid), 'mutateTrash 抛错不应落盘墓碑')
  })

  await t.test('releaseResidentAgent throwing aborts purge before deleting files', async () => {
    const sid = 's-release-throw'
    const fixture = registerResident(sid, cwd)
    await writeLog(fixture.sessionDir)
    const del = await call('/archived-sessions/delete', { sessionId: sid })
    assert.equal(del.status, 200)

    await writeLog(fixture.sessionDir)
    registerResident(sid, cwd) // 重新驻留
    failReleaseSid = sid
    const single = await call('/archived-sessions/trash/purge', { sessionId: sid })
    failReleaseSid = null

    assert.notEqual(single.status, 200)
    assert.ok(existsSync(fixture.sessionDir), '释放失败时不应删除日志文件')
  })
})
