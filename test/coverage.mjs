import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = fs.mkdtempSync(path.join(process.env.PL_ACCEPTANCE || process.env.PL_TEMP || os.tmpdir(), 'coverage-'))
const generator = fileURLToPath(new URL('../project-lifecycle/scripts/manage.mjs', import.meta.url))
const at = (...args) => path.join(dir, ...args)
const write = (p, v) => fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 2))
let checks = 0
console.log('evidence', dir)
function run(cwd, args, expected = 0) {
  const [exe, ...rest] = args
  const r = spawnSync(exe, rest, {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, PROJECT_ARCHIVE_ROOT: '', PYTHONUTF8: '1' },
  })
  fs.appendFileSync(
    at('process.jsonl'),
    JSON.stringify({ args, expected, exit: r.status, out: r.stdout, err: r.stderr }) + '\n',
  )
  checks++
  assert.equal(r.status, expected, JSON.stringify([args, r.stdout, r.stderr, r.error]))
  return JSON.parse(r.stdout || r.stderr)
}
const gen = (args, expected) => run(dir, [process.execPath, generator, ...args], expected)
for (const stack of ['node', 'python']) {
  const py = stack === 'python',
    d = at(stack)
  gen(['init', d, stack, '--apply'])
  const cli = py
    ? [process.env.PL_PYTHON || 'python', '-B', 'scripts/lifecycle.py']
    : [process.execPath, 'scripts/lifecycle.mjs']
  const cmd = (args, exit) => run(d, [...cli, ...args], exit)
  const contract = path.join(d, 'docs/CONTRACTS.md')
  const text = fs.readFileSync(contract, 'utf8')
  write(contract, text + '\n[Map](MAP.md) [History](./HISTORY.md)\n')
  cmd(['audit'])
  write(contract, text + '\n[Broken](README.md)\n')
  cmd(['audit'], 2)
  write(contract, text + '\n[Outside](../../README.md)\n')
  assert.match(cmd(['audit'], 2).reason, /invalid relative path/)
  write(contract, text)
  const rules = path.join(d, 'AGENTS.md')
  const originalRules = fs.readFileSync(rules, 'utf8')
  write(rules, originalRules + '\n[Outside](../README.md)\n')
  assert.match(cmd(['audit'], 2).reason, /invalid relative path/)
  write(rules, originalRules)
  const manifest = path.join(d, 'scripts/manifest.json'),
    cfg = JSON.parse(fs.readFileSync(manifest))
  const src = cfg.map[0].file,
    f = path.join(d, src),
    original = fs.readFileSync(f, 'utf8')
  const id = cmd(['before', 'L1', 'work', src]).BATCH_ID
  write(f, original.replace('Hello, ', 'Hi, '))
  const guard = cmd(['unit', 'guard', id])
  cmd(['unit', 'demo', id], 1)
  const report = at(stack + '.json')
  const finish = (ev, exit) => {
    write(report, { id, digest: ev.digest, passed: true, summary: 'synthetic fixture' })
    return cmd(['after', id, ev.run, report], exit)
  }
  assert.match(finish(guard, 2).reason, /demo/)
  assert.equal(cmd(['status', id]).closed, false)
  write(f, original + '\n')
  assert.equal(finish(cmd(['unit', 'demo', id])).status, 'pass')
  const missing = at(stack + '-omitted')
  write(path.join(d, 'rates.json'), { price: 12 })
  assert.match(cmd(['export-clean', missing], 2).reason, /rates.json/)
  assert.ok(!fs.existsSync(missing))
  assert.match(cmd(['export-clean', missing, 'release'], 2).reason, /rates.json/)
  const business = py ? 'test/test_price.py' : 'test/price.test.mjs'
  const price = py ? 'src/price.py' : 'src/price.mjs'
  write(
    path.join(d, price),
    py
      ? 'import json\nfrom pathlib import Path\ndef price():\n    return json.loads(Path("rates.json").read_text())["price"]\n'
      : 'import fs from "node:fs"\nexport function price(){return JSON.parse(fs.readFileSync("rates.json")).price}\n',
  )
  write(
    path.join(d, business),
    py
      ? 'import unittest\nfrom src.price import price\nclass Price(unittest.TestCase):\n    def test_price(self):\n        self.assertEqual(price(),12)\n'
      : 'import test from "node:test"\nimport assert from "node:assert/strict"\nimport {price} from "../src/price.mjs"\ntest("price",()=>assert.equal(price(),12))\n',
  )
  const good = at(stack + '-verified')
  cfg.source.push('rates.json')
  cfg.tests.push({ id: 'price', file: business, count: 1 })
  cfg.map.push({ topic: 'price', symbol: 'price', file: price, test: business, related: ['rates.json'] })
  write(manifest, cfg)
  cmd(['sync-map'])
  assert.equal(cmd(['verify']).coverage, 'framework')
  cmd(['verify-export', good], 2)
  assert.ok(!fs.existsSync(good))
  cfg.business = ['demo']
  write(manifest, cfg)
  cmd(['verify-export', good], 2)
  cfg.business = ['price']
  write(manifest, cfg)
  cmd(['export-clean', missing, 'release'], 2)
  cfg.release.push('rates.json')
  cfg.runtimeRequired = ['rates.json']
  write(manifest, cfg)
  // A green price test can miss both a pre-existing and a new command failure.
  const entry = py ? 'src/order.py' : 'src/order.mjs'
  const order = (cwd, action) => run(cwd, [...cli.slice(0, -1), entry, action])
  write(
    path.join(d, entry),
    py
      ? 'import sys, json\nfrom price import price\nfrom pathlib import Path\n' +
        'n = json.loads(Path("rates.json").read_text())["units"].get(sys.argv[1])\nprint(json.dumps(price()*n if n else None))\n'
      : 'import fs from "node:fs"\nimport {price} from "./price.mjs"\n' +
        'const n=JSON.parse(fs.readFileSync("rates.json")).units[process.argv[2]]\nconsole.log(JSON.stringify(n ? price()*n : null))\n',
  )
  const configure = (units) => write(path.join(d, 'rates.json'), { price: 12, units })
  const stable = at(stack + '-stable')
  const start = at(stack + '-start')
  configure({ quote: 1, pair: 2, dozen: 12, classic: 1 })
  cmd(['export-clean', stable, 'release'])
  configure({ quote: 1, dozen: 12, classic: 1, triple: 3 })
  cmd(['export-clean', start, 'release'])
  configure({ quote: 1, dozen: 0, triple: 3 })
  const verified = cmd(['verify-export', good])
  assert.equal(verified.verified, true)
  assert.equal(verified.passed, 4)
  assert.notEqual(verified.sourceRun, verified.cleanRun)
  assert.deepEqual(verified.business, ['price'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(good, 'rates.json'))).price, 12)
  const release = at(stack + '-release')
  cmd(['export-clean', release, 'release'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(release, 'rates.json'))).price, 12)
  for (const [action, expected] of Object.entries({
    pair: [24, null, null, null],
    dozen: [144, 144, null, null],
    classic: [12, 12, null, null],
    triple: [null, 36, 36, 36],
    quote: [12, 12, 12, 12],
  })) {
    assert.deepEqual([stable, start, good, release].map((cwd) => order(cwd, action)), expected, action)
  }
  // Downstream packaging drops a feature present only since the starting workspace.
  const packed = at(stack + '-packed')
  cmd(['export-clean', packed, 'release'])
  write(path.join(packed, 'rates.json'), { price: 12, units: { quote: 1, dozen: 0 } })
  assert.equal(order(packed, 'quote'), 12)
  assert.equal(order(packed, 'triple'), null)
  cfg.tests[2].inputs = [src.replace('demo', 'Demo')]
  write(manifest, cfg)
  cmd(['audit'], 2)
  assert.ok(cmd(['impact', src]).caseVariants.includes(src.replace('demo', 'Demo')))
  cfg.tests[2].inputs = [src]
  write(manifest, cfg)
  const both = cmd(['before', 'L1', 'work', src, 'scripts/manifest.json']).BATCH_ID
  fs.appendFileSync(f, '\n')
  cfg.tests[2].inputs = []
  write(manifest, cfg)
  const combined = cmd(['status', both])
  assert.deepEqual(combined.impact.modules, ['demo', 'price'])
  const demo = cmd(['unit', 'demo', both])
  write(report, { ...combined.reviewDraft, passed: true, summary: 'synthetic' })
  cmd(['after', both, demo.run, report], 2)
  cfg.tests[1].count = 2
  write(manifest, cfg)
  const mismatch = cmd(['unit', 'guard'], 1).countChanges[0]
  assert.equal(mismatch.expected, 2)
  assert.equal(mismatch.observed, 1)
  assert.match(mismatch.name, /guard/)
  cfg.tests[1].count = 1
  cfg.map[0].related = [price]
  write(manifest, cfg)
  cmd(['sync-map'])
  assert.deepEqual(cmd(['impact', 'rates.json']).modules, ['demo', 'price'])
  assert.ok(cmd(['impact', src]).inputs.includes('rates.json'))
  const bid = cmd(['before', 'L1', 'work', 'rates.json']).BATCH_ID
  write(path.join(d, 'rates.json'), { price: 12, updated: true })
  const status = cmd(['status', bid])
  assert.equal(status.reviewDraft.passed, false)
  assert.deepEqual(status.impact.modules, ['demo', 'price'])
  const a = cmd(['unit', 'price', bid]),
    b = cmd(['unit', 'demo', bid])
  write(report, { ...status.reviewDraft, passed: true, summary: 'synthetic' })
  cmd(['after', bid, a.run, report], 2)
  assert.equal(cmd(['after', bid, a.run + ',' + b.run, report]).status, 'pass')
  const stale = cmd(['before', 'L1', 'work', 'rates.json']).BATCH_ID
  write(path.join(d, 'rates.json'), { price: 12, updated: false })
  const old = cmd(['unit', 'demo', stale])
  write(report, { id: stale, digest: old.digest, passed: true, summary: 'synthetic' })
  fs.appendFileSync(path.join(d, price), '\n')
  cmd(['after', stale, old.run, report], 2)
  write(path.join(d, 'src/private-orders.md'), '| synthetic |')
  cmd(['export-clean', missing], 2)
  cmd(['export-clean', missing, 'release'], 2)
  cfg.exclude.push('private-orders.md')
  fs.appendFileSync(path.join(d, '.gitignore'), '\nprivate-orders.md\n')
  write(manifest, cfg)
  const data = path.join(d, 'src/private-orders.csv')
  write(data, 'sample,not for distribution')
  cmd(['export-clean', missing], 2)
  cmd(['export-clean', missing, 'release'], 2)
  assert.ok(!fs.existsSync(missing))
  cfg.exclude.push('private-orders.csv')
  fs.appendFileSync(path.join(d, '.gitignore'), '\nprivate-orders.csv\n')
  write(manifest, cfg)
  const pf = path.join(d, price)
  const saved = fs.readFileSync(pf, 'utf8')
  process.env.QA_RATES = 'rates.json'
  write(
    pf,
    py
      ? saved
          .replace('import json', 'import json, os')
          .replace('Path("rates.json")', 'Path(os.environ["QA_RATES"])')
      : saved.replace('readFileSync("rates.json")', 'readFileSync(process.env.QA_RATES)'),
  )
  const envCopy = at(stack + '-env')
  assert.match(cmd(['verify-export', envCopy], 2).reason, /clean copy verification failed/)
  assert.equal(fs.existsSync(path.join(envCopy, 'src/private-orders.csv')), false)
  write(pf, saved)
  write(path.join(d, 'rates.json'), { price: 13 })
  const blocked = at(stack + '-wrong')
  assert.equal(cmd(['verify-export', blocked], 1).status, 'fail')
  assert.ok(!fs.existsSync(blocked))
}
const app = at('nested')
fs.mkdirSync(path.join(app, 'src/invoice'), { recursive: true })
write(path.join(app, 'src/invoice/main.py'), 'raise RuntimeError()')
write(path.join(app, 'rates.json'), { price: 12 })
write(path.join(app, '.env.local'), '')
const preview = gen(['adopt', app, 'auto'])
assert.equal(preview.stack, 'python')
assert.deepEqual(preview.discovery.resourceCandidates, ['rates.json'])
write(path.join(app, 'package.json'), {})
const mixed = gen(['adopt', app, 'auto', '--apply'], 2)
assert.equal(mixed.applied, false)
assert.deepEqual(mixed.discovery.stacks, ['node', 'python'])
assert.ok(!fs.existsSync(path.join(app, 'scripts')))
assert.equal(gen(['adopt', app, 'python']).stack, 'python')
const multi = at('multiple')
for (const p of ['backend', 'web']) fs.mkdirSync(path.join(multi, p), { recursive: true })
write(path.join(multi, 'backend/package.json'), {})
write(path.join(multi, 'web/index.html'), '<p>Hi</p>')
assert.equal(gen(['adopt', multi, 'auto', '--apply'], 2).applied, false)
const deep = at('deep')
for (const sub of ['apps/api', 'apps/ui']) fs.mkdirSync(path.join(deep, sub), { recursive: true })
write(path.join(deep, 'apps/api/package.json'), {})
write(path.join(deep, 'apps/ui/app.ts'), 'export const main=1')
assert.equal(gen(['adopt', deep, 'auto', '--apply'], 2).applied, false)
console.log(checks, 'coverage checks completed')
