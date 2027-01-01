// Format 2. Shared data stays immutable. Only this module handles managed reclamation.
import fs from 'node:fs'
import path from 'node:path'
import {
  root,
  archive,
  config,
  outside,
  checked,
  rel,
  hash,
  scan,
  fail,
  save,
  write,
  json,
  unique,
  fingerprint,
  verifySnapshot,
} from './files.mjs'
const join = path.join,
  exists = fs.existsSync
const uuid = (s) => typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s)
const hex = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const names = (d) => (exists(outside(d)) ? fs.readdirSync(d).sort() : [])
const read = (d, p) => fs.readFileSync(checked(outside(d), p))
const data = (d, p) => JSON.parse(read(d, p))
const home = (a = archive, owner = hash(root)) => join(a, 'v2', owner.slice(0, 20))
const base = home()
function object(sha, h = base) {
  if (!hex(sha)) fail('bad object id')
  return join(h, 'objects', sha.slice(0, 2), sha)
}
export function content(sha, h = base) {
  const f = object(sha, h)
  const bytes = read(path.dirname(f), sha)
  if (hash(bytes) !== sha) fail('object mismatch: ' + sha)
  return bytes
}
export function capture(files) {
  if (!Object.keys(files).length) fail('empty snapshot')
  for (const [p, sha] of Object.entries(files)) {
    const b = readSource(p)
    if (hash(b) !== sha) fail('source changed: ' + p)
    const f = object(sha)
    if (!exists(outside(f))) write(f, b)
    content(sha)
  }
  return fingerprint(files)
}
function readSource(p) {
  const b = fs.readFileSync(checked(root, p))
  scan(b, p)
  return b
}
export function validateObjects(m) {
  if (!Object.keys(m.files).length || fingerprint(m.files) !== m.digest) fail('damaged snapshot')
  for (const [p, sha] of Object.entries(m.files)) {
    rel(p)
    if (!m.partial || sha !== null) content(sha)
  }
}
let active
function journal(h = base) {
  const list = names(join(h, 'journal')).filter((n) => join(h, 'journal', n) !== active)
  for (let i = 0; i < list.length; i++) {
    if (!/^\d{12}\.(ok|[a-f0-9-]{36}\.[a-f0-9]{64})$/.test(list[i]) || Number(list[i].slice(0, 12)) !== i + 1)
      fail('busy or interrupted transaction: ' + list[i])
  }
  return list
}
// Exclusive slot. A stale reader must recheck after acquiring it. Never steal an unfinished slot.
export function transaction(fn) {
  const marker = join(base, 'project.json')
  if (!exists(outside(marker))) save(marker, { project: hash(root) })
  if (data(base, 'project.json').project !== hash(root)) fail('archive owner mismatch')
  const prev = journal(),
    seq = String(prev.length + 1).padStart(12, '0')
  const f = join(base, 'journal', seq)
  const lock = f + '.lock'
  save(lock, { pid: process.pid })
  active = lock
  let suffix = 'ok'
  try {
    if (names(path.dirname(f)).some((x) => x.startsWith(seq + '.') && x !== seq + '.lock'))
      fail('retry concurrent change')
    const result = fn()
    if (['pass', 'cancelled'].includes(result?.status) && uuid(result.id)) {
      suffix = result.id + '.' + hash(read(join(archive, 'batches', result.id), 'final.json'))
    }
    return result
  } finally {
    active = undefined
    const target = f + '.' + suffix
    if (!names(path.dirname(f)).some((x) => x.startsWith(seq + '.') && x !== seq + '.lock'))
      fs.renameSync(lock, target)
    else fs.renameSync(lock, join(base, 'retry-' + unique()))
  }
}
export function history(h = base) {
  return journal(h)
    .filter((k) => !k.endsWith('.ok'))
    .map((k) => k.split('.').slice(1))
}
export function latest() {
  const pair = history().at(-1)
  if (!pair) return
  const bytes = read(join(archive, 'batches', pair[0]), 'final.json')
  if (hash(bytes) !== pair[1]) fail('broken history')
  return JSON.parse(bytes)
}
function recordNames(d) {
  const entries = names(d).filter(
    (n) =>
      n === 'full.json' ||
      n === 'batch.json' ||
      n === 'L3.json' ||
      /^(pending-|after-|evidence-|done-).*\.json$/.test(n),
  )
  return entries.concat(names(join(d, 'original')).map((n) => 'original/' + n + '/meta.json'))
}
function records(d) {
  return Object.fromEntries(recordNames(d).map((p) => [p, hash(read(d, p))]))
}
export function seal(d, b, r, result) {
  if (b.format !== 2) return
  result.resolved = Array.isArray(r.resolved) ? r.resolved.filter(uuid) : []
  result.pin = r.pin === true || r.release === true
  result.records = records(d)
  result.runs = {}
  for (const id of result.level === 'L0' || result.status === 'cancelled' ? [] : result.run.split(',')) {
    const dir = join(archive, 'runs', id)
    result.runs[id] = ['plan.json', 'result.json'].map((p) => hash(read(dir, p)))
  }
  result.attachments = {}
  // A later review need not repeat attachments or run IDs from a pending review.
  for (const name of Object.keys(result.records).filter((n) => n.startsWith('pending-review-'))) {
    const old = data(d, name)
    if (
      name !== 'pending-review-' + hash(JSON.stringify(old)) + '.json' ||
      hash(read(d, old.report)) !== old.evidence
    )
      fail('changed pending review')
    for (const [p, sha] of Object.entries(old.attachments)) {
      if (hash(read(p.startsWith('runs/') ? archive : d, p)) !== sha) fail('changed pending attachment')
      result.attachments[p] = sha
    }
    for (const [id, sums] of Object.entries(old.runs)) {
      const dir = join(archive, 'runs', id)
      if (!uuid(id) || hash(read(dir, 'plan.json')) !== sums[0] || hash(read(dir, 'result.json')) !== sums[1])
        fail('changed pending run')
      for (const s of data(dir, 'result.json').steps)
        if (hash(read(dir, s.log)) !== s.logDigest) fail('changed pending log')
      result.runs[id] = sums
    }
  }
  for (const p of r.attachments || []) {
    if (!/^(scratch|runs)\//.test(p)) fail('invalid evidence path')
    if (p.startsWith('runs/')) {
      const run = p.split('/')[1]
      if (!uuid(run) || data(join(archive, 'runs', run), 'plan.json').project !== b.project)
        fail('foreign attachment')
    }
    result.attachments[p] = hash(read(p.startsWith('runs/') ? archive : d, p))
  }
}
export function scratch(d, task) {
  if (!task) {
    const p = outside(join(d, 'scratch', unique()))
    fs.mkdirSync(p, { recursive: true })
    return { path: p }
  }
  if (!uuid(task)) fail('invalid task')
  const dir = outside(join(d, 'scratch', task))
  if (!exists(dir)) fail('missing task')
  const files = inventory(dir)
  save(join(d, 'done-' + task + '.json'), { files })
  return { count: Object.keys(files).length }
}
function walk(d, visit, prefix = '') {
  for (const name of names(d)) {
    const p = prefix + name,
      f = join(d, name),
      st = fs.lstatSync(f)
    if (st.isSymbolicLink()) fail('linked archive entry')
    if (st.isDirectory()) walk(f, visit, p + '/')
    else if (st.isFile() && st.nlink === 1) visit(f, p, st.size)
    else fail('unsafe archive entry')
  }
}
export function inventory(d) {
  const files = Object.create(null)
  walk(d, (f, p) => {
    files[rel(p)] = hash(read(d, p))
  })
  return files
}
export function restore(d, b, target, point = '--before') {
  const dest = outside(path.resolve(target))
  const diff = path.relative(archive, dest)
  if (exists(dest) || (!path.isAbsolute(diff) && diff.split(path.sep)[0] !== '..'))
    fail('new external destination required')
  if (exists(join(d, 'retired.json'))) fail('snapshot retired')
  const modern = b.format === 2
  const files = Object.create(null),
    absent = [],
    legacy = {}
  let scope = 'per-file'
  if (point === '--after') {
    const f = data(d, 'final.json')
    if (!f.tree || f.status !== 'pass') fail('no complete final snapshot')
    if (modern) {
      const m = data(d, f.tree)
      if (f.digest !== m.digest) fail('wrong final tree')
      validateObjects(m)
      for (const [p, sha] of Object.entries(m.files)) {
        if (m.partial && sha === null) absent.push(p)
        else files[p] = sha
      }
      if (m.partial) scope = 'partial-after'
    } else {
      const dir = outside(join(d, rel(f.tree)))
      Object.assign(files, inventory(dir))
      if (fingerprint(files) !== f.digest) fail('legacy tree mismatch')
      for (const p in files) legacy[p] = dir
    }
    if (scope !== 'partial-after') scope = 'after'
  } else if (exists(join(d, 'full.json')) && point !== '--original') {
    const m = data(d, 'full.json')
    if (modern) validateObjects(m)
    else verifySnapshot(join(d, 'before'), m.files)
    scope = m.point
    Object.assign(files, m.files)
    for (const p in files) legacy[p] = join(d, 'before')
  } else {
    if (b.level >= 'L2' && point !== '--original') fail('missing full snapshot')
    for (const n of names(join(d, 'original'))) {
      const dir = join(d, 'original', n),
        m = data(dir, 'meta.json'),
        p = rel(m.file)
      if (hash(p) !== n) fail('wrong original')
      if (m.sha === null) {
        absent.push(p)
        continue
      }
      files[p] = m.sha
      legacy[p] = join(dir, 'tree')
      if (modern) content(m.sha)
      else verifySnapshot(legacy[p], { [p]: m.sha })
    }
  }
  for (const p in files) rel(p)
  if (!Object.keys(files).length && !absent.length) fail('empty backup')
  fs.mkdirSync(dest)
  for (const [p, sha] of Object.entries(files))
    write(join(dest, p), modern ? content(sha) : read(legacy[p], p))
  if (Object.keys(files).length) verifySnapshot(dest, files)
  return { scope, count: Object.keys(files).length, absent, digest: fingerprint(files) }
}

function batchIds(a, owner) {
  return names(join(a, 'batches')).filter(
    (id) => uuid(id) && data(join(a, 'batches', id), 'batch.json').project === owner,
  )
}
export function openIds(a = archive, owner = hash(root)) {
  return {
    open: batchIds(a, owner).filter((id) => !exists(join(a, 'batches', id, 'final.json'))),
  }
}
function finalRecord(d, id, expected, a) {
  const bytes = read(d, 'final.json'),
    f = JSON.parse(bytes)
  for (const [p, sha] of Object.entries(f.attachments))
    if (hash(read(p.startsWith('runs/') ? a : d, p)) !== sha) fail('broken attachment')
  if (
    !expected ||
    hash(bytes) !== expected ||
    f.id !== id ||
    (f.status === 'cancelled'
      ? f.pin !== true
      : f.status !== 'pass' || hash(read(d, f.report)) !== f.evidence)
  )
    fail('unsealed batch ' + id)
  const rec = records(d)
  if (
    Object.keys(rec).length !== Object.keys(f.records).length ||
    Object.keys(rec).some((k) => rec[k] !== f.records[k])
  )
    fail('record changed')
  for (const [run, sums] of Object.entries(f.runs)) {
    const dir = join(a, 'runs', run)
    if (!uuid(run) || hash(read(dir, 'plan.json')) !== sums[0] || hash(read(dir, 'result.json')) !== sums[1])
      fail('broken run')
    for (const s of data(dir, 'result.json').steps)
      if (hash(read(dir, s.log)) !== s.logDigest) fail('broken log')
  }
  return f
}
export function checkClosed(d, id, seals = new Map(history())) {
  return finalRecord(d, id, seals.get(id), archive)
}
export function inspect(project = root, a = archive, policy = config.archive || {}, detail = false) {
  const owner = hash(project),
    h = home(a, owner),
    keep = policy.keep ?? 10
  if (!Number.isSafeInteger(keep) || keep < 1) fail('invalid keep')
  if (exists(outside(h)) && data(h, 'project.json').project !== owner) fail('archive owner mismatch')
  const order = new Map(history(h)),
    closed = new Map(),
    pinned = new Set(),
    open = [],
    runs = [],
    blocked = new Set()
  const protectedFiles = new Set(),
    refs = new Map(),
    sizes = new Map(),
    files = [],
    temporary = []
  let bytes = 0,
    temp = 0,
    logical = 0,
    legacy = 0,
    lastFull
  const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const protect = (dir, items) => {
    for (const [p, sha] of Object.entries(items)) {
      const src = p.startsWith('runs/') ? a : dir
      if (hash(read(src, p)) !== sha) fail('broken attachment')
      protectedFiles.add(key(join(src, p)))
    }
  }
  const add = (dir, entries, id) => {
    for (const [p, sha] of Object.entries(entries)) {
      if (!uuid(id) && id !== null) fail('invalid scratch owner')
      if (path.basename(path.dirname(dir)) === 'runs' && !/^scratch-\d+\//.test(p))
        fail('unexpected scratch path')
      const f = join(dir, rel(p))
      const busy =
        path.basename(path.dirname(dir)) === 'runs'
          ? join(dir, p.split('/')[0], '.pl-active')
          : join(dir, '.pl-active')
      if (!exists(busy) && exists(f) && hash(read(dir, p)) === sha)
        temporary.push({
          path: f,
          busy,
          sha,
          batch: id,
          reason: 'finished scratch',
          size: fs.statSync(f).size,
        })
    }
  }
  const owned = [h]
  for (const id of batchIds(a, owner)) {
    const d = join(a, 'batches', id),
      b = data(d, 'batch.json')
    owned.push(d)
    if (b.format === undefined) {
      legacy++
      continue
    }
    if (b.format !== 2 || b.id !== id) fail('unknown archive version or owner')
    const unfinished = !exists(join(d, 'final.json'))
    if (unfinished) open.push(id)
    const f = unfinished ? { records: records(d), attachments: {} } : finalRecord(d, id, order.get(id), a)
    protect(d, f.attachments)
    const retired = exists(join(d, 'retired.json'))
    if (retired && data(d, 'retired.json').seal !== order.get(id)) fail('invalid retirement')
    const hashes = []
    for (const p of Object.keys(f.records)) {
      const m = data(d, p)
      if (p.startsWith('original/') && m.sha !== null) hashes.push(m.sha)
      if (p === 'full.json' || p.startsWith('after-') || p.startsWith('pending-tree-')) {
        if (fingerprint(m.files) !== m.digest || !Object.keys(m.files).length) fail('bad manifest')
        for (const sha of Object.values(m.files)) if (!m.partial || sha !== null) hashes.push(sha)
      }
      if (p.startsWith('done-') && !uuid(p.slice(5, -5))) fail('wrong scratch')
      if (f.status === 'pass' && p.startsWith('done-')) add(join(d, 'scratch', p.slice(5, -5)), m.files, id)
    }
    if (!retired && (f.pin || exists(join(d, 'pin.json')))) pinned.add(id)
    closed.set(id, { f, retired, hashes })
  }
  for (const run of names(join(a, 'runs'))) {
    if (!uuid(run)) continue
    const dir = join(a, 'runs', run)
    if (!exists(join(dir, 'plan.json'))) continue
    const plan = data(dir, 'plan.json')
    if (plan.project !== owner) continue
    owned.push(dir)
    const id = plan.batch
    const r = exists(join(dir, 'result.json')) ? data(dir, 'result.json') : null
    if (!r || r.status !== 'pass' || r.batch !== id || r.run !== run) {
      if (
        id &&
        (!r ||
          r.status !== 'fail' ||
          r.run !== run ||
          r.batch !== id ||
          !closed.get(id)?.f.resolved?.includes(run))
      )
        blocked.add(id)
      continue
    }
    if (!exists(join(dir, 'receipt.json'))) {
      if (id) blocked.add(id)
      continue
    }
    const receipt = data(dir, 'receipt.json')
    if (
      receipt.project !== owner ||
      receipt.run !== run ||
      receipt.hash !== hash(read(dir, 'result.json')) ||
      receipt.plan !== hash(read(dir, 'plan.json'))
    )
      fail('invalid run receipt')
    if (Object.keys(r.scratch || {}).some((p) => !r.steps.some((_, i) => p.startsWith('scratch-' + i + '/'))))
      fail('unknown step')
    if (!id || closed.get(id)?.f.status === 'pass') runs.push([dir, r, id])
  }
  for (const [dir, r, id] of runs) if (!blocked.has(id)) add(dir, r.scratch || {}, id || null)
  const ordinary = []
  for (const id of order.keys()) {
    const entry = closed.get(id)
    if (!entry) fail('missing historical record')
    if (entry.retired || entry.f.status === 'cancelled') continue
    if (entry.f.point !== 'per-file') lastFull = id
    if (entry.f.changed.length && !pinned.has(id) && !blocked.has(id)) ordinary.push(id)
  }
  const window = new Set(ordinary.slice(-keep)),
    retire = []
  for (const id of [...order.keys(), ...open]) {
    const entry = closed.get(id)
    if (
      !entry.retired &&
      !open.length &&
      !window.has(id) &&
      !blocked.has(id) &&
      !pinned.has(id) &&
      id !== lastFull
    )
      retire.push(id)
    for (const sha of entry.hashes) {
      const path = object(sha, h)
      if (entry.retired && !exists(path)) continue
      if (!sizes.has(sha)) sizes.set(sha, content(sha, h).length)
      if (!entry.retired) logical += sizes.get(sha)
      if (!refs.has(sha)) refs.set(sha, new Set())
      refs.get(sha).add(id)
    }
  }
  const eligible = new Set(retire)
  for (const [sha, ids] of refs) {
    if (!open.length && [...ids].every((id) => eligible.has(id) || closed.get(id).retired))
      files.push({
        path: object(sha, h),
        sha,
        batch: [...ids].sort(),
        reason: 'no retained references',
        size: sizes.get(sha),
      })
  }
  for (const t of temporary)
    if (!open.length && !protectedFiles.has(key(t.path)) && !blocked.has(t.batch)) files.push(t)
  for (const name of names(join(a, 'migration'))) {
    const dir = join(a, 'migration', name)
    if (uuid(name) && exists(join(dir, 'plan.json')) && data(dir, 'plan.json').project === owner)
      owned.push(dir)
  }
  for (const folder of owned)
    walk(folder, (_f, p, n) => {
      bytes += n
      if (/^scratch(-\d+)?\//.test(p)) temp += n
    })
  files.sort((x, y) => Buffer.compare(Buffer.from(x.path), Buffer.from(y.path)))
  const uniqueBytes = [...refs].reduce(
    (n, [s, ids]) => n + ([...ids].some((id) => !closed.get(id).retired) ? sizes.get(s) : 0),
    0,
  )
  const mode =
    !/禁止[^。\n]{0,35}批量删除|禁止递归删除|仅可手动清理/.test(
      fs.readFileSync(checked(project, 'AGENTS.md'), 'utf8'),
    ) &&
    ['auto', 'confirm'].includes(policy.cleanup) &&
    ['auto', 'confirm'].includes(process.env.PL_CLEANUP)
      ? policy.cleanup === 'auto' && process.env.PL_CLEANUP === 'auto'
        ? 'auto'
        : 'confirm'
      : 'manual'
  const plan = hash(
    JSON.stringify([owner, a, keep, mode, [...order], retire, files.map((f) => [f.path, f.sha])]),
  )
  return {
    project,
    archive: a,
    bytes,
    temp,
    logical,
    saved: logical - uniqueBytes,
    ordinary: ordinary.length,
    keep,
    pinned: pinned.size,
    open,
    legacy,
    failed: [...blocked],
    lastFull,
    retire,
    mode,
    plan,
    count: files.length,
    reclaimable: files.reduce((n, f) => n + f.size, 0),
    ...(detail
      ? { files, retained: [...order.keys()].filter((id) => !eligible.has(id) && !closed.get(id).retired) }
      : {}),
  }
}
export function cleanup(args, remove = fs.unlinkSync) {
  const plan = inspect(root, archive, config.archive || {}, true)
  if (!args.length) return plan
  if (
    args[1] !== plan.plan ||
    (args[0] === 'prepare' ? plan.mode !== 'manual' : args[0] !== 'apply' || plan.mode === 'manual')
  )
    fail('manual only or stale plan')
  const seals = new Map(history())
  for (const id of plan.retire) save(join(archive, 'batches', id, 'retired.json'), { seal: seals.get(id) })
  const stage = args[0] === 'prepare' ? outside(join(base, 'manual', unique())) : null
  if (stage) {
    const moves = plan.files.map((f) => ({ source: f.path, target: join(stage, unique()), sha: f.sha }))
    save(join(stage, 'moves.json'), moves)
    plan.files.forEach((f, i) => {
      f.destination = moves[i].target
    })
  }
  for (const f of plan.files) {
    const p = path.relative(archive, f.path).split(path.sep).join('/')
    if (hash(read(archive, p)) !== f.sha) fail('candidate changed')
    if (f.busy && exists(f.busy)) fail('scratch busy')
    if (stage) {
      const target = outside(f.destination)
      if (exists(target)) fail('staging conflict')
      delete f.destination
      fs.renameSync(f.path, target)
      f.path = target
    } else remove(f.path)
  }
  if (stage) {
    save(join(stage, 'plan.json'), plan)
    return { ...plan, manual: true, directory: stage }
  }
  return { retired: plan.retire, processed: plan.count }
}
