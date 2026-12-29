import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { templates, VERSION } from './templates.mjs'
const hash = (b) => createHash('sha256').update(b).digest('hex')
const read = (f) => fs.readFileSync(f, 'utf8')
const stop = (reason) => {
  throw Error(reason)
}
const stat = (f) => {
  try {
    return fs.lstatSync(f)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
function plain(f) {
  for (let p = f; ; p = path.dirname(p)) {
    const entry = stat(p)
    if (entry?.isSymbolicLink() || (entry?.isFile() && entry.nlink !== 1)) stop('linked path')
    if (path.dirname(p) === p) return
  }
}
function put(f, data, expected = null) {
  plain(f)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  if (expected !== null && (!stat(f) || hash(fs.readFileSync(f)) !== expected)) stop('concurrent change')
  fs.writeFileSync(f, data, { flag: expected === null ? 'wx' : 'w' })
}
function detect(root) {
  const names = fs.readdirSync(root)
  if (names.includes('tsconfig.json')) return 'ts'
  if (names.includes('package.json')) return 'node'
  if (names.some((p) => /\.py$|^pyproject\.toml$/.test(p))) return 'python'
  if (names.includes('index.html')) return 'web'
  return 'js'
}
function plan([action, target, stack, ...options]) {
  if (['-h', '--help'].includes(action) && target === undefined)
    return {
      version: VERSION,
      usage: 'manage.mjs init|adopt|upgrade|audit TARGET STACK [--apply]',
      stacks: ['node', 'js', 'ts', 'python', 'web', 'auto'],
      default: 'preview',
      audit: 'read-only',
      conflicts: [],
    }
  if (
    target?.trim().startsWith('-') ||
    stack?.trim().startsWith('-') ||
    (stack !== undefined && !stack) ||
    options.length > 1 ||
    (options.length && (options[0] !== '--apply' || action === 'audit'))
  )
    stop('unexpected argument; use --help (preview is the default)')
  if (!['init', 'adopt', 'upgrade', 'audit'].includes(action) || !target?.trim())
    stop('init|adopt|audit|upgrade TARGET [node|js|ts|python|web|auto] [--apply]')
  const root = path.resolve(target),
    exists = stat(root)
  plain(root)
  if (!exists && action !== 'init') stop('missing project')
  if (exists && !exists.isDirectory()) stop('not a directory')
  const meta = path.join(root, 'scripts/lifecycle.lock.json')
  plain(meta)
  const previous = stat(meta) ? read(meta) : null
  const saved = previous ? JSON.parse(previous) : null
  if (saved && (saved.format !== 1 || !saved.base || !saved.version)) stop('unknown ownership record')
  if (
    saved &&
    action === 'upgrade' &&
    saved.version !== VERSION &&
    (!/^\d+\.\d+\.\d+$/.test(saved.version) ||
      saved.version.localeCompare(VERSION, 'en', { numeric: true }) > 0)
  )
    stop('unknown or newer template version; refusing downgrade')
  const type = stack && stack !== 'auto' ? stack : saved?.stack || (exists ? detect(root) : 'node')
  if (saved && saved.stack !== type) stop('stack change requires manual migration')
  if (action === 'init' && exists && !saved && fs.readdirSync(root).length)
    stop('use adopt for an existing project')
  if (action === 'upgrade' && !saved) stop('establish ownership with adopt')
  if (saved && saved.version !== VERSION && action !== 'upgrade' && action !== 'audit')
    stop('use upgrade explicitly')
  const name = saved?.name || path.basename(root)
  if (typeof name !== 'string' || !/^[\p{L}\p{N} _.-]{1,90}$/u.test(name)) stop('invalid project name')
  const files = templates(type, name)
  const base = { ...saved?.base },
    changes = [],
    conflicts = [],
    custom = []
  for (const [p, value] of Object.entries(files)) {
    const f = path.join(root, p)
    plain(f)
    const old = stat(f) ? hash(fs.readFileSync(f)) : null
    // The first history row belongs to the project, not to later template versions.
    if (p === 'docs/HISTORY.md' && old && saved && base[p]) continue
    if (old === hash(value)) {
      base[p] = old
      continue
    }
    if ((old === null && !base[p]) || (old === base[p] && action === 'upgrade')) {
      changes.push({ p, old })
      base[p] = hash(value)
    } else if (old !== null && base[p] === hash(value)) {
      custom.push(p)
    } else conflicts.push(p)
  }
  for (const p of Object.keys(base)) if (!Object.hasOwn(files, p)) conflicts.push(p)
  const critical = conflicts.some((p) =>
    /^(AGENTS\.md|scripts\/|\.github\/|\.gitignore|docs\/CONTRACTS\.md)/.test(p),
  )
  const result = {
    mode: action,
    stack: type,
    changes: changes.map((c) => c.p),
    conflicts,
    custom,
    critical,
    applied: false,
    verified: false,
  }
  if (action === 'audit' || !options.includes('--apply') || critical) return result
  if (!changes.length && (conflicts.length || (saved && saved.version === VERSION))) return result
  const archive = path.resolve(
    root,
    process.env.PROJECT_ARCHIVE_ROOT || '../_archives/' + path.basename(root),
  )
  plain(archive)
  const rel = path.relative(root, archive)
  if (!rel || (!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..')) stop('archive must be external')
  const d = path.join(archive, 'migration', randomUUID())
  const rec = { ...result, base, version: VERSION, changes }
  put(path.join(d, 'plan.json'), JSON.stringify(rec, null, 2))
  if (previous) put(path.join(d, 'old-lock.json'), previous)
  for (const { p, old } of changes)
    if (old) {
      const data = fs.readFileSync(path.join(root, p)),
        copy = path.join(d, 'before', p)
      if (hash(data) !== old) stop('change before backup')
      put(copy, data)
      if (hash(fs.readFileSync(copy)) !== old) stop('backup mismatch')
    }
  const lock = { format: 1, version: VERSION, stack: type, name, base }
  for (const { p, old } of changes) {
    const f = path.join(root, p)
    put(f, files[p], old)
    if (hash(fs.readFileSync(f)) !== base[p]) stop('write mismatch')
  }
  if (!conflicts.length || !saved) {
    const next = JSON.stringify(lock, null, 2) + '\n'
    if (next !== previous) put(meta, next, previous ? hash(previous) : null)
  }
  return { ...result, applied: true, checkpoint: d }
}
try {
  const result = plan(process.argv.slice(2))
  console.log(JSON.stringify(result))
  if (result.conflicts.length) process.exitCode = 2
} catch (e) {
  console.error(e.message)
  process.exitCode = 2
}
