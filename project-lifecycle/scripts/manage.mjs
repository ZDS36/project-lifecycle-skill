import { config as policy, excluded, gather, snapshot, fingerprint } from '../assets/js/files.mjs'
import { inspect, openIds } from '../assets/js/archive.mjs'
import os from 'node:os'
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
      if (p === f) return entry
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
// Match Python's Path.resolve() on Windows, including 8.3 ancestors of a new project.
function nativePath(p) {
  let parent = p
  while (!stat(parent)) {
    if (parent === path.dirname(parent)) stop('missing project volume')
    parent = path.dirname(parent)
  }
  return path.resolve(fs.realpathSync.native(parent), path.relative(parent, p))
}
function runnerRoot(p, stack) {
  if (process.platform === 'win32' && stack === 'python') return nativePath(p)
  return stat(p) ? fs.realpathSync(p) : p
}
function externalArchive(root, archive) {
  plain(archive, true)
  const project = nativePath(root)
  const base = nativePath(archive)
  const diff = path.relative(project, base)
  if (!diff || (!path.isAbsolute(diff) && diff.split(path.sep)[0] !== '..'))
    stop('archive must be external')
  const child = path.relative(base, project).split(path.sep)[0].toLowerCase()
  if (['migration', 'batches', 'runs', 'v2'].includes(child)) stop('project overlaps archive storage')
}
// Optional local registry. Never import or execute code from registered projects.
function spaces(register, targets) {
  const index = path.resolve(
    process.env.PL_PROJECTS || path.join(os.homedir(), '.project-lifecycle', 'projects'),
  )
  function project(p, custom) {
    if (!p || !path.isAbsolute(p) || !plain(p, true)) stop('absolute project path required')
    const lock = path.join(p, 'scripts/lifecycle.lock.json')
    const saved = plain(lock) && JSON.parse(read(lock))
    if (!validLock(saved)) stop('unmanaged project')
    const root = runnerRoot(p, saved.stack)
    const archive = path.resolve(
      root,
      custom || process.env.PROJECT_ARCHIVE_ROOT || '../_archives/' + path.basename(root),
    )
    externalArchive(root, archive)
    return { root, archive }
  }
  if (register) {
    if (targets.length !== 1) stop('register TARGET')
    const row = project(targets[0])
    plain(index, true)
    const f = path.join(index, hash(row.root) + '-record.json')
    if (!plain(f)) put(f, JSON.stringify(row))
    else if (read(f) !== JSON.stringify(row)) stop('registry mismatch')
    return row
  }
  if (!targets.length) stop('space TARGET... | --all')
  const rows =
    targets[0] === '--all' && targets.length === 1
      ? plain(index, true)
        ? fs
            .readdirSync(index)
            .filter((n) => /^[a-f0-9]{64}-record\.json$/.test(n))
            .map((n) => {
              try {
                const f = path.join(index, n)
                plain(f)
                const row = JSON.parse(read(f))
                if (n !== hash(row.root) + '-record.json' || !path.isAbsolute(row.archive))
                  stop('invalid registry')
                return row
              } catch (e) {
                return { entry: n, blocked: e.message }
              }
            })
        : []
      : targets.map((root) => ({ root }))
  const seen = new Set()
  const projects = rows.map((row) => {
    if (row.blocked) return row
    try {
      const { root, archive } = project(row.root, row.archive)
      const f = path.join(root, 'scripts/manifest.json')
      plain(f)
      if (seen.has(root)) return { project: root, archive, duplicate: true }
      seen.add(root)
      return inspect(root, archive, JSON.parse(read(f)).archive || {})
    } catch (e) {
      return { project: row.root, blocked: e.message }
    }
  })
  const totals = {}
  for (const key of ['bytes', 'temp', 'saved', 'reclaimable', 'ordinary'])
    totals[key] = projects.reduce((n, p) => n + (p[key] || 0), 0)
  return { projects, totals, incomplete: projects.some((row) => row.blocked) }
}
function plan([action, target, stack, ...options]) {
  if (action === 'space' || action === 'register')
    return { ...spaces(action === 'register', [target, stack, ...options].filter(Boolean)), conflicts: [] }
  if (['-h', '--help'].includes(action) && target === undefined)
    return {
      version: VERSION,
      usage:
        'manage.mjs init|adopt|upgrade|audit TARGET STACK [--apply] | register TARGET | space TARGET... | space --all',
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
  const guess = discovery?.stacks.length === 1 && discovery.stacks[0] !== 'other' ? discovery.stacks[0] : null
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
  const templateManifest = hash(files['scripts/manifest.json'])
  if (
    saved &&
    plain(path.join(root, 'AGENTS.md')) &&
    read(path.join(root, 'AGENTS.md')).includes('批量删除') &&
    !files['AGENTS.md'].includes('批量删除')
  ) {
    files['AGENTS.md'] = files['AGENTS.md'].replace('归档默认手动清理。', '禁止批量删除。归档默认手动清理。')
  }
  // Adopt only explicitly reviewed extra files. Never infer permission from discovery.
  if (action === 'adopt' && !saved && process.env.PL_ADOPT_FILES) {
    const scope = process.env.PL_ADOPT_FILES
    const diff = path.relative(root, scope)
    if (
      !path.isAbsolute(scope) ||
      (!path.isAbsolute(diff) && diff.split(path.sep)[0] !== '..') ||
      !plain(scope)
    )
      stop('external allowlist required')
    const extra = JSON.parse(read(scope)),
      cfg = JSON.parse(files['scripts/manifest.json'])
    if (!Array.isArray(extra) || !extra.length) stop('expected exact source paths')
    Object.assign(policy, cfg)
    for (const p of extra) {
      if (excluded(p) || !plain(path.join(root, p))) stop('invalid source allowlist entry')
    }
    cfg.source = [...new Set([...cfg.source, ...extra])]
    cfg.sourceOnly = [
      ...new Set([...cfg.sourceOnly, ...extra.filter((p) => !/\.[cm]?[jt]sx?$|\.py$/i.test(p))]),
    ]
    files['scripts/manifest.json'] = JSON.stringify(cfg, null, 2) + '\n'
  }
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
  const ownerRoot = runnerRoot(root, type)
  const archive = path.resolve(
    ownerRoot,
    process.env.PROJECT_ARCHIVE_ROOT || '../_archives/' + path.basename(ownerRoot),
  )
  if (action === 'upgrade' && changes.length) {
    externalArchive(root, archive)
    const unclosed = openIds(archive, hash(ownerRoot)).open
    if (unclosed.length)
      return { ...result, open: unclosed, conflicts: [...conflicts, 'open batches'], critical: true }
  }
  if (action === 'audit' || !options.includes('--apply') || result.critical) return result
  if (!changes.length && (conflicts.length || (saved && saved.version === VERSION))) return result
  externalArchive(root, archive)
  const d = path.join(archive, 'migration', randomUUID())
  // Pin a self-contained baseline before changing the first file. Use trusted reader code.
  let baseline
  if (action !== 'init') {
    const manifest = path.join(root, 'scripts/manifest.json')
    const template = JSON.parse(files['scripts/manifest.json'])
    const old = saved && plain(manifest) ? JSON.parse(read(manifest)) : null
    Object.assign(policy, old || template, {
      required: old?.required || [],
      runtimeRequired: old?.runtimeRequired || [],
      exclude: [...new Set([...template.exclude, ...(old?.exclude || [])])],
    })
    const inventory = () => gather(root, 'source', false, true)
    const paths = inventory()
    for (const { p, old } of changes) if (old && paths[p] !== old) stop('missing migration input: ' + p)
    snapshot(path.join(d, 'before'), paths, root)
    const digest = fingerprint(paths)
    if (digest !== fingerprint(inventory())) stop('unstable migration baseline')
    baseline = { files: paths, digest }
  }
  const rec = {
    ...result,
    project: hash(ownerRoot),
    baseline,
    base,
    version: VERSION,
    changes,
  }
  put(path.join(d, 'plan.json'), JSON.stringify(rec, null, 2))
  if (previous) put(path.join(d, 'old-lock.json'), previous)
  const lock = { format: 1, version: VERSION, stack: type, name, base }
  for (const { p, old } of changes) {
    const f = path.join(root, p)
    put(f, files[p], old)
    if (hash(fs.readFileSync(f)) !== base[p]) stop('write mismatch')
  }
  // Extra adoption paths belong to the project. Preserve the pristine template for later three-way comparisons.
  if (!saved && action === 'adopt') lock.base['scripts/manifest.json'] = templateManifest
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
