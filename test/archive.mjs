// Synthetic projects only. No filesystem deletion, including during interruption cases.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const tmp = fs.mkdtempSync(
  path.join(process.env.PL_ACCEPTANCE || process.env.PL_TEMP || os.tmpdir(), 'archive-'),
)
console.log('evidence', tmp)
const gen = fileURLToPath(new URL('../project-lifecycle/scripts/manage.mjs', import.meta.url))
const write = (p, data) => fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data))
const read = (p) => JSON.parse(fs.readFileSync(p))
const index = path.join(tmp, 'index')
let count = 0
function run(cwd, args, expected = 0, env = {}) {
  const r = spawnSync(args[0], args.slice(1), {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PL_PROJECTS: index,
      PROJECT_ARCHIVE_ROOT: '',
      PL_CLEANUP: 'manual',
      PYTHONUTF8: '1',
      ...env,
    },
  })
  count++
  assert.equal(r.status, expected, JSON.stringify([args, r.stderr, r.stdout, r.error]))
  return r.stdout.trim() ? JSON.parse(r.stdout) : null
}
const manage = (...args) => run(tmp, [process.execPath, gen, ...args])
for (const stack of ['node', 'python']) {
  const root = path.join(tmp, '工程 ' + stack)
  const arch = path.join(tmp, '_archives', path.basename(root))
  const initial = manage('init', root, stack, '--apply')
  const registered = manage('register', root)
  const runner =
    stack === 'node'
      ? [process.execPath, 'scripts/lifecycle.mjs']
      : [process.env.PL_PYTHON || 'python', '-B', 'scripts/lifecycle.py']
  const cmd = (a, status = 0, env = {}) => run(root, [...runner, ...a], status, env)
  assert.deepEqual(cmd(['status', '--open']).open, [])
  // An abandoned batch must not require a passing review or a working source tree.
  const abandoned = cmd(['before', 'L3', 'work']).BATCH_ID
  const pendingRun = cmd(['verify', abandoned])
  const evidence = path.join(tmp, stack + '-pending.json')
  write(evidence, { id: abandoned, digest: pendingRun.digest, blockers: 0, specialistsPassed: true, reviews: [] })
  assert.equal(cmd(['after', abandoned, pendingRun.run, evidence], 1).status, 'pending')
  const held = cmd(['scratch', abandoned]).path
  write(path.join(held, 'keep.txt'), 'kept')
  cmd(['done', abandoned, path.basename(held)])
  const entryFile = path.join(root, 'src', stack === 'node' ? 'demo.mjs' : 'demo.py')
  const savedEntry = fs.readFileSync(entryFile, 'utf8')
  write(entryFile, 'unfinished')
  const cancelled = { id: abandoned, status: 'cancelled', closed: true }
  assert.deepEqual(cmd(['cancel', abandoned]), cancelled)
  assert.deepEqual(cmd(['status', abandoned]), cancelled)
  assert.equal(fs.readFileSync(entryFile, 'utf8'), 'unfinished')
  assert.deepEqual(cmd(['status', '--open']).open, [])
  assert.equal(cmd(['screen']).remaining, 5)
  const protectedPlan = cmd(['cleanup'])
  assert.equal(protectedPlan.ordinary, 0)
  assert.equal(protectedPlan.count, 0)
  assert.deepEqual(protectedPlan.failed, [])
  assert.ok(protectedPlan.retained.includes(abandoned))
  for (const args of [['cancel'], ['cancel', abandoned], ['extend', abandoned, 'README.md'],
    ['scratch', abandoned], ['verify', abandoned], ['after', abandoned, pendingRun.run, evidence]])
    cmd(args, 2)
  const rescue = path.join(tmp, stack + '-rescue')
  cmd(['restore', abandoned, rescue])
  assert.equal(fs.readFileSync(path.join(rescue, path.relative(root, entryFile)), 'utf8'), savedEntry)
  cmd(['restore', abandoned, rescue + '-after', '--after'], 2)
  write(entryFile, savedEntry)
  const report = path.join(tmp, stack + '.json')
  const first = cmd(['before', 'L0', 'work', 'README.md']).BATCH_ID
  assert.deepEqual(cmd(['status', '--open']).open, [first])
  const scratch = cmd(['scratch', first]).path
  assert.notEqual(scratch, cmd(['scratch', first]).path)
  write(path.join(scratch, 'probe.txt'), 'isolated')
  write(path.join(scratch, 'second.txt'), 'second')
  write(path.join(scratch, 'proof.txt'), 'proof')
  cmd(['done', first, path.basename(scratch)])
  write(path.join(scratch, 'unknown.txt'), 'not registered')
  const doc = path.join(root, 'README.md')
  const text = fs.readFileSync(doc, 'utf8')
  const batches = []
  for (let i = 0; i < 12; i++) {
    const id = i ? cmd(['before', 'L0', 'work', 'README.md']).BATCH_ID : first
    batches.push(id)
    write(doc, text + '\n' + i)
    const { digest } = cmd(['status', id])
    write(report, {
      id,
      digest,
      summary: 'fixture',
      passed: true,
      pin: i === 1,
      attachments: i === 0 ? ['scratch/' + path.basename(scratch) + '/proof.txt'] : [],
    })
    if (i === 0) {
      const pass = read(report)
      write(report, { ...pass, release: true })
      cmd(['after', id, '-', report], 2)
      write(report, pass)
    }
    const finished = cmd(['after', id, '-', report])
    if (i === 11) assert.equal(finished.cleanup.mode, 'manual')
  }
  const plan = cmd(['cleanup'])
  assert.equal(plan.mode, 'manual')
  assert.deepEqual(plan.retire, [first])
  assert.equal(plan.ordinary, 11)
  assert.equal(plan.pinned, 2)
  assert.ok(!plan.files.some((f) => f.path.startsWith(held) || f.path.includes(pendingRun.run)))
  cmd(['cancel', first], 2)
  // A missing record does not reopen a sealed batch.
  const sealed = path.join(arch, 'batches', abandoned, 'final.json')
  fs.renameSync(sealed, sealed + '.held')
  cmd(['cancel', abandoned], 2)
  cmd(['extend', abandoned, 'README.md'], 2)
  cmd(['status', abandoned], 2)
  assert.ok(!fs.existsSync(sealed))
  fs.renameSync(sealed + '.held', sealed)
  assert.ok(plan.reclaimable > 0)
  assert.ok(plan.files.some((f) => f.path === path.join(scratch, 'probe.txt')))
  assert.equal(cmd(['cleanup']).plan, plan.plan)
  cmd(['cleanup', 'apply', plan.plan], 2)
  const restored = path.join(tmp, stack + ' restored')
  cmd(['restore', first, restored])
  assert.equal(fs.readFileSync(path.join(restored, 'README.md'), 'utf8'), text)
  cmd(['restore', first, restored], 2)
  cmd(['restore', first, path.join(root, 'illegal')], 2)
  assert.equal(cmd(['screen']).last.state, 'inspect')
  assert.ok(!plan.files.some((f) => /proof.txt|unknown.txt/.test(f.path)))
  const mf = path.join(root, 'scripts/manifest.json')
  const original = read(mf)
  write(mf, { ...original, archive: { cleanup: 'confirm' } })
  const confirm = cmd(['cleanup'], 0, { PL_CLEANUP: 'confirm' })
  assert.equal(confirm.mode, 'confirm')
  assert.equal(cmd(['cleanup']).mode, 'manual')
  const managed = manage('space', root).projects[0]
  assert.equal(managed.plan, cmd(['cleanup']).plan)
  assert.equal(managed.project, plan.project)
  assert.equal(registered.root, plan.project)
  assert.equal(registered.archive, plan.archive)
  assert.equal(
    read(path.join(initial.checkpoint, 'plan.json')).project,
    createHash('sha256').update(plan.project).digest('hex'),
  )
  const nested = { PROJECT_ARCHIVE_ROOT: path.join(root, 'nested') }
  assert.ok(run(tmp, [process.execPath, gen, 'space', root], 0, nested).incomplete)
  write(path.join(scratch, 'probe.txt'), 'changed')
  assert.notEqual(cmd(['cleanup'], 0, { PL_CLEANUP: 'confirm' }).plan, confirm.plan)
  write(path.join(scratch, 'probe.txt'), 'isolated')
  assert.ok(cmd(['cleanup']).files.some((f) => f.path === path.join(scratch, 'probe.txt')))
  write(path.join(scratch, '.pl-active'), 'active')
  assert.ok(!cmd(['cleanup']).files.some((f) => f.path.startsWith(scratch)))
  fs.renameSync(path.join(scratch, '.pl-active'), path.join(tmp, stack + ' occupied'))
  assert.equal(cmd(['cleanup'], 0, { PL_CLEANUP: 'confirm' }).plan, confirm.plan)
  // Exercise the exact planner and commit path with a recorder in place of file removal.
  const mock =
    stack === 'node'
      ? [
          process.execPath,
          '--input-type=module',
          '-e',
          "import {cleanup,transaction} from './scripts/archive.mjs';const seen=[];transaction(()=>cleanup(['apply',process.argv[1]],p=>seen.push(p)));console.log(JSON.stringify(seen))",
        ]
      : [
          process.env.PL_PYTHON || 'python',
          '-B',
          '-c',
          "import sys,json;sys.path.insert(0,'scripts');import archive;seen=[];archive.transaction(lambda:archive.cleanup(['apply',sys.argv[1]],lambda p:seen.append(str(p))));print(json.dumps(seen))",
        ]
  const seen = run(root, [...mock, confirm.plan], 0, { PL_CLEANUP: 'confirm' })
  assert.deepEqual(
    seen,
    confirm.files.map((f) => f.path),
  )
  assert.ok(seen.every((p) => fs.existsSync(p)))
  assert.equal(cmd(['status', first]).restorable, false)
  cmd(['restore', first, restored + '-retired'], 2)
  assert.equal(cmd(['space']).ordinary, 10)
  assert.equal(cmd(['screen']).last.state, 'inspect')
  const fixed = path.join(tmp, stack + ' pinned')
  cmd(['restore', batches[1], fixed])
  assert.equal(fs.readFileSync(path.join(fixed, 'README.md'), 'utf8'), text + '\n0')
  const post = fixed + ' post'
  assert.equal(cmd(['restore', batches[1], post, '--after']).scope, 'partial-after')
  assert.equal(fs.readFileSync(path.join(post, 'README.md'), 'utf8'), text + '\n1')
  write(mf, { ...original, archive: { cleanup: 'auto' } })
  const auto = cmd(['cleanup'], 0, { PL_CLEANUP: 'auto' })
  assert.equal(auto.mode, 'auto')
  const paths = run(root, [...mock, auto.plan], 0, { PL_CLEANUP: 'auto' })
  assert.deepEqual(
    paths,
    auto.files.map((f) => f.path),
  )
  // Inject a second process claiming the scratch directory after the first callback.
  const race =
    stack === 'node'
      ? [
          process.execPath,
          '--input-type=module',
          '-e',
          "import fs from 'node:fs';import {cleanup,transaction} from './scripts/archive.mjs';let n=0;try{transaction(()=>cleanup(['apply',process.argv[1]],()=>{if(!n++)fs.writeFileSync(process.argv[2],'busy')}))}catch(e){console.log(JSON.stringify([e.message,n]))}",
        ]
      : [
          process.env.PL_PYTHON || 'python',
          '-B',
          '-c',
          "import sys,json;sys.path.insert(0,'scripts');import archive;seen=[]\ndef claim(p):\n seen.append(p)\n if len(seen)==1: archive.Path(sys.argv[2]).write_text('busy')\ntry: archive.transaction(lambda:archive.cleanup(['apply',sys.argv[1]],claim))\nexcept ValueError as e: print(json.dumps([str(e),len(seen)]))",
        ]
  const markerPath = path.join(scratch, '.pl-active')
  assert.deepEqual(run(root, [...race, auto.plan, markerPath], 0, { PL_CLEANUP: 'auto' }), [
    'scratch busy',
    1,
  ])
  fs.renameSync(markerPath, path.join(tmp, stack + ' race'))
  write(mf, original)
  const work = cmd(['cleanup'])
  const isolated = cmd(['cleanup', 'prepare', work.plan])
  assert.ok(
    isolated.files.length > 0 &&
      isolated.files.every((f) => path.dirname(f.path) === isolated.directory && fs.existsSync(f.path)),
  )
  assert.equal(cmd(['screen']).last.state, 'inspect')
  assert.ok(fs.existsSync(path.join(scratch, 'proof.txt')))
  assert.equal(cmd(['cleanup']).count, 0)
  const invalid = path.join(root, 'unlisted.py')
  write(invalid, '# unlisted')
  cmd(['before', 'L2', 'work'], 2)
  assert.deepEqual(cmd(['status', '--open']).open, [])
  fs.renameSync(invalid, path.join(tmp, stack + ' unlisted.py'))
  const partial = cmd(['before', 'L1', 'work', path.relative(root, entryFile).split(path.sep).join('/')]).BATCH_ID
  write(entryFile, 'unfinished')
  const failed = cmd(['unit', 'demo', partial], 1)
  const other = cmd(['before', 'L0', 'format', 'README.md']).BATCH_ID
  cmd(['cancel', partial])
  assert.deepEqual(cmd(['status', '--open']).open, [other])
  cmd(['cancel', other])
  assert.ok(cmd(['cleanup']).failed.includes(partial))
  assert.ok(fs.existsSync(path.join(arch, 'runs', failed.run, '0.log')))
  write(entryFile, savedEntry)
  assert.equal(cmd(['restore', partial, path.join(tmp, stack + '-partial')]).scope, 'per-file')
  assert.equal(cmd(['space']).ordinary, 10)
  const full = cmd(['before', 'L2', 'work']).BATCH_ID
  cmd(['before', 'L2', 'work'])
  assert.ok(cmd(['space']).saved > 0)
  assert.equal(cmd(['cleanup']).retire.length, 0)
  const copy = path.join(tmp, stack + ' full')
  cmd(['restore', full, copy])
  assert.equal(fs.readFileSync(path.join(copy, 'README.md'), 'utf8'), text + '\n11')
  cmd(['restore', full, copy + '-after', '--after'], 2)
  const baseline = read(path.join(arch, 'batches', full, 'batch.json'))
  const journal = path.join(arch, 'v2', baseline.project.slice(0, 20), 'journal')
  const marker = path.join(journal, String(fs.readdirSync(journal).length + 1).padStart(12, '0'))
  write(marker + '.lock', 'interrupted')
  cmd(['cleanup'], 2)
  cmd(['before', 'L2', 'work'], 2)
  fs.renameSync(marker + '.lock', marker + '.ok')
  const meta = path.join(arch, 'batches', full, 'full.json')
  write(meta, { ...read(meta), files: {} })
  cmd(['restore', full, copy + '-bad'], 2)
  cmd(['cleanup'], 2)
}
assert.equal(manage('space', '--all').projects.length, 2)
const overlap = path.join(tmp, 'overlap')
for (const name of ['migration', 'batches', 'runs', 'v2']) {
  const root = path.join(overlap, name)
  run(tmp, [process.execPath, gen, 'init', root, 'python', '--apply'], 2, { PROJECT_ARCHIVE_ROOT: overlap })
  assert.ok(!fs.existsSync(overlap))
}
const shared = { PROJECT_ARCHIVE_ROOT: path.join(tmp, 'together') }
const targets = []
for (const stack of ['node', 'python']) {
  const root = path.join(tmp, 'adopt ' + stack)
  fs.mkdirSync(root)
  const entry = stack === 'node' ? 'index.js' : 'app.py'
  write(path.join(root, entry), stack === 'node' ? '// hello' : '# hello')
  const extra = path.join(tmp, stack + '-source.json')
  write(extra, [entry])
  const env = { ...shared, PL_ADOPT_FILES: extra }
  const apply = run(tmp, [process.execPath, gen, 'adopt', root, stack, '--apply'], 0, env)
  assert.equal(apply.applied, true)
  assert.ok(read(path.join(apply.checkpoint, 'plan.json')).baseline.files[entry])
  const runner =
    stack === 'node'
      ? [process.execPath, 'scripts/lifecycle.mjs']
      : [process.env.PL_PYTHON || 'python', '-B', 'scripts/lifecycle.py']
  const repeated = run(tmp, [process.execPath, gen, 'upgrade', root, 'auto', '--apply'], 0, shared)
  assert.equal(repeated.applied, false)
  assert.ok(repeated.custom.includes('scripts/manifest.json'))
  assert.ok(read(path.join(root, 'scripts/manifest.json')).source.includes(entry))
  const one = run(root, [...runner, 'before', 'L1', 'work', entry], 0, shared)
  const info = run(root, [...runner, 'space'], 0, shared)
  assert.deepEqual(info.open, [one.BATCH_ID])
  assert.ok(info.bytes > 0)
  const lock = path.join(root, 'scripts/lifecycle.lock.json')
  write(lock, { ...read(lock), version: '1.3.1' })
  const changed = path.join(root, 'scripts/archive.' + (stack === 'node' ? 'mjs' : 'py'))
  const meta = read(lock)
  const current = fs.readFileSync(changed, 'utf8')
  write(changed, '# older')
  meta.base[path.relative(root, changed).split(path.sep).join('/')] = createHash('sha256')
    .update('# older')
    .digest('hex')
  write(lock, meta)
  const refusal = run(tmp, [process.execPath, gen, 'upgrade', root, 'auto', '--apply'], 2, shared)
  assert.ok(refusal.open.includes(one.BATCH_ID))
  // Restore the test runner before invoking it, then recheck the same upgrade preview.
  write(changed, current)
  run(root, [...runner, 'cancel', one.BATCH_ID], 0, shared)
  targets.push([root, run(root, [...runner, 'space'], 0, shared)])
  write(changed, '# older')
  assert.ok(run(tmp, [process.execPath, gen, 'upgrade', root, 'auto'], 0, shared).changes.length)
  targets.at(-1)[1] = run(tmp, [process.execPath, gen, 'space', root], 0, shared).projects[0]
}
const summary = () => run(tmp, [process.execPath, gen, 'space', ...targets.map(([p]) => p)], 0, shared)
const both = summary()
assert.equal(both.incomplete, false)
assert.equal(
  both.totals.bytes,
  targets.reduce((n, [, v]) => n + v.bytes, 0),
)
targets.reverse()
assert.deepEqual(both.totals, summary().totals)
write(path.join(index, '0'.repeat(64) + '-record.json'), '{')
assert.equal(manage('space', '--all').projects.length, 3)
console.log(count, 'archive checks passed')
