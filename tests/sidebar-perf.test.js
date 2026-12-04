import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveKidsByParent, sidebarWatchNeedsRebind } from '../src/client/logic.js'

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