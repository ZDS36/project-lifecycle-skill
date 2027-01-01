import { inspect, transaction, cleanup, inventory } from './archive.mjs'
import { businessTests, query } from './impact.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  root,
  archive,
  config,
  checked,
  fail,
  gather,
  fingerprint,
  unique,
  save,
  write,
  redact,
  exportTree,
  hash,
  json,
} from './files.mjs'
import { contract, tap } from './plan.mjs'
import { batch } from './batch.mjs'
import { sync, refs, guard, git } from './navigation.mjs'

function runTests(mode, mod, id) {
  const run = unique(),
    dir = path.join(archive, 'runs', run),
    steps = [],
    env = { ...process.env }
  if (mode === 'unit' && (!mod || config.tests.filter((t) => t.id === mod).length !== 1))
    fail('module required')

  const target = () => (id && mode === 'unit' ? batch('status', [id]).digest : fingerprint(gather()))
  const digest = target()
  if (id && mode !== 'unit' && batch('status', [id]).digest !== digest) fail('wrong batch scope')
  if (mode !== 'unit') guard()
  const business = mode === 'verify' ? businessTests() : []
  const countChanges = []
  const { jobs, signature } = contract(mode, mod)
  const start = () =>
    save(path.join(dir, 'plan.json'), {
      project: hash(root),
      batch: id || null,
      jobs: jobs.map((j) => j[0]),
      mode,
      digest,
      mod,
      signature,
    })
  if (id)
    transaction(() => {
      if (batch('status', [id]).closed) fail('batch closed')
      start()
    })
  else start()
  for (const [name, args, expected] of jobs) {
    const start = Date.now(),
      tmp = path.join(dir, 'scratch-' + steps.length)
    fs.mkdirSync(tmp)
    const r = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: 'utf8',
      timeout: config.timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...env,
        PL_TEMP: tmp,
        TMP: tmp,
        TEMP: tmp,
        TMPDIR: tmp,
        PL_HOST: '127.0.0.1',
        PL_PORT: '0',
        PL_OFFLINE: '1',
      },
    })
    const text = (r.stdout || '') + '\n' + (r.stderr || '') + '\n' + (r.error?.message || '')
    const good = !r.error && r.status === 0 && (!expected || tap(r.stdout || '', expected))
    if (expected) {
      const counts = [...(r.stdout || '').matchAll(/^# tests (\d+)[ \t]*\r?$/gm)]
      const observed = counts.length === 1 ? Number(counts[0][1]) : null
      if (observed !== expected) countChanges.push({ name, expected, observed })
    }
    const log = steps.length + '.log'
    const safe = redact(text)
    write(path.join(dir, log), safe)
    steps.push({
      name,
      ms: Date.now() - start,
      exit: r.status,
      log,
      logDigest: hash(safe),
      expected,
      pass: good,
      passed: expected && good ? expected : 0,
    })
    if (!good) console.error(name, log, redact(text).slice(0, 1600))
  }
  const success =
    steps.length === jobs.length &&
    steps.every((s) => s.pass) &&
    target() === digest &&
    contract(mode, mod).signature === signature
  const result = {
    status: success ? 'pass' : 'fail',
    mode,
    countChanges,
    ...(mode === 'verify' ? { coverage: business.length ? 'registered' : 'framework', business } : {}),
    signature,
    mod,
    batch: id || null,
    run,
    digest,
    steps,
    node: process.version,
    platform: process.platform,
  }
  if (success) {
    result.scratch = {}
    for (const i of steps.keys()) {
      const part = 'scratch-' + i
      for (const [name, sha] of Object.entries(inventory(path.join(dir, part))))
        result.scratch[part + '/' + name] = sha
    }
  }
  save(path.join(dir, 'result.json'), result)
  if (success)
    save(path.join(dir, 'receipt.json'), {
      project: hash(root),
      run,
      hash: hash(fs.readFileSync(checked(dir, 'result.json'))),
      plan: hash(fs.readFileSync(checked(dir, 'plan.json'))),
    })
  delete result.scratch
  return {
    ...result,
    steps: steps.map((s) => [s.name, s.ms, s.pass]),
    passed: steps.reduce((a, s) => a + (s.passed || 0), 0),
  }
}
// Only an explicit request executes code in an exported project. Never run a supplied directory.
function verifyExport(dest) {
  if (!businessTests().length) fail('register business tests before verifying an export')
  const source = runTests('verify')
  if (source.status !== 'pass') return source
  const copy = exportTree(dest)
  if (source.digest !== copy.digest) fail('source changed before export')
  const r = spawnSync(process.execPath, ['scripts/lifecycle.mjs', 'verify'], {
    cwd: path.resolve(dest),
    encoding: 'utf8',
    timeout: Math.max(60000, (source.steps.length + 2) * config.timeoutMs),
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) =>
          [
            'SYSTEMROOT',
            'WINDIR',
            'COMSPEC',
            'PATH',
            'PATHEXT',
            'PL_TSC',
            'LANG',
            'LC_ALL',
            'TEMP',
            'TMP',
            'TMPDIR',
          ].includes(key.toUpperCase()),
        ),
      ),
      PROJECT_ARCHIVE_ROOT: archive,
    },
  })
  if (r.error || r.status !== 0)
    fail('clean copy verification failed: ' + redact(r.stderr || r.error?.message || '').slice(0, 400))
  const clean = JSON.parse(r.stdout)
  if (
    clean.status !== 'pass' ||
    clean.digest !== copy.digest ||
    clean.passed !== source.passed ||
    JSON.stringify(clean.business) !== JSON.stringify(source.business) ||
    fingerprint(gather()) !== copy.digest ||
    fingerprint(gather(path.resolve(dest), 'source', true)) !== copy.digest
  )
    fail('verification mismatch')
  return {
    ...copy,
    status: 'pass',
    verified: true,
    sourceRun: source.run,
    cleanRun: clean.run,
    business: clean.business,
    passed: clean.passed,
  }
}
const usage = {
  impact: [1, 1],
  'verify-export': [1, 1],
  unit: [1, 2],
  check: [0, 1],
  verify: [0, 1],
  audit: [0, 0],
  'sync-map': [0, 1],
  refs: [1, 1],
  'check-git': [0, 0],
  'export-clean': [1, 2],
  before: [2, Infinity],
  extend: [2, Infinity],
  escalate: [2, 2],
  status: [1, 1],
  cancel: [1, 1],
  after: [3, 3],
  screen: [0, 0],
  space: [0, 0],
  cleanup: [0, 2],
  pin: [1, 1],
  scratch: [1, 1],
  done: [2, 2],
  restore: [2, 3],
}
function main([action, ...args]) {
  if (['--help', '-h'].includes(action) && !args.length)
    return { commands: Object.keys(usage), guide: 'README.md#离线验收' }
  if (!Object.hasOwn(usage, action)) fail('unknown command; use --help')
  const [min, max] = usage[action]
  if (
    args.length < min ||
    args.length > max ||
    args.some(
      (a, i) =>
        !a.trim() ||
        (a.trim().startsWith('-') &&
          action !== 'sync-map' &&
          !(action === 'status' && a === '--open') &&
          !(action === 'restore' && i === 2 && ['--before', '--after', '--original'].includes(a)) &&
          !(action === 'after' && i === 1 && a === '-')),
    ) ||
    (action === 'restore' && args.length === 3 && !['--before', '--after', '--original'].includes(args[2])) ||
    (action === 'cleanup' && args.length && (!['apply', 'prepare'].includes(args[0]) || args.length !== 2)) ||
    (action === 'sync-map' && args.length && args[0] !== '--check') ||
    (action === 'before' && ['L2', 'L3'].includes(args[0]) && args.length !== 2)
  )
    fail('invalid arguments for ' + action + '; see README.md')
  if (['check', 'verify', 'unit'].includes(action))
    return runTests(action, args[0], args[action === 'unit' ? 1 : 0])
  if (action === 'sync-map') return sync(args[0] === '--check')
  if (action === 'refs') return refs(args[0])
  if (action === 'impact') return query(args[0])
  if (action === 'verify-export') return verifyExport(args[0])
  if (action === 'audit') return guard()
  if (action === 'check-git') return git()
  if (action === 'export-clean') return exportTree(...args)
  if (action === 'space') return inspect()
  if (action === 'cleanup') return args.length ? transaction(() => cleanup(args)) : cleanup([])
  if (['status', 'screen'].includes(action)) return batch(action, args)
  const result = transaction(() => batch(action, args))
  if (
    action === 'after' &&
    result.status === 'pass' &&
    (result.rotation ||
      (['auto', 'confirm'].includes(config.archive?.cleanup) &&
        ['auto', 'confirm'].includes(process.env.PL_CLEANUP)))
  ) {
    delete result.rotation
    try {
      const p = inspect()
      if (p.count || p.retire.length) {
        if (p.mode === 'auto') transaction(() => cleanup(['apply', p.plan]))
        else result.cleanup = { mode: p.mode, plan: p.plan, count: p.count, reclaimable: p.reclaimable }
      }
    } catch {
      result.cleanup = 'deferred'
    }
  }
  return result
}
try {
  const result = main(process.argv.slice(2))
  console.log(JSON.stringify(result))
  if (result.status && !['pass', 'cancelled'].includes(result.status)) process.exitCode = 1
} catch (e) {
  console.error(JSON.stringify({ status: 'blocked', reason: redact(e.message) }))
  process.exitCode = 2
}
