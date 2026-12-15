// 影子读（shadow read）：用官方权威实现抽样校验本插件的标题快链。
//
// —— 为什么需要它 ——
// 请求路径上的标题来自四级快链：live 投影 → 官方持久投影缓存 → 本地标题索引
// → 后台预热。这条链刻意不做日志解码（issue #8：87 本 / 249MB 的库全量投影
// 打满宿主 ~90s CPU），代价是正确性依赖多个外部缓存，任何一层读错都不会报错，
// 只会静默显示旧标题或占位。
//
// 官方 `sessionQuery.readTitleSnapshots` 是权威实现，但每条都要整本解码，绝不
// 能进请求路径。所以这里把它降级为**低频后台抽样**：同一批会话同时取快链结果
// 与权威结果对照，差异按 JSONL 落盘并累计统计。
//
// 用途很明确：4.0 若要把快链收敛到官方读面，得先有证据证明两者等价。
// 默认关闭，`DSH_SESSIONS_MANAGER_SHADOW_READ=1` 才启用——它是诊断工具，
// 不该给普通用户增加任何开销。

import { appendFile } from 'node:fs/promises'

/** 对照结论。命名刻意区分「谁的独有」，避免 after-only 这类含糊说法。 */
export const VERDICT = Object.freeze({
  /** 双方一致（含都为空）。 */
  EQUAL: 'equal',
  /** 双方都有值但不一致——快链读到的是错的。 */
  DIFFER: 'differ',
  /** 快链有值、权威为空——通常是缓存陈旧。 */
  FAST_ONLY: 'fast-only',
  /** 快链为空、权威有值——快链漏了标题，是最需要修的缺陷。 */
  SLOW_ONLY: 'slow-only',
  /** 双方都为空——会话确实没有标题，不算问题。 */
  BOTH_NULL: 'both-null',
})

export const DEFAULT_MAX_TITLE = 80
export const DEFAULT_INTERVAL_MS = 10 * 60 * 1000
export const DEFAULT_MAX_PER_ROUND = 8
/** 每类结论最多保留的样本数，防止报告无限膨胀。 */
export const MAX_SAMPLES_PER_VERDICT = 5

/**
 * 把标题归一成「列表实际展示」的形态，双方用同一把尺子比较。
 *
 * 快链给出的 title 已经是截断过的展示值（可能自带省略号），权威给出的是原始
 * 标题，所以这里对两者都走一次：去首尾空白 → 空串归 null → 超长截断加省略号。
 * 对已截断的快链值重复截断是无害的（长度不变）。
 *
 * @param {unknown} value 原始或展示态标题
 * @param {number} maxTitle 截断阈值
 * @returns {string|null} 归一后的展示标题
 */
export function normalizeTitle(value, maxTitle = DEFAULT_MAX_TITLE) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length <= maxTitle) return trimmed
  return trimmed.slice(0, maxTitle) + '…'
}

/**
 * 比较一条会话的两种标题来源。
 *
 * @param {unknown} fastTitle 快链产出的标题（可能已截断）
 * @param {unknown} slowTitle 权威实现产出的原始标题
 * @param {number} maxTitle 截断阈值
 * @returns {string} {@link VERDICT} 之一
 */
export function classify(fastTitle, slowTitle, maxTitle = DEFAULT_MAX_TITLE) {
  const fast = normalizeTitle(fastTitle, maxTitle)
  const slow = normalizeTitle(slowTitle, maxTitle)
  if (fast === null && slow === null) return VERDICT.BOTH_NULL
  if (fast === null) return VERDICT.SLOW_ONLY
  if (slow === null) return VERDICT.FAST_ONLY
  return fast === slow ? VERDICT.EQUAL : VERDICT.DIFFER
}

/**
 * 汇总对照记录。纯函数，方便单测与路由复用。
 *
 * @param {Array<{verdict: string, sessionId?: string, fast?: string|null, slow?: string|null}>} records
 * @returns {{total:number, counts:Record<string,number>, differing:number, samples:Record<string,Array<object>>}}
 *   `differing` 是需要人工关注的条数（differ + fast-only + slow-only）。
 */
export function summarize(records) {
  const counts = Object.create(null)
  for (const verdict of Object.values(VERDICT)) counts[verdict] = 0
  const samples = Object.create(null)
  for (const verdict of Object.values(VERDICT)) samples[verdict] = []
  let total = 0
  for (const record of Array.isArray(records) ? records : []) {
    const verdict = record && record.verdict
    if (!verdict || !(verdict in counts)) continue
    total += 1
    counts[verdict] += 1
    const bucket = samples[verdict]
    if (bucket.length < MAX_SAMPLES_PER_VERDICT) {
      bucket.push({
        sessionId: record.sessionId || null,
        fast: record.fast === undefined ? null : record.fast,
        slow: record.slow === undefined ? null : record.slow,
      })
    }
  }
  const differing = counts[VERDICT.DIFFER] + counts[VERDICT.FAST_ONLY] + counts[VERDICT.SLOW_ONLY]
  return { total, counts, differing, samples }
}

/**
 * 从候选里挑本轮要校验的会话。
 *
 * 优先挑「快链没给出标题」的会话——那是快链最可能出错的地方，也是预热队列
 * 正在补的尾巴；再用剩余名额补齐，让样本覆盖到正常会话，否则统计会偏向缺陷。
 *
 * @param {Array<{sessionId:string, title:string|null}>} items
 * @param {number} limit 本轮上限
 * @returns {Array<{sessionId:string, title:string|null}>}
 */
export function pickSamples(items, limit) {
  const list = Array.isArray(items) ? items.filter((it) => it && typeof it.sessionId === 'string') : []
  if (list.length === 0 || limit <= 0) return []
  const missing = list.filter((it) => !it.title)
  const present = list.filter((it) => it.title)
  const picked = missing.slice(0, limit)
  if (picked.length < limit) picked.push(...present.slice(0, limit - picked.length))
  return picked
}

/**
 * 创建影子读探针。
 *
 * @param {object} options
 * @param {() => any} options.query 返回官方 sessionQuery 服务（可能为 undefined）
 * @param {(line:string) => Promise<void>} [options.writeLine] 落盘方式，默认 appendFile
 * @param {string} [options.logPath] JSONL 日志路径
 * @param {boolean} [options.enabled] 总开关
 * @param {() => number} [options.now] 时钟，测试可注入
 * @param {number} [options.intervalMs] 两轮之间的最小间隔
 * @param {number} [options.maxPerRound] 单轮最多校验多少条
 * @param {number} [options.maxTitle] 标题截断阈值（与列表展示保持一致）
 */
export function createShadowProbe(options = {}) {
  const query = typeof options.query === 'function' ? options.query : () => undefined
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const logPath = options.logPath || null
  const enabled = options.enabled === true
  const intervalMs = Number.isFinite(options.intervalMs) ? options.intervalMs : DEFAULT_INTERVAL_MS
  const maxPerRound = Number.isFinite(options.maxPerRound) ? options.maxPerRound : DEFAULT_MAX_PER_ROUND
  const maxTitle = Number.isFinite(options.maxTitle) ? options.maxTitle : DEFAULT_MAX_TITLE
  const writeLine = typeof options.writeLine === 'function'
    ? options.writeLine
    : async (line) => { if (logPath) await appendFile(logPath, line + '\n', 'utf8') }

  let lastRunAt = 0
  let running = false
  const records = []
  const totals = Object.create(null)
  for (const verdict of Object.values(VERDICT)) totals[verdict] = 0
  let rounds = 0
  let errors = 0

  function remember(record) {
    records.push(record)
    if (records.length > 2000) records.shift()
    if (record.verdict in totals) totals[record.verdict] += 1
  }

  /**
   * 校验一轮。绝不抛错、绝不阻塞调用方——出问题只计数。
   *
   * @param {Array<{sessionId:string, title:string|null}>} items 列表已构建出的行
   * @returns {Promise<{skipped?:string, checked?:number}>}
   */
  async function observe(items) {
    if (!enabled) return { skipped: 'disabled' }
    if (running) return { skipped: 'running' }
    const service = query()
    if (!service || typeof service.readTitleSnapshots !== 'function') return { skipped: 'no-query' }
    const at = now()
    if (lastRunAt && at - lastRunAt < intervalMs) return { skipped: 'throttled' }
    const picked = pickSamples(items, maxPerRound)
    if (picked.length === 0) return { skipped: 'empty' }
    running = true
    lastRunAt = at
    rounds += 1
    try {
      const ids = picked.map((it) => it.sessionId)
      let results = []
      try {
        results = await service.readTitleSnapshots(ids)
      } catch (e) {
        // 整体取消/服务异常：本轮作废，但不把失败记成「标题为空」，否则统计会失真。
        errors += 1
        return { skipped: 'error' }
      }
      const byId = new Map()
      for (const result of Array.isArray(results) ? results : []) {
        if (!result || result.status !== 'fulfilled') continue
        const value = result.value || {}
        const session = value.session || {}
        const id = session.id != null ? String(session.id) : null
        if (id) byId.set(id, value.title === undefined ? null : value.title)
      }
      for (const item of picked) {
        // 权威没返回这一条（rejected / 缺条）：跳过，不参与统计，避免把
        // 「读失败」误判成「没有标题」。
        if (!byId.has(item.sessionId)) continue
        const slow = byId.get(item.sessionId)
        const verdict = classify(item.title, slow, maxTitle)
        const record = {
          at: new Date(at).toISOString(),
          sessionId: item.sessionId,
          fast: normalizeTitle(item.title, maxTitle),
          slow: normalizeTitle(slow, maxTitle),
          verdict,
        }
        remember(record)
        try { await writeLine(JSON.stringify(record)) } catch (e) { /* 落盘失败不影响统计 */ }
      }
      return { checked: picked.length }
    } finally {
      running = false
    }
  }

  /** 当前累计报告（供诊断路由读取）。 */
  function report() {
    return {
      enabled,
      rounds,
      errors,
      lastRunAt: lastRunAt ? new Date(lastRunAt).toISOString() : null,
      intervalMs,
      maxPerRound,
      totals: { ...totals },
      differing: totals[VERDICT.DIFFER] + totals[VERDICT.FAST_ONLY] + totals[VERDICT.SLOW_ONLY],
      recent: summarize(records.slice(-200)),
      logPath,
    }
  }

  return { observe, report, _records: records }
}