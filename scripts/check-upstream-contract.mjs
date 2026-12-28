#!/usr/bin/env node
// Upstream source contract audit for a DSH prerelease tag.
//
// Ground truth is the npm-published package source (what actually ships), not
// the GitHub monorepo: upstream tags / releases are not reliably public, so a
// GitHub-contents fetch would silently skip the audit. We download the package
// tarball for the tag's version and read src/ straight out of it.
//
// The plugin only reads a handful of upstream private-ish surfaces; this script
// asserts each load-bearing fact still holds in that version's source. It does
// NOT prove runtime compatibility (see compat-runtime.mjs) — it catches source
// drift early so a human can review before users hit it.
//
// Usage: node scripts/check-upstream-contract.mjs [v0.3.0-rc.5]
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const tag = process.argv[2] || 'v0.4.0-rc.1'
const version = tag.replace(/^v/, '')
const REGISTRY = 'https://registry.npmjs.org'

// monorepo source path prefix -> npm package that publishes it
const PKG_MAP = [
  ['packages/core/agent-loop/', '@deepseek-ai/dsh-agent-loop'],
  ['packages/session/session-persistence-jsonl/', '@deepseek-ai/dsh-session-persistence-jsonl'],
  ['packages/session/session-persistence/', '@deepseek-ai/dsh-session-persistence'],
  ['packages/workspace/workspace/', '@deepseek-ai/dsh-workspace'],
]

const extracted = new Map() // pkg -> tmp dir holding package/
async function packageDir(pkg) {
  if (extracted.has(pkg)) return extracted.get(pkg)
  const name = pkg.split('/')[1]
  const url = `${REGISTRY}/${pkg}/-/${name}-${version}.tgz`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`npm tarball HTTP ${res.status}: ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const dir = await mkdtemp(join(tmpdir(), 'dsm-contract-'))
  execFileSync('tar', ['-xzf', '-', '-C', dir], { input: buf })
  extracted.set(pkg, dir)
  return dir
}

async function source(path) {
  const hit = PKG_MAP.find(([prefix]) => path.startsWith(prefix))
  if (!hit) throw new Error(`no npm package mapping for ${path}`)
  const [prefix, pkg] = hit
  const dir = await packageDir(pkg)
  return readFile(join(dir, 'package', path.slice(prefix.length)), 'utf8')
}

// [description, path, regex, options?]
// Tracks the published handle-era API: list/stat/create live on the persistence
// service, bounded read/close/append on SessionHandle (handle.ts), and relocate
// gates on workspace-registry internals rather than a public move method.
//
// options.until / options.since 按 runtime 版本裁剪断言（只比 major.minor.patch，
// 预发布号当作该版本本身）：
//   until  —— 这条旧契约到某版本为止，之后不再要求存在
//   since  —— 这条新契约从某版本起要求存在
//   absent —— 配合 since 用：断言该模式在新版本里【已经消失】，防旧字段复活
const FACTS = [
  ['SessionPersistence abstract class exists', 'packages/session/session-persistence/src/index.ts', /export abstract class SessionPersistence\b/],
  ['list(options?): Promise<readonly SessionPersistenceSnapshot[]>', 'packages/session/session-persistence/src/index.ts', /abstract list\(options\?: SessionPersistenceListOptions\): Promise<readonly SessionPersistenceSnapshot\[\]>/],
  ['stat(id, options?): Promise<Snapshot | undefined>', 'packages/session/session-persistence/src/index.ts', /abstract stat\(id: SessionId, options\?: SessionPersistenceStatOptions\): Promise<SessionPersistenceSnapshot \| undefined>/],
  ['create(header, options?): Promise<SessionHandle>', 'packages/session/session-persistence/src/index.ts', /abstract create\(header: SessionHeader, options\?: SessionPersistenceCreateOptions\): Promise<SessionHandle>/],
  ['flush(): Promise<void>', 'packages/session/session-persistence/src/index.ts', /abstract flush\(\): Promise<void>/],
  ['snapshot carries header/revision/sizeBytes', 'packages/session/session-persistence/src/index.ts', /interface SessionPersistenceSnapshot \{[\s\S]*?readonly header: SessionHeader[\s\S]*?readonly revision: SessionPersistenceRevision[\s\S]*?readonly sizeBytes\?: number/],
  ['SessionHandle.read(offset?, length?, options?): Promise<SessionHandleReadResult>', 'packages/session/session-persistence/src/handle.ts', /read\(offset\?: number, length\?: number, options\?: SessionHandleReadOptions\): Promise<SessionHandleReadResult>/],
  ['SessionHandleReadResult carries caller-owned events', 'packages/session/session-persistence/src/handle.ts', /interface SessionHandleReadResult \{[\s\S]*?readonly events: readonly SessionEvent\[\]/],
  ['SessionHandle.close(): Promise<void>', 'packages/session/session-persistence/src/handle.ts', /close\(\): Promise<void>/],
  ['SessionHandle.append(events, options?): Promise<void>', 'packages/session/session-persistence/src/handle.ts', /append\(events: readonly SessionEvent\[\], options\?: SessionHandleAppendOptions\): Promise<void>/],
  ['workspace registry keeps sessionPaths index (relocate gate)', 'packages/workspace/workspace/src/index.ts', /private readonly sessionPaths = new Map<SessionId, string>\(\)/, { until: '0.4.0' }],
  ['workspace registry replaceHeaderIndex (relocate gate)', 'packages/workspace/workspace/src/index.ts', /private async replaceHeaderIndex\(headers: readonly SessionHeader\[\]\): Promise<void>/, { until: '0.4.0' }],
  ['workspace registry archiveSession (archive gate)', 'packages/workspace/workspace/src/index.ts', /archiveSession\(sessionId: SessionId, options: ArchiveSessionOptions = \{\}\): Promise<void>/],
  // 0.4：归属改按 sessionIds 记账，目录移到 environments，sessionPaths /
  // replaceHeaderIndex 被删——旧断言必须在这里翻面，否则每次 0.4 适配都会被
  // 自己的守卫判成 DRIFT。
  ['workspace registry resolves ownership by session id (0.4 relocate gate)', 'packages/workspace/workspace/src/index.ts', /resolveBySession\(sessionId: SessionId\): Workspace \| undefined/, { since: '0.4.0' }],
  ['workspace registry exposes environments store (0.4 path source)', 'packages/workspace/workspace/src/index.ts', /readonly environments: EnvironmentStore/, { since: '0.4.0' }],
  ['workspace registry drops the sessionPaths index field (0.4)', 'packages/workspace/workspace/src/index.ts', /private readonly sessionPaths/, { since: '0.4.0', absent: true }],
  ['sessionPaths degrades to a per-call local (0.4)', 'packages/workspace/workspace/src/index.ts', /const sessionPaths = await this\.resolveSessionPaths\(/, { since: '0.4.0' }],
  ['replaceHeaderIndex is no longer async on 0.4', 'packages/workspace/workspace/src/index.ts', /private replaceHeaderIndex\(headers: readonly SessionHeader\[\]\): void/, { since: '0.4.0' }],
  ['SessionPersistence.capabilities() (0.4 delete gate)', 'packages/session/session-persistence/src/index.ts', /capabilities\(\): SessionPersistenceCapabilities/, { since: '0.4.0' }],
  ['JsonlSessionPersistence.reserveDeletion (0.4 delete reservation)', 'packages/session/session-persistence-jsonl/src/index.ts', /reserveDeletion\(id: SessionId, options\?: SessionPersistenceReserveDeletionOptions\): Promise<SessionDeletionReservation>/, { since: '0.4.0' }],
  // 释放驻留会话写句柄要靠 agent-loop 的 effect 收尾（PR #38）：label 一旦改名，
  // 插件就定位不到 disposer，只能降级成 409。上游改动必须先在 CI 暴露。
  ['agent-loop registers a per-session lifecycle effect', 'packages/core/agent-loop/src/index.ts', /`agentLoop\.lifecycle\(\$\{id\}\)`/, { since: '0.4.0' }],
  ['agent-loop teardown closes the session writer', 'packages/core/agent-loop/src/index.ts', /await data\.close\(\)/, { since: '0.4.0' }],
]

// 只比 major.minor.patch；0.4.0-rc.1 视作 0.4.0。
function cmpVersion(a, b) {
  const pa = String(a).split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = String(b).split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d
  }
  return 0
}

async function main() {
  console.log(`▶ upstream source contract audit @ ${tag} (npm ${version})`)
  const texts = new Map()
  let failed = 0
  try {
    let checked = 0
    for (const [desc, path, re, opt = {}] of FACTS) {
      if (opt.until && cmpVersion(version, opt.until) >= 0) continue
      if (opt.since && cmpVersion(version, opt.since) < 0) continue
      if (!texts.has(path)) texts.set(path, await source(path))
      const hit = re.test(texts.get(path))
      const ok = opt.absent ? !hit : hit
      checked++
      console.log(`  ${ok ? '✓' : '✗ DRIFT'} ${desc}`)
      if (!ok) failed++
    }
    console.log(`  (${checked}/${FACTS.length} facts apply to ${version})`)
  } finally {
    for (const dir of extracted.values()) await rm(dir, { recursive: true, force: true })
  }
  if (failed) {
    console.error(`\n✗ ${failed} upstream contract fact(s) drifted at ${tag}.`)
    console.error('  Review src/compat/persistence.js + src/capabilities.js against the new source before releasing.')
    process.exit(1)
  }
  console.log(`\n✓ all applicable upstream contract facts hold at ${tag}`)
}
main().catch(e => { console.error('audit failed:', e.message); process.exit(1) })