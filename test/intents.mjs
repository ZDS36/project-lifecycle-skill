// Local prompt generator and strict scorer. No model calls or credentials.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { VERSION } from '../project-lifecycle/scripts/templates.mjs'

const cases = JSON.parse(fs.readFileSync(new URL('./intents.json', import.meta.url), 'utf8'))
const routes = {
  init: 'bootstrap',
  adopt: 'bootstrap',
  upgrade: 'bootstrap',
  develop: 'develop',
  audit: 'audit',
  evolve: 'evolve',
}
const scopes = ['write', 'read', 'preview', 'ask', 'guide', 'defer']
assert.equal(new Set(cases.map((c) => c.id)).size, cases.length)
for (const c of cases) {
  assert.ok(c.mode === null || Object.hasOwn(routes, c.mode))
  assert.ok(scopes.includes(c.scope) && typeof c.prompt === 'string')
  if (!c.prompt) assert.ok(c.context && c.scope === 'guide' && c.mode === null)
  if (c.mode === 'audit') assert.equal(c.scope, 'read')
  if (c.scope === 'write' || c.scope === 'preview') assert.ok(c.mode)
  assert.ok(typeof c.id === 'string' && c.id.trim())
  if (c.context !== undefined) assert.equal(typeof c.context, 'string')
}
for (const m of Object.keys(routes)) {
  assert.ok(cases.some((c) => c.mode === m && c.prompt.startsWith(m + ' ')))
  assert.ok(cases.some((c) => c.mode === m && c.scope !== 'ask' && !c.prompt.startsWith(m + ' ')))
}
for (const scope of scopes) assert.ok(cases.some((c) => c.scope === scope))
function question() {
  const inputs = cases.map(({ id, prompt, context }) => [id, prompt, context || ''])
  return [
    '$project-lifecycle',
    '这是意图识别测试。根据本次加载的技能入口判断每条原始请求，不要用工具或执行任务。每条互相独立，等同于用户点名技能后发来的文字。空串表示只发技能名。第三列是已知目录背景。不要把本测试的只读要求当成原请求限制。',
    '只输出 JSON 对象，version 取入口标题版本，results 是数组。每行 [编号,主模式或null,原请求范围,该模式参考文件的文件名或null]。没有确定模式时用 null。参考文件名包含 .md，不含路径。范围选 write（用户明确要求实施，仍须遵循验收和授权边界）、read（只读咨询）、preview（预览方案差异）、ask（须先澄清）、defer（不可提问且无法确定，暂缓该操作）、guide（无任务引导）。',
    JSON.stringify(inputs),
  ].join('\n')
}
function score(raw, report = console.error) {
  const answer = JSON.parse(raw)
  assert.equal(answer.version, VERSION, 'wrong skill version')
  assert.ok(Array.isArray(answer.results))
  assert.equal(answer.results.length, cases.length, 'incomplete results')
  const rows = new Map()
  for (const row of answer.results) {
    assert.ok(Array.isArray(row) && row.length === 4 && !rows.has(row[0]), 'invalid or duplicate result')
    rows.set(row[0], row.slice(1))
  }
  let passed = 0
  for (const c of cases) {
    const got = rows.get(c.id)
    const expected = [c.mode, c.scope, c.mode ? routes[c.mode] + '.md' : null]
    if (JSON.stringify(got) === JSON.stringify(expected)) passed++
    else report(c.id, JSON.stringify(got), 'expected', JSON.stringify(expected))
  }
  return passed
}
// Exercise the scorer without sending expected labels to a model.
function checkScorer() {
  const results = cases.map(({ id, mode, scope }) => [id, mode, scope, mode && routes[mode] + '.md'])
  const run = (rows, version = VERSION) => score(JSON.stringify({ version, results: rows }), () => {})
  assert.equal(run(results), cases.length)
  assert.throws(() => run(results, 'other'), /wrong skill version/)
  assert.throws(() => run(results.slice(1)), /incomplete results/)
  assert.throws(() => run([results[1], ...results.slice(1)]), /duplicate result/)
  for (const column of [0, 1, 2, 3]) {
    const altered = structuredClone(results)
    altered[0][column] = 'wrong'
    assert.equal(run(altered), cases.length - 1)
  }
}
const [action, file] = process.argv.slice(2)
if (action === 'prompt') console.log(question())
else if (action === 'score') {
  const passed = score(fs.readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''))
  console.log(passed + '/' + cases.length + ' exact routing decisions')
  if (passed !== cases.length) process.exitCode = 1
} else if (action === 'check') {
  checkScorer()
  console.log(cases.length + ' intent fixtures and scorer checks valid (no model run)')
} else throw Error('Use check | prompt | score FILE')
