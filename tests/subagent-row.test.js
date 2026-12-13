import test from 'node:test'
import assert from 'node:assert/strict'
import {
  kidsBadgeA11y,
  subRowLabel,
  subRowStaggerMs,
  subTreeHasColdTitle,
  subTreeWarming,
  SUB_ROW_STAGGER_MAX,
  SUB_ROW_STAGGER_MS,
} from '../src/client/logic.js'

// issue #32：子代理行显示成 `30b8551a…` 且行内空出一大片。根因是冷标题永远
// 不自愈，省略号又谎称「后面还有内容」。这几组 case 锁住三态语义、自愈判据
// 与动画预算——它们都是纯判定，不碰 DOM。

// ---- subRowLabel：三态呈现 ---------------------------------------------------
test('subRowLabel uses the real title as-is once it is known', () => {
  const r = subRowLabel({ title: '重构鉴权模块', sessionId: 'session-30b8551a-1111' })
  assert.equal(r.kind, 'title')
  assert.equal(r.text, '重构鉴权模块')
})

test('subRowLabel trims whitespace-only titles into the cold path', () => {
  assert.equal(subRowLabel({ title: '   ', sessionId: 'abcd1234ef', warming: true }).kind, 'skeleton')
  assert.equal(subRowLabel({ title: '', sessionId: 'abcd1234ef' }).kind, 'unnamed')
})

test('subRowLabel draws a skeleton while warming and keeps the id for hover', () => {
  const r = subRowLabel({ sessionId: 'session-30b8551a-9f2c-4b1e', warming: true })
  assert.equal(r.kind, 'skeleton')
  assert.equal(r.text, '')
  assert.equal(r.id, '30b8551a')
})

// 终态必须仍可区分：9 条未命名子代理如果都只写「未命名」，用户就没法挑了。
// 同时短 ID 不再带省略号——它是完整展示的短 id，不是被截断的标题。
test('subRowLabel unnamed fallback stays distinguishable and drops the fake ellipsis', () => {
  const a = subRowLabel({ sessionId: 'session-30b8551a-9f2c' })
  const b = subRowLabel({ sessionId: 'session-4d46c978-9f2c' })
  assert.equal(a.kind, 'unnamed')
  assert.equal(a.text, '未命名 · 30b8551a')
  assert.equal(b.text, '未命名 · 4d46c978')
  assert.notEqual(a.text, b.text)
  assert.ok(!a.text.includes('…'))
})

test('subRowLabel tolerates a missing session id', () => {
  assert.equal(subRowLabel({}).text, '未命名子代理')
  assert.equal(subRowLabel({ sessionId: null }).text, '未命名子代理')
  assert.equal(subRowLabel({ sessionId: 'abc' }).text, '未命名 · abc')
})

// ---- subTreeWarming：在途判定 ------------------------------------------------
// 本地重取在途也算在途，否则预热刚转空闲、新标题还在路上时会先闪一下「未命名」。
test('subTreeWarming counts server busy flags and an in-flight local refetch', () => {
  assert.equal(subTreeWarming({ warmPending: true }), true)
  assert.equal(subTreeWarming({ refinePending: true }), true)
  assert.equal(subTreeWarming({ status: 'loading' }), true)
  assert.equal(subTreeWarming({ status: 'ready' }), false)
  assert.equal(subTreeWarming(), false)
})

// ---- subTreeHasColdTitle：自愈判据 -------------------------------------------
test('subTreeHasColdTitle walks the whole tree, not just the top level', () => {
  assert.equal(subTreeHasColdTitle([{ title: 'a', children: [{ title: 'b' }] }]), false)
  assert.equal(subTreeHasColdTitle([{ title: 'a', children: [{ title: null }] }]), true)
  assert.equal(subTreeHasColdTitle([{ title: 'a', children: [{ title: 'b', children: [{ title: '' }] }] }]), true)
})

test('subTreeHasColdTitle treats an empty tree as nothing to heal', () => {
  assert.equal(subTreeHasColdTitle([]), false)
  assert.equal(subTreeHasColdTitle(null), false)
  assert.equal(subTreeHasColdTitle(undefined), false)
})

// ---- kidsBadgeA11y：徽标收紧后无障碍不降级 -----------------------------------
test('kidsBadgeA11y keeps the full meaning the compact pill dropped', () => {
  assert.equal(kidsBadgeA11y(9, false), '展开该会话的 9 个子代理')
  assert.equal(kidsBadgeA11y(9, true), '收起该会话的 9 个子代理')
})

// ---- subRowStaggerMs：动画预算 ------------------------------------------------
// 500 节点上限的树不能把入场排到几十秒，后面那些行会看起来像卡住。
test('subRowStaggerMs queues only the first rows and caps the rest', () => {
  assert.equal(subRowStaggerMs(0), 0)
  assert.equal(subRowStaggerMs(1), SUB_ROW_STAGGER_MS)
  assert.equal(subRowStaggerMs(SUB_ROW_STAGGER_MAX - 1), (SUB_ROW_STAGGER_MAX - 1) * SUB_ROW_STAGGER_MS)
  assert.equal(subRowStaggerMs(499), (SUB_ROW_STAGGER_MAX - 1) * SUB_ROW_STAGGER_MS)
})

test('subRowStaggerMs clamps negative and non-finite indexes to zero', () => {
  assert.equal(subRowStaggerMs(-3), 0)
  assert.equal(subRowStaggerMs(NaN), 0)
  assert.equal(subRowStaggerMs(undefined), 0)
})
// ---- DSH 0.3：旁支行文案 -----------------------------------------------------

test('subRowLabel names unnamed side conversations distinctly', () => {
  assert.equal(subRowLabel({ origin: 'side' }).text, '未命名旁支')
  assert.equal(subRowLabel({ sessionId: 'abcd1234ef', origin: 'side' }).text, '未命名 · abcd1234')
  // 三态语义与子代理共享：真标题 / 骨架不受 origin 影响。
  assert.equal(subRowLabel({ title: 'T', origin: 'side' }).kind, 'title')
  assert.equal(subRowLabel({ sessionId: 'abcd1234ef', warming: true, origin: 'side' }).kind, 'skeleton')
})

test('kidsBadgeA11y picks the noun by child composition', () => {
  assert.equal(kidsBadgeA11y(2, false, 'side'), '展开该会话的 2 个旁支')
  assert.equal(kidsBadgeA11y(3, true, 'mixed'), '收起该会话的 3 个子会话')
  assert.equal(kidsBadgeA11y(1, false, 'subagent'), '展开该会话的 1 个子代理')
  // kind 缺失回落 subagent：0.2 行为逐字节不变。
  assert.equal(kidsBadgeA11y(1, false), '展开该会话的 1 个子代理')
})
