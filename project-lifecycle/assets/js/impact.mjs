// Dependency edges are declared by the project. Text matches are not proof of coverage.
import fs from 'node:fs'
import path from 'node:path'
import { config, fail, rel, root, checked } from './files.mjs'

// Never merge case-distinct files. Require the spelling recorded by the directory.
export function validatePaths(inventory) {
  const names = new Map()
  const entries = new Set()
  for (const t of [...config.tests, ...config.special]) {
    entries.add(t.file)
    for (const p of t.inputs || []) entries.add(p)
  }
  for (const r of config.map) {
    entries.add(r.file)
    entries.add(r.test)
    for (const p of r.related || []) entries.add(p)
  }
  for (const p of entries) {
    if (inventory) {
      if (!Object.hasOwn(inventory, p)) fail('unlisted or mismatched path: ' + p)
      continue
    }
    checked(root, p)
    let dir = root
    for (const part of rel(p).split('/')) {
      if (!names.has(dir)) names.set(dir, new Set(fs.readdirSync(dir)))
      if (!names.get(dir).has(part)) fail('path case mismatch: ' + p)
      dir = path.join(dir, part)
    }
  }
}
export function impact(paths, cfg = config) {
  const dependencies = new Map(),
    users = new Map(),
    tests = new Map()
  function add(map, k, v) {
    if (!map.has(k)) map.set(k, new Set())
    map.get(k).add(v)
  }
  function edge(file, input) {
    add(dependencies, file, input)
    add(users, input, file)
  }
  for (const t of [...cfg.tests, ...cfg.special]) {
    tests.set(t.file, t.id)
    for (const input of t.inputs || []) edge(t.file, input)
  }
  for (const row of cfg.map) {
    edge(row.test, row.file)
    for (const input of row.related || []) edge(row.file, input)
  }
  function walk(graph, roots) {
    const reached = new Set(roots)
    for (const p of reached) for (const next of graph.get(p) || []) reached.add(next)
    return reached
  }
  // Report spelling variants without silently merging distinct files on case-sensitive volumes.
  const lower = new Set(paths.map((p) => p.toLowerCase()))
  const starting = new Set(paths)
  const variants = [...new Set([...users.keys(), ...tests.keys()])].filter(
    (p) => !starting.has(p) && lower.has(p.toLowerCase()),
  )
  const affected = walk(users, paths)
  const modules = [...affected]
    .filter((p) => tests.has(p))
    .map((p) => tests.get(p))
    .sort()
  const covered = walk(dependencies, tests.keys())
  const unresolved = paths.filter(
    (p) =>
      !covered.has(p) &&
      p !== 'scripts/manifest.json' &&
      !/^(?:docs\/.*\.md|AGENTS\.md|README\.md)$/.test(p),
  )
  return {
    paths,
    caseVariants: variants.sort(),
    modules,
    inputs: [...walk(dependencies, paths)].filter((p) => !starting.has(p)).sort(),
    consumers: [...affected].filter((p) => !starting.has(p)).sort(),
    unresolved,
    dynamic: 'unconfirmed',
  }
}
export function requireCoverage(paths, verified, previous) {
  validatePaths()
  const { modules, unresolved } = impact(paths)
  if (unresolved.length) fail('register map or inputs for ' + unresolved.join(', '))
  if (previous) modules.push(...impact(paths, previous).modules)
  if (!modules.length && paths.length) fail('no mapped test for changed files; check scope')
  const missing = [...new Set(modules)].filter((m) => !verified.has(m))
  if (missing.length) fail('missing affected tests: ' + missing.join(', '))
}
export function businessTests() {
  const ids = config.business ?? []
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) fail('expected unique business test ids')
  const suites = [...config.tests, ...config.special]
  for (const id of ids) {
    const t = suites.find((t) => t.id === id)
    if (
      !t ||
      ['demo', 'guard', 'roundtrip'].includes(id) ||
      ['test/demo.test.mjs', 'test/repo-guard.test.mjs', 'test/journey.mjs'].includes(t.file)
    )
      fail('register a non-example business test')
  }
  return ids
}
export function query(p) {
  return impact([rel(p)])
}
