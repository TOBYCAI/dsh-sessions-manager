import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPersistenceAdapter, normalizePersistenceList } from '../src/compat/persistence.js'
import { deriveSessionDir } from '../src/handle-era-paths.js'
import { buildSessionLog } from '../src/zstd-frame.js'

test('normalizes legacy headers and handle-era snapshots', () => {
  const legacy = { id: 'old', cwd: '/old' }
  const header = { id: 'new', cwd: '/new' }
  const entries = normalizePersistenceList([
    legacy,
    { header, revision: 'r1', sizeBytes: 42, eventCount: 3 },
    null,
    {},
  ])
  assert.deepEqual(entries.map((entry) => entry.id), ['old', 'new'])
  assert.equal(entries[0].header, legacy)
  assert.equal(entries[0].snapshot, null)
  assert.equal(entries[1].header, header)
  assert.equal(entries[1].sizeBytes, 42)
  assert.equal(entries[1].eventCount, 3)
  assert.equal(entries[1].revision, 'r1')
})

test('snapshot without a revision normalizes to a null revision', () => {
  const entries = normalizePersistenceList([{ header: { id: 'x' }, sizeBytes: 10 }])
  assert.equal(entries[0].revision, null)
})

test('pre-0.1.3 readFrom shape is unsupported: reads refuse instead of falling back', async () => {
  const adapter = createPersistenceAdapter({
    async list() { return [{ id: 's1' }] },
    async readFrom() { throw new Error('不该再被调用') },
  })
  assert.equal(adapter.kind, 'unsupported')
  assert.equal(adapter.hasStat, false)
  // 装配不炸（插件要能装载并诚实上报能力），但读取明确拒绝。
  await assert.rejects(() => adapter.readSession('s1', 4), /0\.2/)
  await assert.rejects(() => adapter.inspectSession('s1'), /0\.2/)
})

test('reads and always closes a SessionHandle', async () => {
  let closed = 0
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open(id, access) {
      assert.equal(access, 'read')
      return {
        header: { id }, inheritedEventCount: 7,
        async read(offset) { return [{ seq: offset }] },
        async close() { closed++ },
      }
    },
  })
  assert.equal(adapter.kind, 'session-handle')
  assert.deepEqual(await adapter.readSession('s2', 5), {
    meta: { id: 's2' }, inheritedEventCount: 7, events: [{ seq: 5 }],
  })
  assert.equal(closed, 1)
})

test('closes a SessionHandle when reading fails', async () => {
  let closed = 0
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() {
      return { async read() { throw new Error('broken') }, async close() { closed++ } }
    },
  })
  await assert.rejects(adapter.readSession('s3'), /broken/)
  assert.equal(closed, 1)
})

// ---- 有界 / 分段读取（SessionHandle.read(offset, length)）------------------

function chunkedHandle({ events, chunkSize, closed, failOn }) {
  return {
    header: { id: 'big' },
    inheritedEventCount: 0,
    async read(offset, length) {
      if (failOn && offset >= failOn) throw new Error('mid-chunk failure')
      return events.slice(offset, offset + (length ?? chunkSize))
    },
    async close() { closed.count++ },
  }
}

test('inspectSession folds a large log in bounded chunks and closes once', async () => {
  const closed = { count: 0 }
  const events = Array.from({ length: 7 }, (_, i) => ({ seq: i }))
  const calls = []
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() {
      return {
        header: { id: 'big' }, inheritedEventCount: 0,
        async read(offset, length) { calls.push([offset, length]); return events.slice(offset, offset + length) },
        async close() { closed.count++ },
      }
    },
  })
  const batches = []
  const summary = await adapter.inspectSession('big', {
    chunkSize: 3,
    onEvents: (batch, info) => batches.push({ batch, info }),
  })
  // 官方契约：read 返回「至多 length」；短读意味着已到日志末尾，无需再发空尾读。
  assert.deepEqual(calls, [[0, 3], [3, 3], [6, 3]], 'reads advance by offset+length and stop at the short tail')
  assert.equal(summary.eventCount, 7)
  assert.equal(summary.meta.id, 'big')
  assert.equal(closed.count, 1)
  assert.deepEqual(batches.map((b) => b.batch.length), [3, 3, 1])
  assert.deepEqual(batches.map((b) => b.info.offset), [0, 3, 6])
})

test('inspectSession closes the handle when a mid-stream chunk fails', async () => {
  const closed = { count: 0 }
  const events = Array.from({ length: 10 }, (_, i) => ({ seq: i }))
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() { return chunkedHandle({ events, closed, failOn: 4 }) },
  })
  await assert.rejects(adapter.inspectSession('big', { chunkSize: 2 }), /mid-chunk failure/)
  assert.equal(closed.count, 1)
})

test('inspectSession honors an AbortSignal and still closes the handle', async () => {
  const closed = { count: 0 }
  const events = Array.from({ length: 10 }, (_, i) => ({ seq: i }))
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() { return chunkedHandle({ events, closed }) },
  })
  // 预先取消：open 之前就该拒绝，handle 根本不被打开
  const preAborted = new AbortController()
  preAborted.abort()
  await assert.rejects(adapter.inspectSession('big', { chunkSize: 2, signal: preAborted.signal }), (e) => e.code === 'DSM_READ_ABORTED')

  // 流中途取消：onEvents 里 abort，下一块前停止
  const ac = new AbortController()
  let closedCount = 0
  const adapter2 = createPersistenceAdapter({
    async list() { return [] },
    async open() {
      return {
        header: { id: 'big' }, inheritedEventCount: 0,
        async read(offset, length) { return events.slice(offset, offset + length) },
        async close() { closedCount++ },
      }
    },
  })
  await assert.rejects(adapter2.inspectSession('big', {
    chunkSize: 2,
    signal: ac.signal,
    onEvents: (batch, info) => { if (info.offset >= 4) ac.abort() },
  }), (e) => e.code === 'DSM_READ_ABORTED')
  assert.equal(closedCount, 1, 'mid-stream abort must still close the handle')
  assert.equal(closed.count, 0, 'pre-aborted run never opened a handle')
})

test('inspectSession normalizes iterable (non-array) read results', async () => {
  let closed = 0
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() {
      return {
        header: { id: 'it' }, inheritedEventCount: 0,
        async read(offset, length) { return offset === 0 ? new Set([{ seq: 0 }]).values() : [] },
        async close() { closed++ },
      }
    },
  })
  const summary = await adapter.inspectSession('it', { chunkSize: 1 })
  assert.equal(summary.eventCount, 1)
  assert.equal(closed, 1)
})

test('readSession on handle-era service still returns the complete list', async () => {
  const events = Array.from({ length: 5 }, (_, i) => ({ seq: i }))
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() {
      return {
        header: { id: 'full' }, inheritedEventCount: 3,
        async read(offset, length) { return events.slice(offset, offset + length) },
        async close() {},
      }
    },
  })
  const r = await adapter.readSession('full', 0)
  assert.deepEqual(r.events, events)
  assert.equal(r.inheritedEventCount, 3)
})

test('statSession exposes the official lightweight observation', async () => {
  const snapshot = { header: { id: 'a', cwd: '/w' }, revision: 'r9', sizeBytes: 11, eventCount: 2 }
  const withStat = createPersistenceAdapter({ list: async () => [], stat: async (id) => id === 'a' ? snapshot : undefined })
  assert.deepEqual(await withStat.statSession('a'), normalizePersistenceList([snapshot])[0])
  assert.equal(await withStat.statSession('ghost'), null)
  const withoutStat = createPersistenceAdapter({ list: async () => [] })
  assert.equal(await withoutStat.statSession('a'), null)
})

test('rejects an invalid handle and closes what it got', async () => {
  let closed = 0
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open() { return { header: { id: 'x' }, async close() { closed++ } } }, // no read
  })
  await assert.rejects(adapter.inspectSession('x'), /无效的 SessionHandle/)
  assert.equal(closed, 1)
})

// 0.1.5 起 handle.read() 返回 { eventState, events }（不再是数组）。
// 这里曾因"未知形态静默当空数组"导致读取恒为空：移动用空事件重建日志，
// 把会话削成只剩头部的空壳（2026-09-10 实测两个会话被清空）。
test('reads the 0.1.5 handle shape { eventState, events }', async () => {
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open(id) {
      const batches = [
        { eventState: 'shared-frozen', events: [{ seq: 0 }, { seq: 1 }] },
        { eventState: 'shared-frozen', events: [] },
      ]
      let i = 0
      return {
        header: { id }, inheritedEventCount: 0,
        async read() { return batches[i++] ?? { eventState: 'shared-frozen', events: [] } },
        async close() {},
      }
    },
  })
  const result = await adapter.readSession('s1', 0)
  assert.deepEqual(result.events.map((e) => e.seq), [0, 1])
  // 分块 inspectSession 也必须折叠出事件
  const seen = []
  const summary = await adapter.inspectSession('s1', { onEvents: (batch) => { seen.push(...batch) } })
  assert.equal(summary.eventCount, 2)
  assert.deepEqual(seen.map((e) => e.seq), [0, 1])
})

test('an unknown read shape fails loudly instead of looking empty', async () => {
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    async open(id) {
      // 既不是数组、也没有 events 数组：必须报错，绝不能静默当空
      return { header: { id }, async read() { return { unexpected: true } }, async close() {} }
    },
  })
  await assert.rejects(adapter.readSession('s1', 0), (e) => e.code === 'DSM_READ_SHAPE_UNKNOWN')
})

test('zero-event inspection accepts a structurally valid empty JSONL log', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-empty-valid-'))
  try {
    const header = { id: 'empty', cwd: '/tmp/ws-empty', version: 4 }
    const dir = deriveSessionDir(root, header.cwd, header.id)
    const path = join(dir, 'session.v4.jsonl')
    await mkdir(dir, { recursive: true })
    await writeFile(path, JSON.stringify({ type: 'session', ...header }) + '\n')
    let closed = 0
    const adapter = createPersistenceAdapter({
      root, locate: () => ({ path }), async list() { return [] },
      async open() { return { header, async read() { return { events: [] } }, async close() { closed++ } } },
    })
    const summary = await adapter.inspectSession('empty')
    assert.equal(summary.eventCount, 0)
    assert.equal(closed, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('zero-event inspection accepts valid compressed records without inferring corruption', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-empty-zstd-valid-'))
  try {
    const header = { id: 'zero-valid', cwd: '/tmp/ws-empty', version: 4 }
    const dir = deriveSessionDir(root, header.cwd, header.id)
    const path = join(dir, 'session.v4.jsonl.zstd')
    await mkdir(dir, { recursive: true })
    await writeFile(path, buildSessionLog({ type: 'session', ...header }, [{ seq: 0, type: 'internal/event' }]))
    const adapter = createPersistenceAdapter({
      root, locate: () => ({ path }), async list() { return [] },
      async open() { return { header, async read() { return { events: [] } }, async close() {} } },
    })
    assert.equal((await adapter.inspectSession('zero-valid')).eventCount, 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('zero-event inspection rejects a torn zstd tail instead of classifying it as empty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-empty-torn-'))
  try {
    const header = { id: 'torn', cwd: '/tmp/ws-torn', version: 4 }
    const dir = deriveSessionDir(root, header.cwd, header.id)
    const path = join(dir, 'session.v4.jsonl.zstd')
    await mkdir(dir, { recursive: true })
    const raw = buildSessionLog({ type: 'session', ...header }, [{ seq: 0, type: 'user/message', data: {} }])
    await writeFile(path, raw.subarray(0, raw.length - 5))
    let closed = 0
    const adapter = createPersistenceAdapter({
      root, locate: () => ({ path }), async list() { return [] },
      async open() { return { header, async read() { return { events: [] } }, async close() { closed++ } } },
    })
    await assert.rejects(adapter.inspectSession('torn'), (e) => e.code === 'DSM_SESSION_LOG_CORRUPT')
    assert.equal(closed, 1, 'integrity failure still closes the official handle exactly once')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('verifyIntegrity rejects a valid-prefix read with a torn final frame', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-partial-torn-'))
  try {
    const header = { id: 'partial', cwd: '/tmp/ws-torn', version: 4 }
    const dir = deriveSessionDir(root, header.cwd, header.id)
    const path = join(dir, 'session.v4.jsonl.zstd')
    await mkdir(dir, { recursive: true })
    const raw = buildSessionLog({ type: 'session', ...header }, [{ seq: 0, type: 'session/title', data: {} }])
    await writeFile(path, raw.subarray(0, raw.length - 5))
    const adapter = createPersistenceAdapter({
      root, locate: () => ({ path }), async list() { return [] },
      async open() {
        return {
          header,
          async read(offset) { return offset === 0 ? [{ type: 'session/title' }] : [] },
          async close() {},
        }
      },
    })
    assert.equal((await adapter.inspectSession('partial')).eventCount, 1, '默认普通读取不做额外全量校验')
    await assert.rejects(
      adapter.inspectSession('partial', { verifyIntegrity: true }),
      (e) => e.code === 'DSM_SESSION_LOG_CORRUPT',
      '空白精判/详情/导出/迁移必须拒绝静默的部分日志',
    )
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('non-empty reads do not pay for physical integrity checks', async () => {
  const adapter = createPersistenceAdapter({
    async list() { return [] },
    locate() { throw new Error('non-empty read must not locate the physical log') },
    async open() {
      return {
        header: { id: 'fast' },
        async read(offset) { return offset === 0 ? [{ seq: 0 }] : [] },
        async close() {},
      }
    },
  })
  assert.equal((await adapter.inspectSession('fast', { chunkSize: 1 })).eventCount, 1)
})

// ---- locateVerified：官方 locate 不可信时必须落到磁盘纠偏 --------------------
// issue #22 现象 B / #26 现象 2 的真实现场：header.version 早已升到 4，磁盘上却
// 还是 8/28–9/7 那批 legacy 命名（session.jsonl.zstd）。官方 locate() 只按
// header.version 拼名字、从不看盘，采信它会让恢复报「日志已消失」，让彻底删除
// 对着空气 unlink 之后还写墓碑（假成功且条目不可回退）。
test('locateVerified refuses a stale official path and falls back to the on-disk generation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-locate-'))
  try {
    const id = 'legacy-session'
    const cwd = '/tmp/ws-legacy'
    const dir = deriveSessionDir(root, cwd, id)
    await mkdir(dir, { recursive: true })
    const legacyLog = join(dir, 'session.jsonl.zstd')
    await writeFile(legacyLog, 'zstd-bytes')

    const header = { id, cwd, version: 4 }
    const service = {
      root,
      // 官方 locate：拼出 v4 名字，但那个文件从未落过盘
      locate: () => ({ path: join(dir, 'session.v4.jsonl.zstd') }),
      async list() { return [{ header }] },
    }
    const located = await createPersistenceAdapter(service).locateVerified(header)
    assert.ok(located, 'must resolve the real generation instead of trusting a missing path')
    assert.equal(located.path, legacyLog)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('locateVerified prefers the official path when it really exists', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-locate-hit-'))
  try {
    const id = 'fresh-session'
    const cwd = '/tmp/ws-fresh'
    const dir = deriveSessionDir(root, cwd, id)
    await mkdir(dir, { recursive: true })
    const v4Log = join(dir, 'session.v4.jsonl.zstd')
    await writeFile(v4Log, 'zstd-bytes')

    const header = { id, cwd, version: 4 }
    const service = { root, locate: () => ({ path: v4Log }), async list() { return [{ header }] } }
    const located = await createPersistenceAdapter(service).locateVerified(header)
    assert.equal(located && located.path, v4Log)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('locateVerified reports nothing when neither the official path nor the directory exists', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsm-locate-miss-'))
  try {
    const header = { id: 'ghost', cwd: '/tmp/ws-gone', version: 4 }
    const service = { root, locate: () => ({ path: join(root, 'nowhere', 'session.v4.jsonl.zstd') }), async list() { return [] } }
    // 必须返回 null（无法确认），而不是把那个不存在的路径当答案交出去。
    assert.equal(await createPersistenceAdapter(service).locateVerified(header), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
