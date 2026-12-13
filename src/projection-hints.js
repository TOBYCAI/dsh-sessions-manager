// 官方持久投影缓存的读取助手 —— 3.8.1 底座换轨，0.3 适配读面迁移。
//
// 背景：0.2.2-rc.3 起 dsh-base 默认挂载 `dsh-session-projection-cache`
// （`writeEveryEvents: 200` / `writeIntervalMs: 5000`；rc.4 / rc.5 复核仍挂在
// 同一行、配置逐字未变）。它给出一层**只读 header、
// 零 I/O** 的冷读面：未实例化的历史会话也能直接看到 `title` 与
// `sessionListMetadata`（`blank` / `lastPromptAt`），不必让 runtime 把整本日志
// 解码一遍（`readTitleSnapshots` 的老路径，issue #8 的 90s CPU 就是这么来的）。
// 0.3.0-rc.1 起缓存服务只保留行级读（checkpointRowsFor*），快照读面迁到
// `ctx.sessionProjections.getProjectionsFromCache`（返回形状不变）；本模块
// 两代都认，见 readCachedHints。
//
// 纪律（违反任何一条都会退化，改代码前先读）：
//   1. 缓存**可能过期，但永不超前**——官方写路径先落日志再落缓存。所以一律当
//      **提示**用：标题拿到非空串就够渲染，`blank === false` 就够判「必有内容」。
//   2. 服务不存在（0.1.7 / 0.2.0 早期）/ 任何异常 → 返回 null，调用方回退老路径，
//      行为与 3.8.0 逐字节等同。
//   3. `title` 为 null / 空串 = **未知**，绝不是「这个会话真的没有标题」；仍要交
//      后台预热（empty 三态纪律）。
//   4. `blank` 只做**单向**预筛：`blank === false` ⇒ 必有内容（可跳过精判）；
//      `blank === true` 仍要走事件精判——官方口径是「出现 turn/start 之前恒 true」，
//      比我们粗：一条只有 user/message 就被打断的会话官方判空、我们判非空。

/**
 * 从 `ProjectionSnapshot.values` 里抽出我们关心的提示。
 * @param {object|undefined|null} values 快照的 values 块
 * @param {{fromPredecessor?: boolean}} [opts] 是否来自 predecessor 标题面
 * @returns {{title: string|null, blank: boolean|null, fromPredecessor: boolean}|null}
 *          两个字段都拿不到时返回 null（= 没有任何提示）
 */
export function hintsFromValues(values, opts) {
  if (!values || typeof values !== 'object') return null
  const rawTitle = values.title
  const title = typeof rawTitle === 'string' && rawTitle.length > 0 ? rawTitle : null
  const meta = values.sessionListMetadata
  const blank = meta && typeof meta === 'object' && typeof meta.blank === 'boolean' ? meta.blank : null
  if (title === null && blank === null) return null
  return { title, blank, fromPredecessor: !!(opts && opts.fromPredecessor) }
}

/**
 * 没有 `summaryKeys()`（0.2.1 一代）时用的最小键集。
 *
 * 为什么不用 `undefined`（= 全部键）：`viewCheckpoint` 会把每个注册了 `wire` 的
 * 投影都 parse 一遍，那里面可能有整段消息/工具日志——侧栏每拍对每条会话都读一次
 * 全部键是不可接受的。这两个键都拿不到时也只是「没有提示」，不会出错。
 */
const FALLBACK_KEYS = Object.freeze(['title', 'sessionListMetadata'])

/**
 * 读一条会话的冷提示（同步、零 I/O）。两代读面，先认 0.2 再认 0.3：
 *
 * - 0.2 世代：`cache.cachedSnapshot(header, summaryKeys())` 是当前格式代的完整
 *   视图；拿不到时退 `cache.cachedPredecessorTitle(header)`——格式代际（v3→v4）
 *   之间缓存里只剩前代标题，官方也承认它是「可能过期但绝不超前的真实事实」。
 * - 0.3 世代：缓存服务不再暴露快照读面（`cachedSnapshot` / `cachedPredecessorTitle`
 *   双双移除），零 I/O 读统一收进 `registry.getProjectionsFromCache(header, keys,
 *   options)`，返回同样的 ProjectionSnapshot 形状；前代标题 fallback 换成
 *   `{ acceptLowerFormatVersion: true }` 的只读 title 选择（官方迁移指南口径）。
 *
 * 两代服务都不存在 / 任何异常 → null，调用方回退老路径（纪律 2）。
 *
 * @param {object|undefined|null} cache `ctx.sessionProjectionCache`
 * @param {object|undefined|null} registry `ctx.sessionProjections`（summaryKeys / 0.3 读面）
 * @param {object|undefined|null} header list 快照里的 SessionHeader
 * @returns {{title: string|null, blank: boolean|null, fromPredecessor: boolean}|null}
 */
export function readCachedHints(cache, registry, header) {
  if (!header || typeof header !== 'object') return null
  // 键选择只用官方自己给出的 summary 集合：它随注册/注销变化，不能在这里缓存
  // 常量（拿到未注册的键无害，但拿不到新注册的键就会白丢一次命中）。
  let keys
  try {
    keys = registry && typeof registry.summaryKeys === 'function' ? registry.summaryKeys() : FALLBACK_KEYS
  } catch (e) { keys = FALLBACK_KEYS }
  if (cache && typeof cache === 'object' && typeof cache.cachedSnapshot === 'function') {
    let snap = null
    try { snap = cache.cachedSnapshot(header, keys) } catch (e) { snap = null }
    if (!snap && typeof cache.cachedPredecessorTitle === 'function') {
      try { snap = cache.cachedPredecessorTitle(header) } catch (e) { snap = null }
      return hintsFromValues(snap && snap.values, { fromPredecessor: true })
    }
    return hintsFromValues(snap && snap.values, { fromPredecessor: false })
  }
  if (registry && typeof registry === 'object' && typeof registry.getProjectionsFromCache === 'function') {
    let snap = null
    try { snap = registry.getProjectionsFromCache(header, keys) } catch (e) { snap = null }
    if (!snap) {
      // 前代格式写下的记录只取 title：官方明确其文本在相邻格式 edge 之间不变，
      // 其余键跨代语义由调用方自担，我们不替官方背书。
      try { snap = registry.getProjectionsFromCache(header, ['title'], { acceptLowerFormatVersion: true }) } catch (e) { snap = null }
      return hintsFromValues(snap && snap.values, { fromPredecessor: true })
    }
    return hintsFromValues(snap && snap.values, { fromPredecessor: false })
  }
  return null
}

/**
 * 探测当前宿主暴露的投影缓存读面世代：
 *   - '0.2'：cache.cachedSnapshot
 *   - '0.3'：registry.getProjectionsFromCache
 *   - 'none'：两者皆无
 * @param {object|undefined|null} cache
 * @param {object|undefined|null} registry
 * @returns {'0.2'|'0.3'|'none'}
 */
export function detectProjectionReadFace(cache, registry) {
  if (cache && typeof cache === 'object' && typeof cache.cachedSnapshot === 'function') return '0.2'
  if (registry && typeof registry === 'object' && typeof registry.getProjectionsFromCache === 'function') return '0.3'
  return 'none'
}

/**
 * 构造一次列表扫描共用的只读投影助手：在循环外一次性解析读面世代与
 * `summaryKeys()`，避免对每条会话重复查找服务与计算键集。
 * @param {object|undefined|null} cache
 * @param {object|undefined|null} registry
 */
export function createCachedHintsReader(cache, registry) {
  const face = detectProjectionReadFace(cache, registry)
  if (face === 'none') {
    return {
      face,
      hintsOf: () => null,
      titleOf: () => null,
    }
  }
  let keys
  try {
    keys = registry && typeof registry.summaryKeys === 'function' ? registry.summaryKeys() : FALLBACK_KEYS
  } catch (e) { keys = FALLBACK_KEYS }

  const hintsOf = (header) => {
    if (!header || typeof header !== 'object') return null
    if (face === '0.2') {
      let snap = null
      try { snap = cache.cachedSnapshot(header, keys) } catch (e) { snap = null }
      if (!snap && typeof cache.cachedPredecessorTitle === 'function') {
        try { snap = cache.cachedPredecessorTitle(header) } catch (e) { snap = null }
        return hintsFromValues(snap && snap.values, { fromPredecessor: true })
      }
      return hintsFromValues(snap && snap.values, { fromPredecessor: false })
    }
    let snap = null
    try { snap = registry.getProjectionsFromCache(header, keys) } catch (e) { snap = null }
    if (!snap) {
      try { snap = registry.getProjectionsFromCache(header, ['title'], { acceptLowerFormatVersion: true }) } catch (e) { snap = null }
      return hintsFromValues(snap && snap.values, { fromPredecessor: true })
    }
    return hintsFromValues(snap && snap.values, { fromPredecessor: false })
  }

  return {
    face,
    hintsOf,
    titleOf: (header) => {
      const hints = hintsOf(header)
      return hints && hints.title ? hints.title : null
    },
  }
}

/**
 * 只取标题（列表构建用）。非空串才算命中，其余一律 null = 未知。
 * @param {object|undefined|null} cache
 * @param {object|undefined|null} registry
 * @param {object|undefined|null} header
 * @returns {string|null}
 */
export function cachedTitleOf(cache, registry, header) {
  const hints = readCachedHints(cache, registry, header)
  return hints && hints.title ? hints.title : null
}
