// 释放 DSH 进程内驻留会话的写句柄（issue #36 的遗留场景，PR #38）。
//
// DSH 0.4 把 agent 的所有权收得很紧：`AgentHandle.dispose()` 只交给创建者，
// `ctx.agents.get(id)` 只返回裸 Agent（dsh-agent 的类型注释原话是 handle is
// exposed only to the consumer owner that created it）。插件不是创建者，拿不到
// 句柄；`archiveSession(sid, { stopActivity: true })` 对已归档 id 直接 return，
// 首次归档也只走到 `agent.cancel`，不销毁 Agent。于是写句柄会一直握到进程
// teardown，`reserveDeletion` claim 写锁时撞 SessionAlreadyOwnedError → 409，
// 用户必须重启 DSH 才能删掉本进程里打开过的会话。
//
// 可达的收尾入口是 cordis 注册在 ownerCtx 上的 effect：`agentLoop.lifecycle(<sid>)`
// 的 disposer 与 AgentHandle.dispose 共享同一个 teardown（停驱动、等机器收敛、
// `data.close()` 关写句柄、从注册表 detach）。这里按精确 label 定位并执行它。
//
// 依赖的私有面只有两处——`fiber._disposables` 的字段名、effect label 的拼法。
// 两处都做探测：定位不到就返回 false，由调用方降级成原来的 409 提示，
// 绝不抛错也不误删。

// cordis 用 Symbol.for('cordis.effect') 标记 effect 元数据，走全局符号表，
// 不需要 import 它的私有模块。
const EFFECT_META = Symbol.for('cordis.effect')

export function lifecycleLabel(sessionId) {
  return `agentLoop.lifecycle(${sessionId})`
}

// 纯查找，便于单测直接盯 label 匹配与降级分支。
export function findResidentLifecycleDisposer(ctx, sessionId) {
  const registry = ctx && ctx.registry
  if (!registry || typeof registry.values !== 'function') return null
  let runtimes
  try { runtimes = [...registry.values()] } catch (e) { return null }
  const label = lifecycleLabel(String(sessionId))
  for (const runtime of runtimes) {
    const fibers = runtime && runtime.fibers
    if (!fibers) continue
    let list
    try { list = [...fibers] } catch (e) { continue }
    for (const fiber of list) {
      const disposables = fiber && fiber._disposables
      if (!disposables) continue
      let entries
      try { entries = [...disposables] } catch (e) { continue }
      for (const dispose of entries) {
        if (typeof dispose !== 'function') continue
        const meta = dispose[EFFECT_META]
        if (meta && meta.label === label) return dispose
      }
    }
  }
  return null
}

/**
 * 释放一个驻留会话的写句柄。
 *
 * 先走公开路径：如果上游哪天把 dispose 挂到 Agent 上，这里自动切过去。
 * 否则按 effect label 找 lifecycle disposer。找不到返回 false。
 *
 * @param {object} ctx 插件上下文（需要 registry；ctx.get('agents') 可选）
 * @param {string} sessionId
 * @returns {Promise<boolean>} 是否真的释放了
 */
export async function releaseResidentAgent(ctx, sessionId) {
  const sid = String(sessionId)
  const agents = ctx && typeof ctx.get === 'function' ? ctx.get('agents') : null
  let live
  if (agents && typeof agents.get === 'function') {
    try { live = agents.get(sid) } catch (e) { live = undefined }
  }
  if (live && typeof live.dispose === 'function') {
    await live.dispose()
    return true
  }
  const disposer = findResidentLifecycleDisposer(ctx, sid)
  if (!disposer) return false
  await disposer()
  return true
}