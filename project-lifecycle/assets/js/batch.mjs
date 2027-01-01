import {
  capture,
  content,
  validateObjects,
  seal,
  restore,
  openIds,
  scratch,
  checkClosed,
  latest,
  history,
} from './archive.mjs'
import { requireCoverage, impact } from './impact.mjs'
import { contract } from './plan.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {
  root,
  config,
  archive,
  checked,
  hash,
  fail,
  included,
  scan,
  outside,
  save,
  gather,
  unique,
  verifySnapshot,
  json,
  fingerprint,
} from './files.mjs'

const levels = ['L0', 'L1', 'L2', 'L3']
const minReviews = [0, 0, 2, 3]
const idOK = (id) => typeof id === 'string' && /^[\da-f-]{36}$/.test(id)
function dir(id) {
  if (!idOK(id)) fail('invalid BATCH_ID')
  return outside(path.join(archive, 'batches', id))
}
function state(id) {
  const d = dir(id)
  const b = json(checked(d, 'batch.json'))
  if (b.format !== undefined && b.format !== 2) fail('unknown archive version')
  if (b.id !== id || b.project !== hash(root) || !levels.includes(b.level)) fail('wrong batch')
  if (fs.existsSync(path.join(d, 'final.json'))) {
    const f = json(checked(d, 'final.json'))
    if (f.id !== id || (f.status !== 'cancelled' &&
        (f.status !== 'pass' || hash(fs.readFileSync(checked(d, f.report))) !== f.evidence)))
      fail('final record mismatch')
  } else if (b.format === 2 && history().some(([sealed]) => sealed === id)) fail('missing final record')
  return { d, b }
}
function openBatch(id) {
  const s = state(id)
  if (fs.existsSync(path.join(s.d, 'final.json'))) fail('batch closed')
  return s
}
function modern(d) {
  return json(checked(d, 'batch.json')).format === 2
}
function originals(d) {
  const v2 = modern(d)
  const o = Object.create(null),
    store = path.join(d, 'original')
  if (!fs.existsSync(store)) return o
  outside(store)
  for (const name of fs.readdirSync(store)) {
    const v = json(checked(store, name + '/meta.json'))
    if (hash(v.file) !== name) fail('wrong original')
    if (v.sha === null && fs.existsSync(path.join(store, name, 'tree'))) fail('missing original digest')
    if (v2 && v.sha !== null) content(v.sha)
    else if (v.sha !== null) verifySnapshot(path.join(store, name, 'tree'), { [v.file]: v.sha })
    o[v.file] = v.sha
  }
  return o
}
function extend(d, paths) {
  const old = originals(d)
  for (const p of paths) if (!included(p) || p === '__proto__') fail('outside backup scope')
  for (const p of new Set(paths)) {
    if (!included(p) || p === '__proto__') fail('outside backup scope')
    if (Object.hasOwn(old, p)) continue
    const store = path.join(d, 'original', hash(p))
    let sha = null
    try {
      sha = hash(fs.readFileSync(checked(root, p)))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    if (sha !== null) capture({ [p]: sha })
    save(path.join(store, 'meta.json'), { file: p, sha })
  }
}
function full(d, level, point) {
  const files = gather()
  capture(files)
  if (fingerprint(files) !== fingerprint(gather())) fail('unstable source')
  save(path.join(d, 'full.json'), { files, digest: fingerprint(files), level, point, time: Date.now() })
}
function validate(d, b) {
  const small = originals(d)
  if (fs.existsSync(path.join(d, 'full.json'))) {
    const f = json(checked(d, 'full.json'))
    if (b.format === 2) validateObjects(f)
    else verifySnapshot(path.join(d, 'before'), f.files)
    if (!['L2', 'L3'].includes(f.level) || f.level < b.level) fail('invalid snapshot level')
    return { files: f.files, level: f.level, point: f.point, small }
  }
  if (b.level >= 'L2' || !Object.keys(small).length) fail('backup incomplete')
  return { files: small, level: b.level, point: 'per-file', small }
}
function inventory(base) {
  if (base.level >= 'L2') return gather()
  const files = Object.create(null)
  for (const p of Object.keys(base.files)) {
    let data
    try {
      data = fs.readFileSync(checked(root, p))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      files[p] = null
      continue
    }
    scan(data, p)
    files[p] = hash(data)
  }
  return files
}
function evidence(run) {
  if (!idOK(run)) fail('invalid run')
  const dir = outside(path.join(archive, 'runs', run))
  const ev = json(checked(dir, 'result.json')),
    plan = json(checked(dir, 'plan.json'))
  if (
    ev.run !== run ||
    ev.digest !== plan.digest ||
    ev.mode !== plan.mode ||
    ev.node !== process.version ||
    ev.platform !== process.platform ||
    !plan.jobs.length ||
    plan.jobs.length !== ev.steps.length
  )
    fail('invalid evidence')
  const { jobs, signature } = contract(ev.mode, ev.mod)
  if (
    signature !== ev.signature ||
    signature !== plan.signature ||
    JSON.stringify(jobs.map((j) => j[0])) !== JSON.stringify(plan.jobs)
  )
    fail('stale verification plan')
  ev.steps.forEach((s, i) => {
    if (
      s.expected !== jobs[i][2] ||
      s.name !== plan.jobs[i] ||
      s.exit !== 0 ||
      s.pass !== true ||
      (s.expected && s.passed !== s.expected) ||
      hash(fs.readFileSync(checked(dir, s.log))) !== s.logDigest
    )
      fail('invalid step')
  })
  return ev
}
function priorManifest(d, small) {
  const manifest = 'scripts/manifest.json'
  if (small[manifest] && modern(d)) return JSON.parse(content(small[manifest]))
  return small[manifest] ? json(checked(d, 'original/' + hash(manifest) + '/tree/' + manifest)) : null
}
function affected(d, base, files) {
  const changed = Object.keys(files).filter((p) => files[p] !== base.files[p])
  const result = impact(changed),
    prior = priorManifest(d, base.small)
  if (prior) result.modules = [...new Set([...result.modules, ...impact(changed, prior).modules])].sort()
  return result
}
function finalize(id, run, report) {
  const { d, b } = openBatch(id),
    base = validate(d, b),
    files = inventory(base)
  const level = fs.existsSync(path.join(d, 'L3.json')) ? 'L3' : base.level
  const changed = [
    ...new Set([...Object.keys(files), ...Object.keys(base.files), ...Object.keys(base.small)]),
  ].filter((p) => files[p] !== base.files[p] || (Object.hasOwn(base.small, p) && base.small[p] !== files[p]))
  const digest = fingerprint(files),
    n = minReviews[levels.indexOf(level)]
  const result = { id, level, point: base.point, changed, digest, kind: b.kind, time: Date.now() }
  const r = json(report)
  const signals = [
    'regression',
    'architecture',
    'slow-tests',
    'drift',
    'budget',
    'open-issues',
    'performance',
  ]
  result.signals = signals.filter((s) => r.signals?.includes(s))
  result.risk = r.risk === true || result.signals.some((s) => s === 'regression' || s === 'architecture')
  result.unknown = r.unknown === true
  const proof = path.join(d, 'evidence-' + unique() + '.json')
  const reviewBytes = Buffer.from(JSON.stringify(r))
  scan(reviewBytes, 'review.json')
  if (r.escalate === true) fail('escalate first')
  if (!n) {
    if (
      (r.blockers ?? 0) !== 0 ||
      r.digest !== digest ||
      r.id !== id ||
      r.passed !== true ||
      !r.summary?.trim()
    )
      fail('targeted evidence required: ' + digest)
    if (level === 'L1') {
      const verified = new Set()
      for (const key of run.split(',')) {
        const ev = evidence(key)
        if (ev.batch !== id || ev.status !== 'pass' || ev.digest !== digest || ev.mode !== 'unit')
          fail('targeted run required')
        verified.add(ev.mod)
      }
      requireCoverage(changed, verified, priorManifest(d, base.small))
      result.modules = [...verified]
    }
  } else {
    const ev = evidence(run)
    if (
      ev.batch !== id ||
      ev.status !== 'pass' ||
      ev.digest !== digest ||
      !['check', 'verify'].includes(ev.mode) ||
      (level === 'L3' && ev.mode !== 'verify')
    )
      fail('invalid final evidence')
    const reviews = r.reviews || []
    if (r.blockers !== 0 || r.id !== id || r.digest !== digest || r.specialistsPassed !== true)
      fail('missing clearance')
    const valid = new Set()
    for (const a of reviews) {
      if (
        typeof a.reviewer !== 'string' ||
        !a.reviewer?.trim() ||
        a.reviewer.trim().toLowerCase() === 'main' ||
        a.digest !== digest ||
        !a.scope?.trim() ||
        !a.evidence?.trim() ||
        a.status !== 'pass'
      )
        fail('review incomplete')
      valid.add(a.reviewer.trim().toLowerCase())
    }
    result.reviewers = valid.size
    const pending = valid.size < n
    const name = (pending ? 'pending-tree-' : 'after-') + unique() + '.json'
    save(path.join(d, name), { digest: capture(files), files })
    if (fingerprint(gather()) !== digest) fail('candidate changed')
    Object.assign(result, { tree: name, run, status: pending ? 'pending' : 'pass' })
    if (pending) {
      save(proof, r)
      result.report = path.basename(proof)
      result.evidence = hash(fs.readFileSync(proof))
      seal(d, b, r, result)
      delete result.records
      const pendingBytes = Buffer.from(JSON.stringify(result))
      save(path.join(d, 'pending-review-' + hash(pendingBytes) + '.json'), result)
      delete result.runs
      delete result.attachments
      return result
    }
  }
  if (r.release === true && level !== 'L3') fail('release requires L3')
  if (r.pin === true && level < 'L2') {
    const present = Object.fromEntries(Object.entries(files).filter(([, s]) => s !== null))
    if (Object.keys(present).length) capture(present)
    result.tree = 'after-' + unique() + '.json'
    save(path.join(d, result.tree), { files, digest, partial: true })
  }
  if (fingerprint(inventory(base)) !== digest) fail('candidate changed')
  save(proof, r)
  Object.assign(result, {
    status: 'pass',
    run,
    report: path.basename(proof),
    evidence: hash(fs.readFileSync(proof)),
  })
  seal(d, b, r, result)
  const seed = latest()?.cycle
  const cycle = seed ? screen([result], seed) : screen([...rows(), result], {})
  if (seed && cycle.last?.through === id) rows()
  // One reminder per retention window. The exact decision always comes from the verified plan.
  const keep = config.archive?.keep ?? 10
  const counted = changed.length && !result.pin
  const count = (seed?.count ?? 0) + (counted ? 1 : 0)
  if (counted && count > keep && (count - 1) % keep === 0) result.rotation = 'check'
  result.cycle = { ...cycle, count }
  save(path.join(d, 'final.json'), result)
  delete result.cycle
  delete result.records
  delete result.runs
  delete result.attachments
  if (cycle.last?.through === id) result.screen = cycle.last
  return result
}
function rows() {
  const folder = outside(path.join(archive, 'batches')),
    old = [],
    current = new Map(),
    order = history(),
    seals = new Map(order)
  if (fs.existsSync(folder))
    for (const name of fs.readdirSync(folder)) {
      if (!fs.existsSync(path.join(folder, name, 'final.json'))) continue
      if (json(checked(dir(name), 'batch.json')).project !== hash(root)) continue
      const { d, b } = state(name)
      if (b.format === 2) current.set(name, checkClosed(d, name, seals))
      else old.push(json(checked(d, 'final.json')))
    }
  if (order.length !== current.size) fail('incomplete history')
  return old.sort((a, b) => a.time - b.time).concat(order.map(([id]) => current.get(id)))
}
export function screen(rows, seed) {
  let interval = seed?.interval ?? 5,
    quiet = seed?.quiet ?? 0,
    pending = seed?.pending ?? [],
    seen = new Set(),
    events = seed?.last ? [seed.last] : []
  for (const r of rows) {
    if (seen.has(r.id) || r.status !== 'pass' || r.kind !== 'work' || !r.changed?.length) continue
    seen.add(r.id)
    pending.push({ id: r.id, changed: r.changed, risk: r.risk, signals: r.signals, unknown: r.unknown })
    if (r.risk) interval = 3
    if (pending.length < interval) continue
    const counts = new Map()
    for (const q of pending) for (const f of new Set(q.changed)) counts.set(f, (counts.get(f) || 0) + 1)
    const hot = [...counts].filter(([, v]) => v >= 3).map(([p]) => p)
    const risky = pending.some((x) => x.risk),
      unknown = pending.some((x) => x.unknown)
    const signals = [...new Set(pending.flatMap((x) => x.signals || []))].sort()
    quiet = hot.length || risky || unknown || signals.length ? 0 : quiet + 1
    interval = risky ? 3 : quiet >= 2 ? 10 : 5
    events.push({
      through: r.id,
      interval,
      signals,
      hot: hot.sort().slice(0, 3),
      state: unknown ? 'unknown' : risky || signals.length || hot.length ? 'inspect' : 'quiet',
    })
    pending = []
  }
  return {
    ...(seed ? { quiet, pending } : {}),
    interval,
    remaining: interval - pending.length,
    last: events.at(-1) || null,
  }
}
export function batch(action, [id, ...args]) {
  if (action === 'before') {
    const level = id,
      kind = args.shift()
    if (!levels.includes(level) || !['work', 'maintenance', 'format'].includes(kind))
      fail('before LEVEL work|maintenance|format [paths]')
    if (level < 'L2' && !args.length) fail('paths required')
    if (args.some((p) => !included(p) || p === '__proto__')) fail('outside backup scope')
    id = unique()
    const d = outside(path.join(archive, 'batches', '.building-' + id))
    save(path.join(d, 'batch.json'), { id, format: 2, level, kind, project: hash(root), time: Date.now() })
    if (level < 'L2') extend(d, args)
    else full(d, level, 'start')
    fs.renameSync(d, dir(id))
    return { BATCH_ID: id, level }
  }
  if (action === 'screen') return screen(rows())
  if (!['status', 'restore'].includes(action) && !modern(state(id).d))
    fail('complete legacy work with its original runner')
  if (action === 'after') return finalize(id, ...args)
  if (action === 'status' && id === '--open') return openIds()
  const { d, b } = state(id)
  const closed = fs.existsSync(path.join(d, 'final.json'))
  const final = b.format === 2 && closed ? checkClosed(d, id) : null
  const cancelled = { id, status: 'cancelled', closed: true }
  if (action === 'cancel') {
    if (closed) fail('batch closed')
    // Seal only existing backups and pending evidence. Never snapshot unfinished edits as accepted.
    const base = validate(d, b)
    const record = { ...cancelled, time: Date.now(), point: base.point, cycle: latest()?.cycle }
    seal(d, b, { pin: true }, record)
    save(path.join(d, 'final.json'), record)
    return cancelled
  }
  if (final?.status === 'cancelled' && action !== 'restore') {
    if (action === 'status') return cancelled
    fail('batch cancelled')
  }
  if (fs.existsSync(path.join(d, 'retired.json'))) {
    if (action === 'status') return { id, closed: true, retired: true, restorable: false }
    fail('retired')
  }
  if (action === 'restore') return restore(d, b, ...args)
  if (action === 'pin') {
    if (!closed || b.format !== 2) fail('expected a closed v2 batch')
    save(path.join(d, 'pin.json'), { id })
    return { id, pinned: true }
  }
  if (action === 'scratch' || action === 'done') {
    openBatch(id)
    if (b.format !== 2) fail('legacy batch')
    return scratch(d, args[0])
  }
  if (action === 'extend') {
    openBatch(id)
    extend(d, args)
  }
  if (action === 'escalate') {
    openBatch(id)
    if (!['L2', 'L3'].includes(args[0])) fail('expected L2 or L3')
    const start = validate(d, b)
    if (start.level < 'L2') full(d, args[0], 'upgrade')
    if (args[0] === 'L3' && !fs.existsSync(path.join(d, 'L3.json'))) save(path.join(d, 'L3.json'), { id })
  }
  if (!['status', 'extend', 'escalate'].includes(action)) fail('unknown command')
  const base = validate(d, b)
  const files = inventory(base),
    digest = fingerprint(files)
  const level = fs.existsSync(path.join(d, 'L3.json')) ? 'L3' : base.level
  const draft =
    level < 'L2' ? { passed: false, summary: '' } : { blockers: null, specialistsPassed: false, reviews: [] }
  return {
    id,
    level: fs.existsSync(path.join(d, 'L3.json')) ? 'L3' : base.level,
    point: base.point,
    files: Object.keys(base.small),
    digest,
    reviewDraft: { id, digest, ...draft },
    ...(level === 'L1' ? { impact: affected(d, base, files) } : {}),
    closed: fs.existsSync(path.join(d, 'final.json')),
  }
}
