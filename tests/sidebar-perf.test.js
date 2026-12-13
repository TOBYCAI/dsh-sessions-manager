import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveKidsByParent, deriveKidsKindByParent, sidebarWatchNeedsRebind } from '../src/client/logic.js'

const lineage = (entries) => new Map(entries)

test('deriveKidsByParent counts only live subagents per parent', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['a2', { origin: 'subagent', parentSession: 'p1' }],
    ['a3', { origin: 'subagent', parentSession: 'p2' }],
    ['p1', { origin: 'user' }],
    ['b1', { origin: 'branch', parentSession: 'p1' }],
  ])
  const kids = deriveKidsByParent(map, null, new Set())
  assert.equal(kids.get('p1'), 2)
  assert.equal(kids.get('p2'), 1)
  assert.equal(kids.has('b1'), false)
})

test('trashed and purged subagents drop out of the badge count', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['a2', { origin: 'subagent', parentSession: 'p1' }],
    ['a3', { origin: 'subagent', parentSession: 'p1' }],
  ])
  const kids = deriveKidsByParent(map, new Set(['a2']), new Set(['a3']))
  assert.equal(kids.get('p1'), 1)
})

test('a parent whose every child is gone keeps no badge entry at all', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['a2', { origin: 'subagent', parentSession: 'p1' }],
  ])
  const kids = deriveKidsByParent(map, new Set(['a1', 'a2']), new Set())
  // 不是 0，而是压根没有这条：徽标据此整颗摘掉，而不是显示「0」。
  assert.equal(kids.has('p1'), false)
})

test('deriveKidsByParent tolerates missing lineage and malformed entries', () => {
  assert.equal(deriveKidsByParent(null, null, null).size, 0)
  assert.equal(deriveKidsByParent(undefined, null, null).size, 0)
  const map = lineage([
    ['x', null],
    ['y', { origin: 'subagent' }],
    ['z', { origin: 'subagent', parentSession: 'p9' }],
  ])
  const kids = deriveKidsByParent(map, null, null)
  assert.equal(kids.size, 1)
  assert.equal(kids.get('p9'), 1)
})

test('the derived map is stable for identical input, so a version cache is safe', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['a2', { origin: 'subagent', parentSession: 'p2' }],
  ])
  const first = deriveKidsByParent(map, new Set(), new Set())
  const second = deriveKidsByParent(map, new Set(), new Set())
  assert.deepEqual([...first], [...second])
})

test('sidebarWatchNeedsRebind: no root yet, or still parked on body, keeps looking', () => {
  const body = { isConnected: true }
  assert.equal(sidebarWatchNeedsRebind(null, body), true)
  assert.equal(sidebarWatchNeedsRebind(body, body), true)
})

test('sidebarWatchNeedsRebind: a connected tree root is left alone', () => {
  const body = { isConnected: true }
  assert.equal(sidebarWatchNeedsRebind({ isConnected: true }, body), false)
})

test('sidebarWatchNeedsRebind: a detached root rebinds immediately, not on the next tick', () => {
  const body = { isConnected: true }
  // 上游整树重挂后旧根脱离文档：细监听还挂在死节点上，侧栏会静默停摆。
  assert.equal(sidebarWatchNeedsRebind({ isConnected: false }, body), true)
})
// ---- DSH 0.3：徽标构成聚合 ---------------------------------------------------

test('deriveKidsKindByParent reports subagent / side / mixed per parent', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['s1', { origin: 'side', parentSession: 'p2' }],
    ['a2', { origin: 'subagent', parentSession: 'p3' }],
    ['s2', { origin: 'side', parentSession: 'p3' }],
    ['f1', { origin: null, parentSession: 'p1' }],
    ['r1', { origin: 'rewind', parentSession: 'p1' }],
  ])
  const kinds = deriveKidsKindByParent(map, null, new Set())
  assert.equal(kinds.get('p1'), 'subagent')
  assert.equal(kinds.get('p2'), 'side')
  assert.equal(kinds.get('p3'), 'mixed')
  // fork / rewind 不构成绑定子会话，不进构成表。
  assert.equal(kinds.has('f1'), false)
})

test('deriveKidsKindByParent uses the same trash/purge filter as the count', () => {
  const map = lineage([
    ['a1', { origin: 'subagent', parentSession: 'p1' }],
    ['s1', { origin: 'side', parentSession: 'p1' }],
  ])
  // 旁支被软删后，构成回落纯子代理——与计数同一份过滤口径。
  assert.equal(deriveKidsKindByParent(map, new Set(['s1']), new Set()).get('p1'), 'subagent')
  assert.equal(deriveKidsKindByParent(map, new Set(), new Set(['s1'])).get('p1'), 'subagent')
  assert.equal(deriveKidsKindByParent(map, new Set(['a1', 's1']), new Set()).has('p1'), false)
  assert.equal(deriveKidsKindByParent(null, null, null).size, 0)
})
