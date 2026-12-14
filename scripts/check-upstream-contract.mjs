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
// Usage: node scripts/check-upstream-contract.mjs [v0.3.0-rc.2]
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const tag = process.argv[2] || 'v0.3.0-rc.2'
const version = tag.replace(/^v/, '')
const REGISTRY = 'https://registry.npmjs.org'

// monorepo source path prefix -> npm package that publishes it
const PKG_MAP = [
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

// [description, path, regex that MUST match]
// Tracks the published 0.3 handle-era API: list/stat/create live on the
// persistence service, bounded read/close/append on SessionHandle (handle.ts),
// and relocate gates on workspace-registry internals (headers / sessionPaths /
// replaceHeaderIndex) rather than a public move method.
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
  ['workspace registry keeps sessionPaths index (relocate gate)', 'packages/workspace/workspace/src/index.ts', /private readonly sessionPaths = new Map<SessionId, string>\(\)/],
  ['workspace registry replaceHeaderIndex (relocate gate)', 'packages/workspace/workspace/src/index.ts', /private async replaceHeaderIndex\(headers: readonly SessionHeader\[\]\): Promise<void>/],
  ['workspace registry archiveSession (archive gate)', 'packages/workspace/workspace/src/index.ts', /archiveSession\(sessionId: SessionId, options: ArchiveSessionOptions = \{\}\): Promise<void>/],
]

async function main() {
  console.log(`▶ upstream source contract audit @ ${tag} (npm ${version})`)
  const texts = new Map()
  let failed = 0
  try {
    for (const [desc, path, re] of FACTS) {
      if (!texts.has(path)) texts.set(path, await source(path))
      const ok = re.test(texts.get(path))
      console.log(`  ${ok ? '✓' : '✗ DRIFT'} ${desc}`)
      if (!ok) failed++
    }
  } finally {
    for (const dir of extracted.values()) await rm(dir, { recursive: true, force: true })
  }
  if (failed) {
    console.error(`\n✗ ${failed} upstream contract fact(s) drifted at ${tag}.`)
    console.error('  Review src/compat/persistence.js + src/capabilities.js against the new source before releasing.')
    process.exit(1)
  }
  console.log(`\n✓ all ${FACTS.length} upstream contract facts hold at ${tag}`)
}
main().catch(e => { console.error('audit failed:', e.message); process.exit(1) })