import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_MAX_TITLE,
  VERDICT,
  classify,
  createShadowProbe,
  normalizeTitle,
  pickSamples,
  summarize,
} from '../src/shadow-read.js'

const NOW = 1_800_000_000_000

function fulfilled(id, title) {
  return { status: 'fulfilled', value: { session: { id }, title } }
}

function items(list) {
  return list.map(([sessionId, title]) => ({ sessionId, title }))
}

test('normalizeTitle: 非字符串与空白一律视为无标题', () => {
  assert.equal(normalizeTitle(null), null)
  assert.equal(normalizeTitle(undefined), null)
  assert.equal(normalizeTitle(''), null)
  assert.equal(normalizeTitle('   '), null)
  assert.equal(normalizeTitle(42), null)
})

test('normalizeTitle: 正常标题去首尾空白后原样返回', () => {
  assert.equal(normalizeTitle('  修复回收站  '), '修复回收站')
})

test('normalizeTitle: 超长标题截断并加省略号，阈值内不动', () => {
  const exact = 'a'.repeat(DEFAULT_MAX_TITLE)
  assert.equal(normalizeTitle(exact), exact)
  const long = 'b'.repeat(DEFAULT_MAX_TITLE + 10)
  const out = normalizeTitle(long)
  assert.equal(out.length, DEFAULT_MAX_TITLE + 1)
  assert.ok(out.endsWith('…'))
})

test('classify: 五种结论覆盖', () => {
  assert.equal(classify(null, null), VERDICT.BOTH_NULL)
  assert.equal(classify('标题', '标题'), VERDICT.EQUAL)
  assert.equal(classify('旧标题', '新标题'), VERDICT.DIFFER)
  assert.equal(classify('缓存里的标题', null), VERDICT.FAST_ONLY)
  assert.equal(classify(null, '预热本该补上的标题'), VERDICT.SLOW_ONLY)
})

test('classify: 截断后相同即视为一致', () => {
  const head = 'c'.repeat(DEFAULT_MAX_TITLE)
  // 两条都超长、前 80 字符相同 → 截断到同一展示值，结论应是一致。
  assert.equal(classify(head + 'X', head + 'Y'), VERDICT.EQUAL)
})

test('summarize: 计数与样本上限', () => {
  const records = [
    { verdict: VERDICT.EQUAL, sessionId: 'a' },
    { verdict: VERDICT.DIFFER, sessionId: 'b', fast: 'f', slow: 's' },
    { verdict: VERDICT.DIFFER, sessionId: 'c', fast: 'f2', slow: 's2' },
    { verdict: VERDICT.SLOW_ONLY, sessionId: 'd' },
    { verdict: 'unknown', sessionId: 'e' },
  ]
  const out = summarize(records)
  assert.equal(out.total, 4)
  assert.equal(out.counts[VERDICT.EQUAL], 1)
  assert.equal(out.counts[VERDICT.DIFFER], 2)
  assert.equal(out.counts[VERDICT.SLOW_ONLY], 1)
  assert.equal(out.differing, 3)
  assert.equal(out.samples[VERDICT.DIFFER].length, 2)
  assert.equal(summarize([]).total, 0)
  assert.equal(summarize(null).total, 0)
})

test('pickSamples: 优先挑快链缺标题的会话，再补正常样本', () => {
  const list = items([
    ['has-1', '有标题'],
    ['missing-1', null],
    ['has-2', '也有标题'],
    ['missing-2', null],
  ])
  const picked = pickSamples(list, 3)
  assert.deepEqual(picked.map((it) => it.sessionId), ['missing-1', 'missing-2', 'has-1'])
  assert.equal(pickSamples(list, 0).length, 0)
  assert.equal(pickSamples(null, 3).length, 0)
})

test('probe: 关闭时零动作', async () => {
  const probe = createShadowProbe({ enabled: false, now: () => NOW })
  const out = await probe.observe(items([['a', 'x']]))
  assert.equal(out.skipped, 'disabled')
  assert.equal(probe.report().enabled, false)
})

test('probe: 无 sessionQuery 时跳过', async () => {
  const probe = createShadowProbe({ enabled: true, query: () => undefined, now: () => NOW })
  const out = await probe.observe(items([['a', 'x']]))
  assert.equal(out.skipped, 'no-query')
})

test('probe: 正常一轮写入对照结论并落盘', async () => {
  const lines = []
  const probe = createShadowProbe({
    enabled: true,
    now: () => NOW,
    writeLine: async (line) => { lines.push(line) },
    query: () => ({
      readTitleSnapshots: async (ids) => ids.map((id) => (id === 'same'
        ? fulfilled(id, '一致标题')
        : fulfilled(id, '权威标题'))),
    }),
  })
  const out = await probe.observe(items([['same', '一致标题'], ['diff', '过期标题']]))
  assert.equal(out.checked, 2)
  assert.equal(lines.length, 2)
  const parsed = lines.map((line) => JSON.parse(line))
  assert.equal(parsed[0].verdict, VERDICT.EQUAL)
  assert.equal(parsed[1].verdict, VERDICT.DIFFER)
  const report = probe.report()
  assert.equal(report.rounds, 1)
  assert.equal(report.totals[VERDICT.EQUAL], 1)
  assert.equal(report.totals[VERDICT.DIFFER], 1)
  assert.equal(report.differing, 1)
})

test('probe: rejected 结果不参与统计，避免误判为无标题', async () => {
  const lines = []
  const probe = createShadowProbe({
    enabled: true,
    now: () => NOW,
    writeLine: async (line) => { lines.push(line) },
    query: () => ({
      readTitleSnapshots: async () => [
        { status: 'rejected', reason: new Error('boom') },
        fulfilled('ok', null),
      ],
    }),
  })
  await probe.observe(items([['failed', '快链标题'], ['ok', '快链标题']]))
  // 只剩 ok 一条，且权威为空、快链有值 → fast-only
  assert.equal(lines.length, 1)
  assert.equal(JSON.parse(lines[0]).verdict, VERDICT.FAST_ONLY)
})

test('probe: 两轮之间按 intervalMs 限流', async () => {
  let clock = NOW
  const probe = createShadowProbe({
    enabled: true,
    now: () => clock,
    intervalMs: 1000,
    writeLine: async () => {},
    query: () => ({ readTitleSnapshots: async (ids) => ids.map((id) => fulfilled(id, 'x')) }),
  })
  assert.equal((await probe.observe(items([['a', 'x']]))).checked, 1)
  assert.equal((await probe.observe(items([['a', 'x']]))).skipped, 'throttled')
  clock += 1500
  assert.equal((await probe.observe(items([['a', 'x']]))).checked, 1)
  assert.equal(probe.report().rounds, 2)
})

test('probe: 权威读整体失败时只计错误，不写错误结论', async () => {
  const lines = []
  const probe = createShadowProbe({
    enabled: true,
    now: () => NOW,
    writeLine: async (line) => { lines.push(line) },
    query: () => ({ readTitleSnapshots: async () => { throw new Error('cancel') } }),
  })
  const out = await probe.observe(items([['a', 'x']]))
  assert.equal(out.skipped, 'error')
  assert.equal(lines.length, 0)
  assert.equal(probe.report().errors, 1)
})

test('probe: 单轮取样量受 maxPerRound 限制', async () => {
  const seen = []
  const probe = createShadowProbe({
    enabled: true,
    now: () => NOW,
    maxPerRound: 2,
    writeLine: async () => {},
    query: () => ({
      readTitleSnapshots: async (ids) => {
        seen.push(ids.length)
        return ids.map((id) => fulfilled(id, 'x'))
      },
    }),
  })
  await probe.observe(items([['a', 'x'], ['b', 'x'], ['c', 'x'], ['d', 'x']]))
  assert.deepEqual(seen, [2])
})