import path from 'node:path'
import fs from 'node:fs'
import { root, config, hash, checked, fail, gather, scan } from './files.mjs'

export function contract(mode, mod) {
  if (!['unit', 'check', 'verify'].includes(mode)) fail('invalid mode')
  const inputs = new Set([
    'scripts/manifest.json',
    'scripts/lifecycle.mjs',
    'scripts/plan.mjs',
    'scripts/files.mjs',
    'scripts/navigation.mjs',
    'scripts/batch.mjs',
  ])
  const tests = new Set(),
    ids = new Set()
  for (const t of [...config.tests, ...config.special]) {
    if (!/^[\w.-]+$/.test(t.id) || !Number.isSafeInteger(t.count) || t.count < 1)
      fail('invalid test declaration')
    const name = checked(root, t.file).toLowerCase()
    if (tests.has(name) || ids.has(t.id)) fail('duplicate test file or id')
    tests.add(name)
    ids.add(t.id)
  }
  if (!config.tests.length || (mode === 'verify' && !config.special.length)) fail('missing suite')
  if (mode === 'unit' && !config.tests.some((t) => t.id === mod)) fail('unknown module')
  const jobs = []
  if (mode !== 'unit') {
    const files = Object.keys(gather()).sort()
    for (const p of files) {
      if (
        (/(?:^|\/)(?:test(?:[-_.][^/]*)?|[^/]*[._-](?:spec|test))\.[cm]?[jt]sx?$/i.test(p) ||
          /(^|\/)(__tests__|tests?|spec)\/.*\.[cm]?[jt]sx?$/i.test(p)) &&
        ![...config.tests, ...config.special].some((t) => t.file === p) &&
        !(config.testHelpers || []).includes(p)
      )
        fail('undispatched test: ' + p)
      if (/\.[cm]?js$/.test(p)) jobs.push(['syntax:' + p, ['--check', p]])
    }
    if (config.stack === 'ts') {
      const tsc = process.env.PL_TSC || path.join(root, 'node_modules/typescript/lib/tsc.js')
      inputs.add('tsconfig.json')
      jobs.push(['typecheck', [tsc, '--noEmit', '-p', 'tsconfig.json']])
    }
  }
  for (const [kind, list] of [
    ['test', config.tests],
    ['special', mode === 'verify' ? config.special : []],
  ]) {
    for (const t of list) {
      if (mode === 'unit' && mod !== t.id) continue
      inputs.add(t.file)
      for (const p of t.inputs || []) inputs.add(p)
      for (const row of config.map.filter((r) => r.test === t.file)) {
        inputs.add(row.file)
        for (const p of row.related || []) inputs.add(p)
      }
      jobs.push([kind + ':' + t.id, ['--test-reporter=tap', checked(root, t.file)], t.count])
    }
  }
  for (const p of ['package.json', 'package-lock.json', 'tsconfig.json', 'yarn.lock', 'pnpm-lock.yaml'])
    if (fs.existsSync(path.join(root, p))) inputs.add(p)
  const stamps = [...inputs].map((p) => {
    const data = fs.readFileSync(checked(root, p))
    scan(data, p)
    return hash(data)
  })
  const compiler = jobs.find((j) => j[0] === 'typecheck')
  if (compiler) stamps.push(hash(fs.readFileSync(compiler[1][0])))
  const signature = hash(
    JSON.stringify([
      jobs,
      stamps,
      process.version,
      process.platform,
      process.arch,
      process.env.NODE_OPTIONS || '',
    ]),
  )
  return { jobs, signature }
}
export function tap(text, expected) {
  const n = (k) => {
    const all = [...text.matchAll(new RegExp('^# ' + k + ' ([0-9]+)[ \\t]*\\r?$', 'gm'))]
    return all.length === 1 ? Number(all[0][1]) : NaN
  }
  return (
    n('tests') === expected &&
    n('pass') === expected &&
    n('skipped') === 0 &&
    n('todo') === 0 &&
    n('fail') === 0 &&
    n('cancelled') === 0
  )
}
