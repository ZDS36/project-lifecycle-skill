import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { templates, VERSION } from '../project-lifecycle/scripts/templates.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8')
const skill = 'project-lifecycle'
const entry = read(skill + '/SKILL.md')
const policy = read(skill + '/agents/openai.yaml')
assert.match(entry, /^---\r?\nname: project-lifecycle\r?\ndescription: .+\r?\n---/)
assert.match(policy, /^policy:\s*\n  allow_implicit_invocation: false\s*$/m)
assert.match(policy, /^  default_prompt: "\$project-lifecycle"\r?$/m)
assert.ok(entry.includes('# Project Lifecycle ' + VERSION))
assert.ok(read(skill + '/scripts/context.mjs').length > 0)
const modes = ['init', 'adopt', 'develop', 'audit', 'upgrade', 'evolve']
const guides = ['README.md', 'README.en.md']
for (const mode of modes) {
  assert.ok(entry.includes('| ' + mode + ' |'), 'missing route ' + mode)
  for (const doc of guides)
    assert.ok(read(doc).includes('$project-lifecycle ' + mode), doc + ' lacks ' + mode)
}
for (const doc of guides) {
  assert.ok(read(doc).includes(VERSION), doc + ' lacks the current version')
  const natural = read(doc)
    .split('\n')
    .filter(
      (line) =>
        line.includes('$project-lifecycle ') &&
        !modes.some((m) => line.includes('$project-lifecycle ' + m)),
    )
  assert.ok(natural.length >= 6, doc + ' lacks natural-language examples')
}
const refs = skill + '/references'
let links = 0
for (const file of [
  ...guides,
  'CONTRIBUTING.md',
  'test/README.md',
  skill + '/SKILL.md',
  ...fs
    .readdirSync(path.join(repo, refs))
    .filter((name) => name.endsWith('.md'))
    .map((name) => refs + '/' + name),
]) {
  const doc = read(file)
  for (const [, href] of doc.matchAll(/\]\(([^)\n]+)\)/g)) {
    if (href.startsWith('https://')) continue
    const [local, anchor] = href.split('#')
    const dest = local ? path.join(path.dirname(file), local) : file
    assert.ok(
      !path.relative(repo, path.resolve(repo, dest)).startsWith('..') &&
        fs.existsSync(path.join(repo, dest)),
      file + ' → ' + href,
    )
    if (anchor) {
      const headings = [...read(dest).matchAll(/^#+ (.+)$/gm)].map(([, h]) =>
        h.trim().toLowerCase().replaceAll(' ', '-'),
      )
      assert.ok(headings.includes(anchor), file + ' → ' + href)
    }
    links++
  }
}
const acceptance = read(refs + '/acceptance.md').replaceAll('\r\n', '\n')
const section = '## 功能完整性'
const start = acceptance.indexOf(section)
const end = acceptance.indexOf('\n## ', start + section.length)
assert.ok(start >= 0 && end > start, 'missing functional review guidance')
const guidance = acceptance.slice(start, end).trim()
assert.match(guidance, /稳定版[\s\S]*起点[\s\S]*候选/)
for (const stack of ['node', 'js', 'ts', 'python', 'web']) {
  const files = templates(stack, 'sample')
  const rules = files['AGENTS.md']
  assert.match(rules, /探索.*复用.*验收/)
  assert.match(rules, /L2 至少 2 位独立只读子 Agent/)
  assert.match(rules, /L3 至少 3 位/)
  assert.ok(rules.includes('docs/CONTRACTS.md#功能完整性'))
  assert.ok(files['README.md'].includes('docs/CONTRACTS.md#功能完整性'))
  assert.equal(files['docs/CONTRACTS.md'].split(guidance).length, 2)
  for (const doc of ['AGENTS.md', 'docs/CONTRACTS.md']) {
    const [, href] = files[doc].match(/\[README\]\(([^)]+)\)/) || []
    assert.ok(href, doc)
    const target = new URL(href, 'file:///sample/' + doc)
    assert.equal(decodeURI(target.href), 'file:///sample/README.md#离线验收')
    assert.match(files['README.md'], /^## 离线验收$/m)
  }
  assert.ok(Buffer.byteLength(rules) <= 3072 && rules.trim().split('\n').length <= 80)
  const manifest = JSON.parse(files['scripts/manifest.json'])
  assert.equal(manifest.version, VERSION)
  assert.equal(manifest.stack, stack)
  for (const p of [...manifest.required, ...manifest.releaseRequired])
    assert.ok(files[p], stack + ' needs ' + p)
  const runner = stack === 'python' ? 'python -B scripts/lifecycle.py' : 'node scripts/lifecycle.mjs'
  for (const filename of ['README.md', '.github/workflows/ci.yml'])
    assert.ok(files[filename].includes(runner + ' check'), stack + ' ' + filename)
  for (const p of Object.keys(files))
    assert.ok(
      manifest.source.some((prefix) => p === prefix || p.startsWith(prefix + '/')),
      stack + ' unlisted ' + p,
    )
}
console.log('Skill metadata, six modes, ' + links + ' local links and five template inventories passed.')
