import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const root = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)))
export const hash = (b) => createHash('sha256').update(b).digest('hex')
export const fail = (reason) => {
  throw Error(reason)
}
export const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
// Keep the trusted multi-project reader independent of any project's executable code.
export const config = path.basename(fileURLToPath(new URL('.',import.meta.url)))==='scripts' ? json(path.join(root,'scripts/manifest.json')) : {}
export const unique = () => randomUUID()
export const archive = path.resolve(
  root,
  process.env.PROJECT_ARCHIVE_ROOT || '../_archives/' + path.basename(root),
)
export function outside(location) {
  let p = path.resolve(location)
  for (;;) {
    if (fs.existsSync(p)) {
      if (fs.lstatSync(p).isSymbolicLink()) fail('linked destination')
      const real = fs.realpathSync(p)
      if (real === root || real.startsWith(root + path.sep)) fail('destination inside project')
    }
    if (path.dirname(p) === p) break
    p = path.dirname(p)
  }
  return location
}
export function write(f, data, flag = 'wx') {
  outside(f)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, data, { flag })
}
export function save(f, data) {
  write(f, JSON.stringify(data, null, 2) + '\n')
}
export function rel(p) {
  if (
    typeof p !== 'string' ||
    p.split('/').some((s) => !s || /[. ]$|[:\\\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))
  )
    fail('invalid relative path')
  return p
}
const sensitive =
  /^(\.env($|\.)|\.git$|\.ssh$|\.npmrc$|_archives$|node_modules$|__pycache__$|\.venv$|logs?$|coverage$|runtime$|backups?$|credentials?(\.|$)|secrets?(\.|$)|(?:sessions?|cookies?|accounts?)\.json|id_(rsa|ed25519)$)|\.(key|pem|pfx|db|sqlite3?|log|bak|pyc)$/i
export function excluded(p) {
  return rel(p)
    .split('/')
    .some(
      (s) =>
        sensitive.test(s) ||
        config.exclude.some((r) => {
          const k = r.toLowerCase(),
            n = s.toLowerCase()
          return k.startsWith('*')
            ? n.endsWith(k.slice(1))
            : k.endsWith('*')
              ? n.startsWith(k.slice(0, -1))
              : k === n
        }),
    )
}
export function included(p, kind = 'source') {
  if (!['source', 'release'].includes(kind)) fail('unknown scope')
  if (kind === 'release' && config.sourceOnly?.includes(p)) return false
  return !excluded(p) && config[kind].some((r) => p === r || p.startsWith(r + '/'))
}
export function checked(base, p) {
  let f = base
  for (const seg of rel(p).split('/')) {
    f = path.join(f, seg)
    if (fs.lstatSync(f).isSymbolicLink()) fail('link in input')
  }
  if (!fs.statSync(f).isFile() || fs.statSync(f).nlink !== 1) fail('not a plain file')
  return f
}
const pattern =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|\bsk-|AKIA)[A-Za-z0-9_-]{12,}|(?:authorization\s*:\s*bearer\s+|(?:password|token|api[_-]?key|secret)["']?\s*[:=]\s*["']?)[\w./+=-]{8,}|(?:\b[a-z]:[\\/]|\/(?:Users|home)\/)[^\s'"<>]+/i
const links = /https?:\/\/([^/\s?#"'<>]+)/gi
const field =
  /(?:password|passwd|access[_-]?token|token|api[_-]?key|secret|cookie|session(?:id)?|authorization|private[_-]?key)["']?\s*[:=]\s*["']?[^\s"',}\]]+/i
function inspectJson(v, p) {
  if (typeof v === 'string') {
    scanText(v, p)
    return
  }
  if (!v || typeof v !== 'object') return
  for (const [key, value] of Object.entries(v)) {
    const k = key.replace(/[^a-z0-9]/gi, '')
    if (
      /(?:passw(?:or)?d|token|secret|cookie|authorization|session(?:id)?|apiKey|privateKey)s?$/i.test(
        k,
      ) &&
      value != null &&
      value !== ''
    )
      fail('sensitive JSON: ' + p)
    inspectJson(value, p)
  }
}
export function scan(data, p) {
  let s
  try {
    s = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    fail('review binary or encoding: ' + p)
  }
  if (p.toLowerCase().endsWith('.json')) {
    let parsed
    try {
      parsed = JSON.parse(s)
    } catch {
      fail('invalid JSON: ' + p)
    }
    inspectJson(parsed, p)
  }
  scanText(s, p)
}
function scanText(s, p) {
  if (s.includes('\0') || pattern.test(s) || field.test(s)) fail('sensitive content or local path: ' + p)
  for (const [, authority] of s.matchAll(links)) {
    const domain = authority.split(':')[0]
    if (!/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(authority)) fail('ambiguous URL: ' + p)
    if (
      ![
        'localhost',
        '127.0.0.1',
        'example.com',
        'example.org',
        'example.net',
        ...(config.domains || []),
      ].includes(domain.toLowerCase())
    )
      fail('unlisted domain: ' + p)
  }
}
// A broad directory allow-list does not imply consent to publish its data files.
function reviewFile(p, kind) {
  const release = kind === 'release'
  if (!included(p) && !(release && included(p, 'release'))) fail('unlisted file: ' + p)
  if (/\.(?:[cm]?[jt]sx?|py)$/i.test(p)) return
  if (
    !included(p, 'release') &&
    /^(?:docs\/ai\/modules\/part-[1-9]\d*\.md|AGENTS\.md|README\.md|docs\/(?:MAP|HISTORY|CONTRACTS)\.md)$/.test(
      p,
    )
  )
    return
  const sourceOnly = config.sourceOnly || []
  if (!Array.isArray(sourceOnly)) fail('expected sourceOnly paths')
  const shared = (config.runtimeRequired || []).includes(p)
  if (
    !release &&
    !shared &&
    !sourceOnly.includes(p) &&
    !config.source.includes(p) &&
    !config.required.includes(p) &&
    p !== 'scripts/lifecycle.lock.json'
  )
    fail('review source resource: ' + p)
  if (
    release &&
    included(p, kind) &&
    !shared &&
    !config.release.includes(p) &&
    !config.releaseRequired.includes(p)
  )
    fail('review release resource: ' + p)
  if (
    release &&
    !included(p, kind) &&
    !sourceOnly.includes(p) &&
    ![
      'scripts/manifest.json',
      'scripts/lifecycle.lock.json',
      '.github/workflows/ci.yml',
      '.gitignore',
      'tsconfig.json',
      'pnpm-lock.yaml',
      'yarn.lock',
      'uv.lock',
    ].includes(p)
  )
    fail('review release resource: ' + p)
}
export function gather(base = root, kind = 'source', strict = false, exporting = false) {
  const result = {},
    release = kind === 'release'
  function walk(sub) {
    for (const e of fs.readdirSync(path.join(base, sub), { withFileTypes: true })) {
      const p = sub ? sub + '/' + e.name : e.name
      if (excluded(p)) {
        if (strict) fail('extra excluded entry')
        continue
      }
      if (e.isSymbolicLink()) fail('link in input')
      if (e.isDirectory()) {
        walk(p)
        continue
      }
      if (exporting) reviewFile(p, kind)
      if (!included(p, kind)) {
        if (strict || (!release && /\.([cm]?[jt]sx?|py|html?|css)$/i.test(p)))
          fail('unlisted file: ' + p)
        continue
      }
      if (!e.isFile() || Object.hasOwn(result, p) || p === '__proto__') fail('invalid entry')
      const data = fs.readFileSync(checked(base, p))
      scan(data, p)
      result[p] = hash(data)
    }
  }
  walk('')
  for (const p of release ? config.releaseRequired : config.required)
    if (!Object.hasOwn(result, p)) fail('missing required: ' + p)
  for (const p of config.runtimeRequired || [])
    if (!Object.hasOwn(result, p)) fail('missing runtime resource: ' + p)
  if (!Object.keys(result).length) fail('empty inventory')
  return result
}
export function fingerprint(files) {
  return hash(
    Object.keys(files)
      .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
      .map((p) => (files[p] ?? 'null') + '  ' + p + '\n')
      .join(''),
  )
}
export function snapshot(target, files, base = root) {
  outside(target)
  if (!Object.keys(files).length) fail('empty snapshot')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.mkdirSync(target)
  for (const [p, expected] of Object.entries(files)) {
    if (!included(p) && !included(p, 'release')) fail('invalid copy path')
    const b = fs.readFileSync(checked(base, p))
    if (hash(b) !== expected) fail('source changed: ' + p)
    scan(b, p)
    write(path.join(target, p), b)
  }
  verifySnapshot(target, files)
}
export function verifySnapshot(dir, files) {
  outside(dir)
  if (!Object.keys(files).length) fail('empty snapshot')
  const names = fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  let count = 0
  for (const e of names) {
    if (e.isSymbolicLink()) fail('snapshot link')
    if (e.isDirectory()) continue
    const p = path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/')
    if (!Object.hasOwn(files, p) || hash(fs.readFileSync(checked(dir, p))) !== files[p])
      fail('snapshot mismatch: ' + p)
    count++
  }
  if (count !== Object.keys(files).length) fail('snapshot incomplete')
}
export function exportTree(dest, kind = 'source') {
  if (!dest) fail('target required')
  const files = gather(root, kind, false, true)
  snapshot(path.resolve(dest), files)
  if (fingerprint(gather(root, kind, false, true)) !== fingerprint(files)) fail('source changed')
  return { count: Object.keys(files).length, scope: kind, verified: false, digest: fingerprint(files) }
}
export function redact(s) {
  return String(s)
    .split(/\r?\n/)
    .map((line) =>
      field.test(line) ||
      pattern.test(line) ||
      /(secret|password|token|cookie|authorization|api.key|bearer|private.key)/i.test(line)
        ? '[redacted]'
        : line,
    )
    .join('\n')
}
