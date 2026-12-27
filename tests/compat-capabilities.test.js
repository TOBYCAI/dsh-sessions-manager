import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectCapabilities, requireCapability } from '../src/compat/capabilities.js'

const fullWorkspace = () => ({
  archiveSession() {}, headers: new Map(), sessionPaths: new Map(), replaceHeaderIndex() {},
})

test('pre-0.1.3 readFrom/locate shape is reported unsupported, never silently degraded', () => {
  const value = detectCapabilities({
    persistence: { readFrom() {}, locate() {} }, workspaceRegistry: fullWorkspace(),
  })
  assert.equal(value.persistence, 'unsupported')
  for (const key of ['readInspection', 'softTrash', 'restoreIndexedSession', 'physicalPurge', 'relocateSession']) {
    assert.equal(value.actions[key].available, false, key)
    assert.match(value.actions[key].reason, /0\.2/, key)
  }
  // 归档只依赖 workspaceRegistry，与持久化代际无关，仍然可用。
  assert.equal(value.actions.archive.available, true)
})

test('SessionHandle shape: root derivable enables purge/move, otherwise degrade with reason', () => {
  // 无 root 实例字段：整体降级，理由说明「无法确认存储根目录」。
  const gated = detectCapabilities({ persistence: { open() {}, stat() {} }, workspaceRegistry: { archiveSession() {} } })
  assert.equal(gated.persistence, 'session-handle')
  assert.equal(gated.actions.readInspection.available, true)
  assert.equal(gated.actions.archive.available, true)
  assert.equal(gated.actions.softTrash.available, true)
  assert.equal(gated.actions.physicalPurge.available, false)
  assert.equal(gated.actions.relocateSession.available, false)
  assert.match(gated.actions.physicalPurge.reason, /存储根目录/)
  // restore 不再无条件宣称可用，但 stat 存在 → 可校验 → 可用
  assert.equal(gated.actions.restoreIndexedSession.available, true)

  // root 可推导 + workspaceRegistry 内部结构在位：物理删除与移动恢复可用
  // （2026-09-06 用户决策：沿用半官方私有路径路线，守卫见 handle-era-paths.js）。
  const enabled = detectCapabilities({
    persistence: { open() {}, stat() {}, root: '/tmp/dsh-sessions' },
    workspaceRegistry: fullWorkspace(),
  })
  assert.equal(enabled.actions.physicalPurge.available, true)
  assert.equal(enabled.actions.relocateSession.available, true)
  assert.equal(enabled.actions.purge.available, true)
  assert.equal(enabled.actions.move.available, true)

  // root 可推导但缺 workspaceRegistry 内部结构：移动降级、删除仍可用。
  const noRegistry = detectCapabilities({
    persistence: { open() {}, stat() {}, root: '/tmp/dsh-sessions' },
    workspaceRegistry: { archiveSession() {} },
  })
  assert.equal(noRegistry.actions.physicalPurge.available, true)
  assert.equal(noRegistry.actions.relocateSession.available, false)
  assert.match(noRegistry.actions.relocateSession.reason, /工作区注册表/)
})

test('restoreIndexedSession is unavailable when existence cannot be verified', () => {
  const value = detectCapabilities({ persistence: {}, workspaceRegistry: {} })
  assert.equal(value.actions.restoreIndexedSession.available, false)
  assert.match(value.actions.restoreIndexedSession.reason, /0\.2/)
  assert.equal(value.actions.softTrash.available, false)
})

test('locate alone no longer buys purge: the handle contract is the floor', () => {
  const value = detectCapabilities({ persistence: { locate() {} }, workspaceRegistry: fullWorkspace() })
  assert.equal(value.actions.restoreIndexedSession.available, false)
  assert.equal(value.actions.physicalPurge.available, false)
  assert.match(value.actions.physicalPurge.reason, /0\.2/)
})

test('handle without root still verifies existence, so restore stays available', () => {
  const value = detectCapabilities({ persistence: { open() {} }, workspaceRegistry: fullWorkspace() })
  assert.equal(value.actions.restoreIndexedSession.available, true)
  assert.equal(value.actions.readInspection.available, true)
  assert.equal(value.actions.physicalPurge.available, false)
})

test('requireCapability returns a stable conflict error', () => {
  const value = detectCapabilities({ persistence: { open() {} }, workspaceRegistry: {} })
  assert.throws(() => requireCapability(value, 'relocateSession'), (error) => {
    assert.equal(error.status, 409)
    assert.equal(error.code, 'DSM_CAPABILITY_UNAVAILABLE')
    return true
  })
  assert.throws(() => requireCapability(value, 'move'), (error) => {
    assert.equal(error.code, 'DSM_CAPABILITY_UNAVAILABLE')
    return true
  })
})

// ---- DSH 0.4 归属模型（issue #37）------------------------------------------
// 0.4 撤掉了 headers / sessionPaths / replaceHeaderIndex，改用
// resolveBySession + entity.attachSession。能力检测必须认出这一代，否则移动
// 会被门禁直接关掉——功能没坏，按钮却是灰的。

const v04Workspace = () => ({
  archiveSession() {},
  unarchiveSession() {},
  unpinSession() {},
  get() {},
  list() { return [{ attachSession() {}, detachSession() {} }] },
  resolveBySession() {},
  archivedSessionIds: [],
})

test('0.4 workspace shape (resolveBySession, no sessionPaths) keeps move available', () => {
  const value = detectCapabilities({
    persistence: { open() {}, root: '/tmp/root' },
    workspaceRegistry: v04Workspace(),
  })
  assert.equal(value.workspaceOwnership, 'id')
  assert.equal(value.actions.relocateSession.available, true)
  assert.equal(value.actions.move.available, true)
})

test('0.3 workspace shape still reports the path-based ownership', () => {
  const value = detectCapabilities({
    persistence: { open() {}, root: '/tmp/root' },
    workspaceRegistry: fullWorkspace(),
  })
  assert.equal(value.workspaceOwnership, 'path')
  assert.equal(value.actions.relocateSession.available, true)
})

test('workspace without either ownership model keeps move gated', () => {
  const value = detectCapabilities({
    persistence: { open() {}, root: '/tmp/root' },
    workspaceRegistry: { archiveSession() {} },
  })
  assert.equal(value.workspaceOwnership, null)
  assert.equal(value.actions.relocateSession.available, false)
})
