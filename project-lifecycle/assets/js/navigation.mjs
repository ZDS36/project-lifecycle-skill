import {validatePaths} from './impact.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { root, config, gather, fail, checked, hash, included } from './files.mjs'

const content = (p) => fs.readFileSync(checked(root, p), 'utf8')
function budget(s, lines, bytes) {
  return s.trimEnd().split('\n').length <= lines && Buffer.byteLength(s) <= bytes
}
// Index declarations once per file and discard the cache after this sync.
function indexFile(file) {
  const entries = new Map()
  const declaration =
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|let|const|var)\s+([A-Za-z_$][\w$]*)/
  content(file)
    .split('\n')
    .forEach((line, index) => {
      const name = declaration.exec(line)?.[1]
      if (name) entries.set(name, entries.has(name) ? null : index + 1)
    })
  return entries
}
function locate(item, cache) {
  const { file, symbol, test, topic } = item
  checked(root, test)
  if (!cache.has(file)) cache.set(file, indexFile(file))
  const line = cache.get(file).get(symbol)
  if (!line) fail('ambiguous or absent: ' + symbol)
  const related = (item.related || []).map((p) => {
    checked(root, p)
    return p
  })
  return (
    '- ' +
    topic +
    ' → ' +
    file +
    ':' +
    line +
    ' #' +
    symbol +
    ' → ' +
    test +
    (related.length ? ' → ' + related.join(', ') : '')
  )
}
export function sync(check = true) {
  const cache = new Map()
  const rows = config.map.map((item) => locate(item, cache))
  if (!rows.length) fail('empty map')
  const pages = { 'docs/MAP.md': rows }
  if (!budget(rows.join('\n'), 150, 12000) || fs.existsSync(path.join(root, 'docs/ai/modules/part-1.md'))) {
    pages['docs/MAP.md'] = []
    for (let i = 0; i < rows.length; i += 35) {
      const p = 'docs/ai/modules/part-' + (1 + i / 35) + '.md'
      pages[p] = rows.slice(i, i + 35)
      pages['docs/MAP.md'].push(
        '- ' +
          config.map[i].topic +
          ' … ' +
          config.map[Math.min(i + 34, rows.length - 1)].topic +
          ' → ' +
          p,
      )
    }
  }
  // Retire only generated rows on surplus pages. Preserve files and authored notes.
  const active = Object.keys(pages).length
  const folder = path.join(root, 'docs/ai/modules')
  if (active > 1) {
    for (let d = folder; d !== root; d = path.dirname(d))
      if (fs.existsSync(d) && fs.lstatSync(d).isSymbolicLink()) fail('linked docs')
    if (fs.existsSync(folder))
      for (const name of fs.readdirSync(folder)) {
        if (!/^part-[1-9]\d*\.md$/.test(name)) continue
        const p = 'docs/ai/modules/' + name
        if (!Object.hasOwn(pages, p) && content(p).includes('<!-- lifecycle:map -->')) pages[p] = []
      }
  }
  for (const [p, ls] of Object.entries(pages)) {
    const f = path.join(root, p)
    let old
    for (let d = path.dirname(f); d !== root; d = path.dirname(d))
      if (fs.existsSync(d) && fs.lstatSync(d).isSymbolicLink()) fail('linked docs')
    if (fs.existsSync(f)) old = content(p)
    const start = '<!-- lifecycle:map -->',
      end = '<!-- /lifecycle:map -->'
    const text =
      old ?? '# ' + (p === 'docs/MAP.md' ? '项目导航' : '模块索引') + '\n\n' + start + '\n' + end + '\n'
    if (
      text.split(start).length !== 2 ||
      text.split(end).length !== 2 ||
      text.indexOf(end) < text.indexOf(start)
    )
      fail('unmanaged map')
    const next = text.split(start)[0] + start + '\n' + ls.join('\n') + '\n' + end + text.split(end)[1]
    if (!budget(next, 180, 14336)) fail('map budget: ' + p)
    if (old !== next) {
      if (check) fail('stale map: ' + p)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, next, { flag: old === undefined ? 'wx' : 'w' })
    }
  }
  return { pages: active, entries: rows.length }
}
export function refs(term) {
  if (!term || term.length < 2) fail('expected symbol')
  const found = []
  for (const p of Object.keys(gather()))
    if (/\.[cm]?[jt]sx?$/.test(p) && !p.startsWith('scripts/')) {
      content(p)
        .split('\n')
        .forEach((line, i) => {
          if (line.includes(term)) found.push(p + ':' + (i + 1))
        })
    }
  return { textMatches: found.slice(0, 60), count: found.length, dynamic: 'unconfirmed' }
}
export function guard() {
  const files = gather(),
    a = content('AGENTS.md'),
    c = content('docs/CONTRACTS.md'),
    r = content('README.md')
  validatePaths(files)
  if (!budget(a, 80, 3072) || a.split('\n').some((s) => [...s].length > 280)) fail('entry budget')
  for (const marker of config.anchors) if (!a.includes(marker)) fail('missing anchor: ' + marker)
  for (const [text, dir] of [[a, ''], [c, 'docs/']]) {
    if (
      !text.includes('README.md') ||
      /(?:node|python3?|npm|pnpm|yarn|pytest)\s+(?:run\s+)?(?:scripts\/|test|check|verify|bench)/i.test(
        text,
      )
    )
      fail('command routing')
    for (const [, href] of text.matchAll(/\]\(([^#)\s]+)/g)) {
      // Only docs/ can step up once. Keep all other components subject to checked().
      checked(root, dir && href.startsWith('../') ? href.slice(3) : dir + href.replace(/^\.\//, ''))
    }
  }
  if (!r.includes('离线验收') || !r.includes('scripts/lifecycle.mjs check')) fail('missing check')
  const patterns = content('.gitignore').split(/\r?\n/)
  if (config.exclude.some((x) => !patterns.includes(x))) fail('ignore coverage')
  const warnings = []
  for (const p of Object.keys(files)) {
    if (/^(src|lib|app)\/.*\.[cm]?[jt]sx?$/.test(p)) {
      const ls = content(p).trimEnd().split('\n')
      if (ls.length > 600 || ls.some((s) => s.length > 400)) warnings.push(p)
    }
  }
  return { ...sync(), warnings }
}
export function git() {
  const r = spawnSync('git', ['--no-optional-locks', 'ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) fail('git unavailable')
  const names = new Set(r.stdout.split('\0').filter(Boolean))
  if ([...names].some((p) => !included(p)) || Object.keys(gather()).some((p) => !names.has(p)))
    fail('index mismatch')
  return { tracked: names.size }
}
