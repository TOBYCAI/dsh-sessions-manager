import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  findResidentLifecycleDisposer,
  lifecycleLabel,
  releaseResidentAgent,
} from '../src/compat/resident-agent.js'

// PR #38 的核心：DSH 0.4 里 `AgentHandle.dispose()` 只交给创建者，插件只能
// 通过 cordis 的 effect 元数据定位 `agentLoop.lifecycle(<sid>)` 的 disposer，
// 执行它才会走到 teardown（关掉 data.close()）。这里盯住定位与降级的边界。

const EFFECT_META = Symbol.for('cordis.effect')

function disposerFor(label, calls) {
  const fn = async () => { calls.push(label) }
  fn[EFFECT_META] = { label, children: [] }
  return fn
}

function ctxWith(disposables) {
  const fiber = { _disposables: new Set(disposables) }
  const runtime = { fibers: [fiber] }
  return { registry: { values: () => [runtime] } }
}

test('lifecycleLabel pins the upstream effect naming', () => {
  assert.equal(lifecycleLabel('abc'), 'agentLoop.lifecycle(abc)')
})

test('finds only the disposer whose label matches the target session', () => {
  const calls = []
  const mine = disposerFor(lifecycleLabel('s-1'), calls)
  const other = disposerFor(lifecycleLabel('s-2'), calls)
  const ctx = ctxWith([other, mine])
  assert.equal(findResidentLifecycleDisposer(ctx, 's-1'), mine)
  assert.equal(findResidentLifecycleDisposer(ctx, 's-2'), other)
  assert.equal(findResidentLifecycleDisposer(ctx, 's-3'), null)
})

test('ignores unlabeled disposables and entries without metadata', () => {
  const calls = []
  const plain = async () => { calls.push('plain') }
  const labeled = disposerFor(lifecycleLabel('s-1'), calls)
  const ctx = ctxWith([plain, labeled])
  assert.equal(findResidentLifecycleDisposer(ctx, 's-1'), labeled)
})

test('degrades to null when the host exposes no cordis registry', () => {
  assert.equal(findResidentLifecycleDisposer(null, 's-1'), null)
  assert.equal(findResidentLifecycleDisposer({}, 's-1'), null)
  assert.equal(findResidentLifecycleDisposer({ registry: {} }, 's-1'), null)
  // registry.values 抛错也不能把删除流程带崩
  const broken = { registry: { values: () => { throw new Error('boom') } } }
  assert.equal(findResidentLifecycleDisposer(broken, 's-1'), null)
})

test('releaseResidentAgent runs the matching disposer once and reports it', async () => {
  const calls = []
  const ctx = ctxWith([disposerFor(lifecycleLabel('s-1'), calls)])
  assert.equal(await releaseResidentAgent(ctx, 's-1'), true)
  assert.deepEqual(calls, ['agentLoop.lifecycle(s-1)'])
  // 会话没有驻留时是 no-op，不抛错
  assert.equal(await releaseResidentAgent(ctx, 'absent'), false)
  assert.deepEqual(calls, ['agentLoop.lifecycle(s-1)'])
})

test('prefers a public dispose on the live agent when the host grows one', async () => {
  const calls = []
  const published = []
  const ctx = ctxWith([disposerFor(lifecycleLabel('s-1'), calls)])
  ctx.get = (name) => (name === 'agents'
    ? { get: (id) => (id === 's-1' ? { dispose: async () => { published.push(id) } } : undefined) }
    : undefined)
  assert.equal(await releaseResidentAgent(ctx, 's-1'), true)
  assert.deepEqual(published, ['s-1'], '公开 dispose 优先')
  assert.deepEqual(calls, [], '不应再走私有 disposer')
})