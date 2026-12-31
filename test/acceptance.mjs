import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('..', import.meta.url))
const tmp = fs.mkdtempSync(path.join(process.env.PL_ACCEPTANCE || process.env.PL_TEMP || os.tmpdir(), 'lifecycle-'))
console.log('evidence', tmp)
const node = process.execPath,
  python = process.env.PL_PYTHON || 'python'
const gen = path.join(root, 'project-lifecycle/scripts/manage.mjs')
const context = path.join(root, 'project-lifecycle/scripts/context.mjs')
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const put = (file, body) => fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
const parse = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
// Build the synthetic rejection cases at run time so source scans see no credentials.
const cookieHeader = (cookie) => JSON.stringify({ header: { cookie } })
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

const untouched = path.join(tmp, 'dry run')
for (const args of [['node', '--dry-run', '--apply'], ['node', '--apply', '--apply'], ['--apply']]) {
  call(node, [gen, 'init', untouched, ...args], 2)
  assert.ok(!fs.existsSync(untouched))
}
const currentVersion = call(node, [gen, '--help']).version
assert.match(currentVersion, /^\d+\.\d+\.\d+$/)
const inspect = (d, code = 0) => call(node, [context, d], code)
const stateDir = path.join(tmp, 'context')
assert.equal(inspect(stateDir, 2).state, 'unknown')
assert.equal(inspect('relative', 2).state, 'unknown')
assert.ok(!fs.existsSync(stateDir))
fs.mkdirSync(stateDir)
assert.deepEqual(inspect(stateDir), { localVersion: currentVersion, state: 'empty' })
assert.deepEqual(fs.readdirSync(stateDir), [])
put(path.join(stateDir, 'demo.py'), 'raise RuntimeError()')
assert.deepEqual(inspect(stateDir), { localVersion: currentVersion, state: 'unmanaged' })
fs.mkdirSync(path.join(stateDir, 'scripts'))
const broken = path.join(stateDir, 'scripts/lifecycle.lock.json')
for (const body of ['{', 'x'.repeat(262145), { format: 1, version: 'invalid', stack: 'node', base: {} }]) {
  put(broken, body)
  const original = sha(broken)
  assert.deepEqual(inspect(stateDir, 2), { localVersion: currentVersion, state: 'unknown' })
  assert.equal(sha(broken), original)
}
const future = init('node', 'future')
const lockFile = path.join(future, 'scripts/lifecycle.lock.json')
const live = parse(lockFile)
assert.equal(live.version, currentVersion)
for (const invalid of [
  { note: 'x'.repeat(262145) },
  { name: 'file/x' },
  { name: 'invalid:name' },
  { name: '   ' },
  { base: { 'scripts/manifest.json': 'f'.repeat(64) } },
  ...['docs/NUL.txt', 'docs/A*', 'docs/|'].map((key) => ({
    base: { ...live.base, [key]: 'f'.repeat(64) },
  })),
  { version: '1.02.0' },
  { base: { ...live.base, '../x': 'f'.repeat(64) } },
]) {
  put(lockFile, { ...live, ...invalid })
  const original = sha(lockFile)
  assert.equal(inspect(future, 2).state, 'unknown')
  call(node, [gen, 'upgrade', future, 'auto', '--apply'], 2)
  assert.equal(sha(lockFile), original)
}
if (process.platform === 'win32') assert.equal(inspect(future.slice(2), 2).state, 'unknown')
for (const entry of ['scripts', 'docs', 'README.md']) {
  const blocked = path.join(tmp, 'occupied ' + entry)
  fs.mkdirSync(blocked)
  const item = path.join(blocked, entry)
  if (entry === 'README.md') fs.mkdirSync(item)
  else put(item, 'original')
  for (const flags of [[], ['--apply']]) {
    call(node, [gen, 'adopt', blocked, 'auto', ...flags], 2)
    assert.deepEqual(fs.readdirSync(blocked), [entry])
    assert.ok(!fs.existsSync(path.join(tmp, '_archives', path.basename(blocked))))
    if (entry === 'README.md') assert.deepEqual(fs.readdirSync(item), [])
    else assert.equal(fs.readFileSync(item, 'utf8'), 'original')
  }
}
const legacy = path.join(tmp, 'python legacy')
fs.mkdirSync(path.join(legacy, 'src'), { recursive: true })
put(path.join(legacy, 'src', 'app.py'), 'raise RuntimeError()')
assert.equal(call(node, [gen, 'adopt', legacy, 'auto']).stack, 'python')
assert.deepEqual(fs.readdirSync(legacy), ['src'])
put(lockFile, { ...live, version: '999.0.0' })
assert.equal(inspect(future).template, 'project-newer')
const kept = sha(lockFile)
call(node, [gen, 'upgrade', future, 'auto', '--apply'], 2)
assert.equal(sha(lockFile), kept)
const history = path.join(future, 'docs/HISTORY.md')
put(history, '# Prior work\n')
put(lockFile, { ...live, version: '0.9.0', base: { ...live.base, 'docs/HISTORY.md': sha(history) } })
assert.equal(inspect(future).template, 'available')
call(node, [gen, 'upgrade', future, 'auto', '--apply'])
assert.equal(fs.readFileSync(history, 'utf8'), '# Prior work\n')
assert.equal(parse(lockFile).version, currentVersion)
for (const stack of ['node', 'js', 'ts', 'web', 'python']) {
  const d = init(stack, '中文 ' + stack)
  const cmd = cli(stack, d)
  assert.deepEqual(inspect(d), {
    localVersion: currentVersion,
    state: 'managed',
    stack,
    version: currentVersion,
    template: 'current',
  })
  const source = path.join(d, 'src/demo.' + ({ python: 'py', ts: 'ts' }[stack] || 'mjs'))
  const orig = fs.readFileSync(source, 'utf8')
  assert.equal(call(node, [gen, 'init', d, stack, '--apply']).applied, false)
  assert.equal(call(node, [gen, 'upgrade', d, 'auto', '--apply']).applied, false)
  assert.ok(cmd(['--help']).commands.includes('verify'))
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
  for (const args of [
    ['audit', 'extra'],
    ['export-clean', '-h'],
    ['export-clean', '-v'],
    ['before', 'L1', 'work', '   '],
    ['before', 'L1', 'work', '-h'],
    ['verify', '', 'bad'],
    ['unit'],
    ['export-clean', path.join(tmp, 'noop'), '--typo'],
  ])
    cmd(args, 2)
  assert.ok(!fs.existsSync(path.join(tmp, 'noop')))
  for (const name of ['-h', '-v']) assert.ok(!fs.existsSync(path.join(d, name)))
  assert.ok(!fs.existsSync(path.join(arch, 'batches')))
  const docBatch = cmd(['before', 'L0', 'format', 'README.md']).BATCH_ID
  put(report, { id: docBatch, digest: cmd(['status', docBatch]).digest, passed: true, summary: 'fixture' })
  assert.equal(cmd(['after', docBatch, '-', report]).status, 'pass')
  const mapFile = path.join(d, 'docs/MAP.md')
  const large = init(stack, 'map ' + stack)
  const many = cli(stack, large)
  const cfgPath = path.join(large, 'scripts/manifest.json')
  const largeCfg = parse(cfgPath)
  const first = largeCfg.map[0]
  const entries = Array.from({ length: 153 }, (_, i) => ({
    ...first,
    symbol: 'route' + i,
    topic: 'topic' + i,
  }))
  put(cfgPath, { ...largeCfg, map: [first, ...entries] })
  const declarations = entries.map(({ symbol }) =>
    py ? 'def ' + symbol + '(): return 1' : 'export function ' + symbol + '() { return 1 }',
  )
  const srcLarge = path.join(large, first.file)
  put(srcLarge, orig + '\n' + declarations.join('\n'))
  assert.equal(many(['sync-map']).pages, 6)
  const page = (n) => path.join(large, 'docs/ai/modules/part-' + n + '.md')
  const prior = sha(page(1))
  assert.equal(many(['sync-map', '--check']).entries, 154)
  declarations[85] = '\n' + declarations[85]
  put(srcLarge, orig + '\n' + declarations.join('\n'))
  many(['sync-map', '--check'], 2)
  many(['sync-map'])
  assert.equal(sha(page(1)), prior)
  const actualLine =
    fs
      .readFileSync(srcLarge, 'utf8')
      .split('\n')
      .findIndex((s) => s.includes('route85(')) + 1
  assert.ok(fs.readFileSync(page(3), 'utf8').includes(':' + actualLine + ' #route85 '))
  many(['sync-map', '--check'])
  fs.appendFileSync(page(3), '\nUser note\n')
  put(cfgPath, largeCfg)
  many(['sync-map', '--check'], 2)
  assert.equal(many(['sync-map']).pages, 2)
  assert.ok(fs.readFileSync(page(3), 'utf8').endsWith('User note\n'))
  assert.ok(!fs.readFileSync(page(3), 'utf8').includes('#route'))
  many(['sync-map', '--check'])
  const oldMap = sha(mapFile)
  const b = cmd(['before', 'L1', 'work', rel]).BATCH_ID
  put(source, '\n' + orig)
  cmd(['sync-map', '--check'], 2)
  cmd(['sync-map', '--chek'], 2)
  cmd(['sync-map', '--check', 'extra'], 2)
  assert.equal(sha(mapFile), oldMap)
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
  const draft = parse(report)
  const held=cmd(['scratch',b2]).path
  put(path.join(held,'pending.txt'),'do not discard')
  cmd(['done',b2,path.basename(held)])
  draft.attachments=['scratch/'+path.basename(held)+'/pending.txt']
  put(report, { ...draft, blockers: false })
  cmd(['after', b2, v.run, report], 2)
  put(report, draft)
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
  const planAfter=cmd(['cleanup'])
  assert.ok(!planAfter.files.some(f=>f.path===path.join(held,'pending.txt')))
  const finalTarget=path.join(tmp,stack+' final')
  assert.equal(cmd(['restore',b2,finalTarget,'--after']).scope,'after')
  assert.equal(sha(path.join(finalTarget,rel)),sha(source))
  assert.equal(cmd(['restore',b2,finalTarget+' original','--original']).scope,'per-file')
  assert.equal(cmd(['restore',b2,finalTarget+' upgrade']).scope,'upgrade')
  const b3 = cmd(['before', 'L2', 'work']).BATCH_ID
  const sha3 = parse(path.join(arch,'batches',b3,'full.json')).files[rel]
  const owner = parse(path.join(arch,'batches',b3,'batch.json')).project
  put(path.join(arch,'v2',owner.slice(0,20),'objects',sha3.slice(0,2),sha3),'corrupt')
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
    cookieHeader(['sessionid', 'test'].join('=')),
    JSON.stringify({ url: ['https://example.org', 'invalid.invalid'].join('@') }),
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
  const outside = path.join(d, 'unlisted.test.cts')
  put(outside, 'throw Error()')
  cmd(['audit'], 2)
  const restored = { ...cfg, source: [...cfg.source, 'unlisted.test.cts'], testHelpers: helpers }
  put(manifest, restored)
  cmd(['audit'])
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
const licensed = path.join(tmp, 'licensed')
fs.mkdirSync(licensed)
put(path.join(licensed, 'LICENSE'), 'Existing license')
const licensePlan = call(node, [gen, 'adopt', licensed, 'auto', '--apply'], 2)
assert.ok(licensePlan.critical && !licensePlan.applied)
assert.deepEqual(fs.readdirSync(licensed), ['LICENSE'])
assert.equal(fs.readFileSync(path.join(licensed, 'LICENSE'), 'utf8'), 'Existing license')
assert.ok(!fs.existsSync(path.join(tmp, '_archives', 'licensed')))
const pkg = path.join(tmp, 'pkg')
fs.mkdirSync(pkg)
for (const file of ['package.json', 'package-lock.json'])
  put(path.join(pkg, file), { name: 'fixture', version: '1.0.0' })
const adopted=call(node, [gen, 'adopt', pkg, 'auto', '--apply'])
assert.equal(parse(path.join(adopted.checkpoint,'plan.json')).baseline.files['package.json'],sha(path.join(pkg,'package.json')))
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
