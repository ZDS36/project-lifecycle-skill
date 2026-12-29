import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('..', import.meta.url))
const tmp = fs.mkdtempSync(path.join(process.env.PL_ACCEPTANCE || os.tmpdir(), 'lifecycle-'))
console.log('evidence', tmp)
const node = process.execPath,
  python = process.env.PL_PYTHON || 'python'
const gen = path.join(root, 'project-lifecycle/scripts/manage.mjs')
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const put = (file, body) => fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
const parse = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
let n = 0
function call(exe, args, expect = 0, cwd = tmp) {
  const result = spawnSync(exe, args, {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, PROJECT_ARCHIVE_ROOT: '', PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' },
  })
  n++
  fs.appendFileSync(
    path.join(tmp, 'test.jsonl'),
    JSON.stringify({ n, args, exit: result.status, expect, stdout: result.stdout, stderr: result.stderr }) +
      '\n',
  )
  assert.equal(result.status, expect, JSON.stringify([args, result.stdout, result.stderr, result.error]))
  if (result.stdout.trim()) return JSON.parse(result.stdout)
}
function init(stack, name) {
  const dir = path.join(tmp, name)
  call(node, [gen, 'init', dir, stack, '--apply'])
  return dir
}
function cli(stack, d) {
  return (args, exit = 0) =>
    call(
      stack === 'python' ? python : node,
      [...(stack === 'python' ? ['-B', 'scripts/lifecycle.py'] : ['scripts/lifecycle.mjs']), ...args],
      exit,
      d,
    )
}
function reportFor(batch, id, reviewers) {
  return {
    id: batch,
    digest: id,
    specialistsPassed: true,
    blockers: 0,
    reviews: reviewers.map((reviewer) => ({
      reviewer,
      digest: id,
      scope: 'synthetic',
      status: 'pass',
      evidence: 'fixture only',
    })),
  }
}

for (const stack of ['node', 'js', 'ts', 'web', 'python']) {
  const d = init(stack, '中文 ' + stack)
  const cmd = cli(stack, d)
  const source = path.join(d, 'src/demo.' + ({ python: 'py', ts: 'ts' }[stack] || 'mjs'))
  const orig = fs.readFileSync(source, 'utf8')
  assert.equal(call(node, [gen, 'init', d, stack, '--apply']).applied, false)
  assert.equal(cmd(['unit', 'demo']).passed, 1)
  assert.equal(cmd(['verify']).passed, 3)
  cmd(['unit', 'absent'], 2)
  cmd(['sync-map', '--check'])
  assert.ok(cmd(['refs', 'greet']).count >= 2)
  const plain = path.join(tmp, 'source ' + stack)
  const runtime = path.join(tmp, 'release ' + stack)
  cmd(['export-clean', plain])
  cmd(['export-clean', runtime, 'release'])
  assert.ok(!fs.existsSync(path.join(runtime, 'AGENTS.md')))
  assert.equal(sha(source), sha(path.join(runtime, path.relative(d, source))))
  assert.equal(cli(stack, plain)(['check']).passed, 2)
  if (stack === 'ts') {
    put(source, orig + '\nconst deliberatelyWrong: number = "not a number";\n')
    cmd(['check'], 1)
    put(source, orig)
  }
  if (!['node', 'python'].includes(stack)) continue
  const py = stack === 'python',
    rel = py ? 'src/demo.py' : 'src/demo.mjs'
  const arch = path.join(tmp, '_archives', path.basename(d))
  const report = path.join(tmp, stack + '.json')
  const b = cmd(['before', 'L1', 'work', rel]).BATCH_ID
  put(source, '\n' + orig)
  cmd(['sync-map', '--check'], 2)
  cmd(['sync-map'])
  cmd(['extend', b, 'src/new.txt'])
  const unit = cmd(['unit', 'demo', b])
  put(report, { id: b, digest: unit.digest, passed: true, summary: 'synthetic fixture' })
  const targetTest = path.join(d, py ? 'test/test_demo.py' : 'test/demo.test.mjs')
  const firstTest = fs.readFileSync(targetTest, 'utf8')
  put(targetTest, firstTest.replace('Hello, Ada', 'incorrect'))
  cmd(['after', b, unit.run, report], 2)
  put(targetTest, firstTest)
  const completed = cmd(['after', b, unit.run, report])
  assert.equal(completed.status, 'pass')
  cmd(['after', b, unit.run, report], 2)
  assert.equal(cmd(['screen']).remaining, 4)
  const proof = path.join(arch, 'batches', b, completed.report)
  const proofBytes = fs.readFileSync(proof, 'utf8')
  put(proof, '{}')
  cmd(['status', b], 2)
  put(proof, proofBytes)
  const b2 = cmd(['before', 'L1', 'work', rel]).BATCH_ID
  put(source, orig)
  cmd(['sync-map'])
  assert.equal(cmd(['escalate', b2, 'L3']).point, 'upgrade')
  cmd(['after', b2, unit.run, report], 2)
  const v = cmd(['verify', b2])
  put(report, reportFor(b2, v.digest, ['a', 'b', 'a']))
  assert.equal(cmd(['after', b2, v.run, report], 1).status, 'pending')
  put(report, reportFor(b2, v.digest, ['a', 'b', 'c']))
  put(source, orig + '\n')
  cmd(['after', b2, v.run, report], 2)
  put(source, orig)
  const recFolder = path.join(arch, 'runs', v.run)
  const saved = ['plan.json', 'result.json'].map((name) =>
    fs.readFileSync(path.join(recFolder, name), 'utf8'),
  )
  for (const [i, name] of ['plan.json', 'result.json'].entries()) {
    const record = JSON.parse(saved[i])
    record[i ? 'steps' : py ? 'tests' : 'jobs'].pop()
    put(path.join(recFolder, name), record)
  }
  cmd(['after', b2, v.run, report], 2)
  for (const [i, name] of ['plan.json', 'result.json'].entries()) put(path.join(recFolder, name), saved[i])
  const log = path.join(arch, 'runs', v.run, '0.log')
  const data = fs.readFileSync(log, 'utf8')
  put(log, 'stale')
  cmd(['after', b2, v.run, report], 2)
  put(log, data)
  assert.equal(cmd(['after', b2, v.run, report]).status, 'pass')
  const b3 = cmd(['before', 'L2', 'work']).BATCH_ID
  put(path.join(arch, 'batches', b3, 'before', rel), 'corrupt')
  cmd(['status', b3], 2)
  cmd(['status', '../../outside'], 2)
  cmd(['before', 'L1', 'work', '../sibling'], 2)
  cmd(['export-clean', path.join(d, 'inner')], 2)
  cmd(['export-clean', runtime], 2)
  put(path.join(d, '.env.local'), 'EXAMPLE=private')
  put(path.join(d, 'src', 'secrets.txt'), 'private')
  const dest = path.join(tmp, 'redacted-' + stack)
  cmd(['export-clean', dest])
  for (const p of ['.env.local', 'src/secrets.txt']) assert.ok(!fs.existsSync(path.join(dest, p)))
  put(path.join(d, 'src', 'leak.txt'), 'api_key=' + 'FAKE'.repeat(6))
  cmd(['export-clean', dest + '-2'], 2)
  put(path.join(d, 'src', 'leak.txt'), 'safe')
  const leak = path.join(d, 'src/data.json')
  for (const bad of [
    '{"nested":{"password":" sample!"}}',
    '{"pass\\u0077ord":"fictitious"}',
    '{"header":{"cookie":"sessionid=test"}}',
    '{"url":"https://example.org@invalid.invalid"}',
  ]) {
    put(leak, bad)
    cmd(['export-clean', dest + '-reject', 'release'], 2)
  }
  put(leak, '{}')
  const manifest = path.join(d, 'scripts/manifest.json')
  const cfg = parse(manifest)
  put(manifest, { ...cfg, special: [{ ...cfg.special[0], file: cfg.tests[0].file }] })
  cmd(['verify'], 2)
  cfg.tests[0].count = 2
  put(manifest, cfg)
  cmd(['unit', 'demo'], 1)
  cfg.tests[0].count = 1
  put(manifest, cfg)
  const test = path.join(d, cfg.tests[0].file)
  const initial = fs.readFileSync(test, 'utf8')
  put(test, py ? '# none\n' : '// none\n')
  cmd(['unit', 'demo'], 1)
  put(test, initial.replace('Hello, Ada', 'wrong assertion'))
  cmd(['check'], 1)
  if (!py) {
    put(
      test,
      "console.log('# tests 1\\n# pass 1\\n# skipped 0\\n# todo 0\\n# fail 0\\n# cancelled 0'); import test from 'node:test'; test.skip('skip',()=>{})",
    )
    cmd(['unit', 'demo'], 1)
  }
  put(test, initial)
  put(source, orig + orig)
  cmd(['sync-map', '--check'], 2)
  put(source, orig)
  const custom = path.join(d, 'docs/CONTRACTS.md')
  fs.appendFileSync(custom, '\nCustom note\n')
  const keep = sha(custom)
  assert.ok(call(node, [gen, 'upgrade', d, stack, '--apply']).custom.includes('docs/CONTRACTS.md'))
  assert.equal(sha(custom), keep)
  put(
    path.join(d, 'test', py ? 'testhidden.py' : 'lost.spec.mjs'),
    py ? 'raise Exception()' : 'throw Error()',
  )
  cmd(['verify'], 2)
  const names = py
    ? ['testhidden.py', 'test.py']
    : ['test-hidden.mjs', 'test.mjs', 'alpha-test.mjs', 'beta_test.mjs', 'price.test.cjs', 'lost.spec.ts']
  const helpers = ['test/' + (py ? 'testhidden.py' : 'lost.spec.mjs')]
  for (const name of names) {
    const rel = 'src/' + name
    put(manifest, { ...cfg, testHelpers: helpers })
    put(path.join(d, rel), py ? 'raise Exception()' : 'throw Error()')
    cmd(['verify'], 2)
    helpers.push(rel)
  }
  const md = path.join(d, 'AGENTS.md')
  fs.appendFileSync(md, '\n'.repeat(3) + 'x'.repeat(300))
  cmd(['audit'], 2)
  console.log(stack, 'negative and recovery cases OK')
}
const existing = path.join(tmp, 'existing')
fs.mkdirSync(existing)
put(path.join(existing, 'AGENTS.md'), 'Keep existing security rules')
assert.ok(call(node, [gen, 'adopt', existing, 'auto', '--apply'], 2).critical)
assert.equal(fs.readdirSync(existing).length, 1)
const pkg = path.join(tmp, 'pkg')
fs.mkdirSync(pkg)
for (const file of ['package.json', 'package-lock.json'])
  put(path.join(pkg, file), { name: 'fixture', version: '1.0.0' })
call(node, [gen, 'adopt', pkg, 'auto', '--apply'])
const cliPkg = cli('js', pkg)
const before = cliPkg(['audit'])
const old = cliPkg(['check']).digest
put(path.join(pkg, 'package.json'), { name: 'fixture', version: '2.0.0' })
assert.notEqual(cliPkg(['check']).digest, old)
cliPkg(['export-clean', path.join(tmp, 'pkg-clean')])
assert.equal(sha(path.join(pkg, 'package.json')), sha(path.join(tmp, 'pkg-clean/package.json')))
const d = init('js', 'cycles')
const { screen } = await import(pathToFileURL(path.join(d, 'scripts/batch.mjs')))
const rows = Array.from({ length: 20 }, (_, i) => ({
  id: 'r' + i,
  kind: 'work',
  status: 'pass',
  changed: ['p' + i],
}))
for (const [input, interval, remaining] of [
  [rows.slice(0, 4), 5, 1],
  [rows.slice(0, 10), 10, 10],
  [rows, 10, 10],
  [rows.slice(0, 3).map((r) => ({ ...r, risk: true })), 3, 3],
  [[rows[0], rows[0], { ...rows[1], kind: 'maintenance' }], 5, 4],
  [rows.slice(0, 10).map((r) => ({ ...r, unknown: true })), 5, 5],
]) {
  const result = screen(input)
  assert.equal(result.interval, interval)
  assert.equal(result.remaining, remaining)
  const file = path.join(tmp, 'cycle.json')
  put(file, input)
  const script =
    "import sys,json;sys.path.insert(0,'scripts');from batch import screen;print(json.dumps(screen(json.load(open(sys.argv[1])))))"
  assert.deepEqual(call(python, ['-B', '-c', script, file], 0, path.join(tmp, '中文 python')), result)
}
console.log(n, 'process checks completed', tmp)
