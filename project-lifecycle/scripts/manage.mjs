import { discover } from './discover.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { templates, VERSION, validLock, validProjectName } from './templates.mjs'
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
// Validate parents first, including on Windows where a file parent can look like ENOENT.
function plain(f, directory = false) {
  const parts = []
  for (let p = f; ; p = path.dirname(p)) {
    parts.push(p)
    if (path.dirname(p) === p) break
  }
  for (const p of parts.reverse()) {
    const entry = stat(p)
    if (!entry) return
    if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink !== 1)) stop('linked path')
    if (p !== f || directory) {
      if (!entry.isDirectory()) stop('expected directory')
    } else {
      if (!entry.isFile()) stop('expected regular file')
      return entry
    }
  }
}
function put(f, data, expected = null) {
  plain(f)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  if (expected !== null && (!stat(f) || hash(fs.readFileSync(f)) !== expected)) stop('concurrent change')
  fs.writeFileSync(f, data, { flag: expected === null ? 'wx' : 'w' })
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
  const root = path.resolve(target)
  plain(root, true)
  const exists = stat(root)
  if (!exists && action !== 'init') stop('missing project')
  const meta = path.join(root, 'scripts/lifecycle.lock.json')
  const info = plain(meta)
  if (info && info.size > 256 * 1024) stop('unsafe ownership record')
  const previous = info ? read(meta) : null
  const saved = previous ? JSON.parse(previous) : null
  if (previous !== null && !validLock(saved)) stop('unknown ownership record')
  if (
    saved &&
    action === 'upgrade' &&
    saved.version !== VERSION &&
    (!/^\d+\.\d+\.\d+$/.test(saved.version) ||
      saved.version.localeCompare(VERSION, 'en', { numeric: true }) > 0)
  )
    stop('unknown or newer template version; refusing downgrade')
  const discovery = exists && !saved ? discover(root) : null
  const guess =
    discovery?.stacks.length === 1 && discovery.stacks[0] !== 'other' ? discovery.stacks[0] : null
  const explicit = stack && stack !== 'auto'
  const uncertain =
    !explicit &&
    !saved &&
    !!discovery &&
    action !== 'init' &&
    (discovery.partial || discovery.roots.length > 1 || !guess)
  const type = explicit ? stack : saved?.stack || guess || 'node'
  if (uncertain && (discovery.stacks.length || discovery.partial))
    return {
      mode: action,
      stack: null,
      discovery,
      changes: [],
      conflicts: ['stack'],
      critical: true,
      next: 'Choose the intended application directory and stack before applying.',
      applied: false,
      verified: false,
    }
  if (saved && saved.stack !== type) stop('stack change requires manual migration')
  if (action === 'init' && exists && !saved && fs.readdirSync(root).length)
    stop('use adopt for an existing project')
  if (action === 'upgrade' && !saved) stop('establish ownership with adopt')
  if (saved && saved.version !== VERSION && action !== 'upgrade' && action !== 'audit')
    stop('use upgrade explicitly')
  const name = saved?.name || path.basename(root)
  if (!validProjectName(name)) stop('invalid project name')
  const files = templates(type, name)
  const base = { ...saved?.base },
    changes = [],
    conflicts = [],
    custom = []
  for (const [p, value] of Object.entries(files)) {
    const f = path.join(root, p)
    const old = plain(f) ? hash(fs.readFileSync(f)) : null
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
    /^(LICENSE$|AGENTS\.md|scripts\/|\.github\/|\.gitignore|docs\/CONTRACTS\.md)/.test(p),
  )
  if (uncertain && !critical) conflicts.push('stack')
  const result = {
    mode: action,
    ...(discovery ? { discovery } : {}),
    ...(conflicts.includes('README.md')
      ? {
          next: 'Preserve the current README and merge the offline verification section before running checks.',
        }
      : {}),
    stack: uncertain ? null : type,
    changes: uncertain ? [] : changes.map((c) => c.p),
    conflicts,
    custom,
    critical: critical || uncertain,
    applied: false,
    verified: false,
  }
  if (action === 'audit' || !options.includes('--apply') || result.critical) return result
  if (!changes.length && (conflicts.length || (saved && saved.version === VERSION))) return result
  const archive = path.resolve(
    root,
    process.env.PROJECT_ARCHIVE_ROOT || '../_archives/' + path.basename(root),
  )
  plain(archive, true)
  const rel = path.relative(root, archive)
  if (!rel || (!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..'))
    stop('archive must be external')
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
