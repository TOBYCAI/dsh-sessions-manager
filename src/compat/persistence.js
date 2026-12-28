// Compatibility boundary for the two DSH persistence generations supported by
// dsh-sessions-manager. Business code consumes normalized headers and complete
// inspections; it never needs to know whether DSH returned a legacy header or
// a handle-era SessionPersistenceSnapshot.
//
// Handle-era notes (official contract, dsh-v0.1.3-alpha.1):
//   - `SessionHandle.read(offset?, length?, options?)` returns a bounded slice
//     of the valid contiguous log; an offset at/past the end returns [].
//   - Every handle is single-owner state: `close()` MUST run exactly once on
//     every path, including throws and aborts (the contract exposes
//     `SessionHandleClosedError` for operations after close).
//   - `stat(id)` → `SessionPersistenceSnapshot | undefined`; `snapshot.revision`
//     is an opaque change token valid ONLY within one service instance and one
//     session id (see src/session-meta-cache.js).

import { readFile, stat } from 'node:fs/promises'
import zlib from 'node:zlib'
import { locateSessionArtifacts } from '../handle-era-paths.js'
import { scanZstdFrames } from '../zstd-frame.js'

const DEFAULT_CHUNK = 400

// 落盘存在性判定：任何异常（ENOENT / EACCES / 路径非法）都视为「不在」。
async function existsOnDisk(path) {
  if (typeof path !== 'string' || !path) return false
  try {
    const st = await stat(path)
    return st.isFile()
  } catch (e) {
    return false
  }
}
// 防御上限：一次 inspect 的分块循环绝不能无限自旋（后端 read 行为异常时快速失败）。
const MAX_CHUNKS = 20000

// SessionHandle.read() 的返回值在 0.1.3 / 0.1.5 之间换过形态，这里统一成事件数组：
//   - 0.1.3：直接是事件数组（或可迭代对象）
//   - 0.1.5：**{ eventState: 'shared-frozen' | …, events: [...] }**（不再是数组！
//     末尾读取同样是这个形状，只是 events: []）
//   - 未知形态**抛错而不是当空数组**：静默返回 [] 的代价是灾难性的——
//     2026-09-10 实测，0.1.5 升级后读取恒为空，移动"用空事件重建日志"把两个会话
//     削成只剩头部的空壳。任何无法识别的返回值都必须让调用方看到错误。
function normalizeReadResult(events) {
  if (events === undefined || events === null) return []
  if (Array.isArray(events)) return events
  if (typeof events === 'object' && Array.isArray(events.events)) return events.events
  if (typeof events[Symbol.iterator] === 'function') return [...events]
  const error = new Error(
    'DSH 会话读取返回了无法识别的结构（runtime 接口可能已变更），已停止解析以免误判为空：' +
    Object.prototype.toString.call(events),
  )
  error.code = 'DSM_READ_SHAPE_UNKNOWN'
  throw error
}

async function closeQuietly(handle) {
  try { if (handle && typeof handle.close === 'function') await handle.close() } catch (e) { /* close 是幂等兜底，二次失败忽略 */ }
}

function asHeader(value) {
  if (!value || typeof value !== 'object') return null
  const candidate = value.header && typeof value.header === 'object' ? value.header : value
  return candidate.id == null ? null : candidate
}

export function normalizePersistenceEntry(value) {
  const header = asHeader(value)
  if (!header) return null
  const snapshot = value && value.header === header ? value : null
  return {
    header,
    snapshot,
    id: String(header.id),
    sizeBytes: snapshot && Number.isFinite(snapshot.sizeBytes) ? Number(snapshot.sizeBytes) : null,
    eventCount: snapshot && Number.isSafeInteger(snapshot.eventCount) ? snapshot.eventCount : null,
    revision: snapshot && typeof snapshot.revision === 'string' && snapshot.revision ? snapshot.revision : null,
  }
}

export function normalizePersistenceList(values) {
  if (!Array.isArray(values)) return []
  return values.map(normalizePersistenceEntry).filter(Boolean)
}

function assertCompleteJsonl(text) {
  if (!text) return
  if (!text.endsWith('\n')) throw new Error('JSONL 末尾记录不完整')
  for (const line of text.split('\n')) {
    if (line.trim()) JSON.parse(line)
  }
}

function emptyReadIntegrityError(id, cause) {
  const error = new Error(`会话 ${id} 的日志损坏、缺失或无法完整读取，已停止按空会话处理`)
  error.code = 'DSM_SESSION_LOG_CORRUPT'
  error.cause = cause
  return error
}

export function createPersistenceAdapter(service) {
  if (!service || typeof service.list !== 'function') throw new TypeError('sessionPersistence.list is required')
  // 支持底板：DSH 0.2。会话句柄是唯一受支持的读取契约，pre-0.1.3 的 readFrom
  // 整代已下线。缺 open 时不抛在装配期——插件仍要能装载并诚实上报「不支持」，
  // 只有真正走到读取才拒绝，绝不悄悄换成另一种读法。
  const hasHandle = typeof service.open === 'function'
  const hasStat = typeof service.stat === 'function'
  const kind = hasHandle ? 'session-handle' : 'unsupported'

  async function listEntries(options) {
    return normalizePersistenceList(await service.list(options))
  }

  // Handle-era only: the official lightweight observation. Returns the
  // normalized snapshot entry, or null when the session does not exist.
  // Never falls back to reading the log — callers use it for existence
  // checks and revision-based cache validation only.
  async function statSession(id) {
    if (!hasStat) return null
    const snapshot = await service.stat(id)
    return snapshot ? normalizePersistenceEntry(snapshot) : null
  }

  // Read one bounded slice through a SessionHandle. The caller owns the
  // handle lifecycle; this helper only guarantees close on read failure —
  // the surrounding try/finally in the chunk drivers below is authoritative.
  async function readChunk(handle, offset, length, signal) {
    if (signal && signal.aborted) {
      const error = new Error('会话读取已取消')
      error.code = 'DSM_READ_ABORTED'
      throw error
    }
    const events = await handle.read(offset, length, signal ? { signal } : undefined)
    return normalizeReadResult(events)
  }

  // 0.4 官方 restore 遇到截断帧可能静默返回 0 条或前几条事件，snapshot 又
  // 不再给 eventCount。默认只在整篇为 0 时补物理完整性校验；空白精判、详情、
  // 导出和物理迁移以 verifyIntegrity 显式要求全量校验。普通读取不付出额外 I/O。
  async function assertReadIntegrity(id, handle) {
    const header = handle && (handle.header || handle.meta)
    if (!header) return
    let located
    try { located = await locateVerified(header) } catch (e) { return }
    if (!located || typeof located.path !== 'string') return
    try {
      const raw = await readFile(located.path)
      if (/\.zstd?$/i.test(located.path)) {
        const { frames, tornStart } = scanZstdFrames(raw)
        if (tornStart !== undefined || frames.length === 0) throw new Error('zstd 帧不完整')
        // 帧边界完整不代表内容正确：校验 checksum/解压以及帧内 JSONL 尾记录。
        for (const frame of frames) {
          assertCompleteJsonl(zlib.zstdDecompressSync(raw.subarray(frame.start, frame.end)).toString('utf8'))
        }
      } else {
        assertCompleteJsonl(raw.toString('utf8'))
      }
    } catch (cause) {
      throw emptyReadIntegrityError(id, cause)
    }
  }

  // Sequential chunk driver shared by inspectSession / readSession. Opens the
  // handle itself so every code path (success, mid-chunk throw, abort) closes
  // it exactly once in `finally`.
  async function readChunks(id, { offset = 0, chunkSize = DEFAULT_CHUNK, signal, onEvents, verifyIntegrity = false }) {
    if (!hasHandle) throw new Error('需要 DSH 0.2 或更高版本（会话句柄接口）')
    const handle = await service.open(id, 'read')
    if (!handle || typeof handle.read !== 'function' || typeof handle.close !== 'function') {
      await closeQuietly(handle)
      throw new Error('DSH 返回了无效的 SessionHandle')
    }
    let cursor = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
    const startOffset = cursor
    let total = 0
    try {
      for (let round = 0; round < MAX_CHUNKS; round++) {
        const events = await readChunk(handle, cursor, chunkSize, signal)
        if (events.length === 0) break
        cursor += events.length
        total += events.length
        if (onEvents) await onEvents(events, { offset: cursor - events.length, total })
        if (events.length < chunkSize) break
      }
    } finally {
      await closeQuietly(handle)
    }
    if (verifyIntegrity || (startOffset === 0 && total === 0)) await assertReadIntegrity(id, handle)
    return {
      meta: handle.header || handle.meta || null,
      inheritedEventCount: Number.isSafeInteger(handle.inheritedEventCount) ? handle.inheritedEventCount : 0,
      eventCount: total,
    }
  }

  // Streamed full inspection: folds the log chunk-by-chunk through `onEvents`
  // so 详情 / 导出 never materialize a whole large log in memory. `signal`
  // (AbortSignal) cancels before the next chunk; the handle closes on every path.
  async function inspectSession(id, opts = {}) {
    const chunkSize = Number.isSafeInteger(opts.chunkSize) && opts.chunkSize > 0 ? opts.chunkSize : DEFAULT_CHUNK
    // 取消发生在 open 之前：连 handle 都不去开。
    if (opts.signal && opts.signal.aborted) {
      const error = new Error('会话读取已取消')
      error.code = 'DSM_READ_ABORTED'
      throw error
    }
    return readChunks(id, { offset: opts.offset || 0, chunkSize, signal: opts.signal, onEvents: opts.onEvents, verifyIntegrity: opts.verifyIntegrity === true })
  }

  // Complete read (convenience shape). Internally chunked; callers that stream
  // should prefer inspectSession so large logs never buffer whole.
  async function readSession(id, offset = 0, opts = {}) {
    const events = []
    const summary = await readChunks(id, { offset, onEvents: (batch) => { events.push(...batch) }, verifyIntegrity: opts.verifyIntegrity === true })
    return {
      meta: summary.meta,
      inheritedEventCount: summary.inheritedEventCount,
      events,
    }
  }

  function locate(header) {
    if (typeof service.locate === 'function') return service.locate(header)
    return null
  }

  // 落盘校验版定位：权威路径是 handle-era-paths 的三层守卫推导（root 实例字段
  // → 目录结构 → id 归属），任一层失败返回 null，调用方安全降级。
  // 若运行时仍暴露官方 locate，只当一条**先验盘再采信**的快捷路径，绝不裸信。
  // 返回 { path, sessionDir|null }。
  //
  // 关键：官方 `locate()` 只按 `header.version` 拼文件名，从不看盘。老会话的
  // header 早已升到 v4，磁盘上却还是 legacy 的 `session.jsonl.zstd`（8/28–9/7
  // 那批）——直接采信会得到一个不存在的路径，下游（恢复/彻底删除）于是把
  // 「文件明明在」当成「已消失」（issue #22 现象 B、#26 现象 2）。所以这里
  // **先 stat 校验再采信**，校验不过就落到目录扫描按最高代际纠偏。
  async function locateVerified(header) {
    if (typeof service.locate === 'function') {
      try {
        const loc = service.locate(header)
        if (loc && typeof loc.path === 'string' && await existsOnDisk(loc.path)) {
          return { path: loc.path, sessionDir: null }
        }
      } catch (e) { /* 落到推导 */ }
    }
    const artifacts = await locateSessionArtifacts(service, header)
    return artifacts ? { path: artifacts.logPath, sessionDir: artifacts.sessionDir } : null
  }

  return { kind, listEntries, readSession, inspectSession, statSession, locate, locateVerified, hasStat }
}
