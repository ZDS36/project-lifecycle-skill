// Metadata only. Never load dependencies, execute a project or follow directory links.
import fs from 'node:fs'
import path from 'node:path'

export function discover(root) {
  const seen = new Set(),
    candidates = [],
    queue = [['', 0]]
  const applications = new Set()
  let inspected = 0,
    partial = false
  while (queue.length && !partial) {
    const [prefix, depth] = queue.shift()
    const dir = fs.opendirSync(path.join(root, prefix))
    try {
      for (let e; (e = dir.readSync());) {
        if (++inspected > 1600) {
          partial = true
          break
        }
        const n = e.name.toLowerCase()
        if (
          e.isSymbolicLink() ||
          n.startsWith('.') ||
          /^(node_modules|venv|__pycache__|dist|build|vendor|target|coverage|logs?|runtime|backups?|_archives|tmp|credentials.*|secrets.*|accounts?\.json|sessions?\.json|cookies?\.json)$/.test(
            n,
          )
        )
          continue
        const p = prefix + e.name
        if (e.isDirectory()) {
          if (depth < 4) queue.push([p + '/', depth + 1])
          else partial = true
        }
        if (!e.isFile()) continue
        if (['package.json', 'tsconfig.json', 'index.html', 'pyproject.toml'].includes(n))
          applications.add(prefix)
        if (
          (depth === 1 || (depth >= 2 && /^(apps|packages|services)\/[^/]+\/$/i.test(prefix))) &&
          !/^(src|lib|public|test|tests|scripts|docs|assets|static)\//i.test(prefix) &&
          /\.[cm]?[jt]sx?$/.test(n)
        )
          applications.add(prefix)
        if (n === 'package.json') seen.add('node')
        if (n === 'tsconfig.json' || /\.[cm]?tsx?$/.test(n)) seen.add('ts')
        if (/\.[cm]?jsx?$/.test(n)) seen.add('js')
        if (/\.py$|^(pyproject\.toml|requirements\.txt|pipfile)$/.test(n)) seen.add('python')
        if (n === 'index.html') seen.add('web')
        if (
          /^(go\.mod|cargo\.toml|pom\.xml|build\.gradle|gemfile|composer\.json)$|\.(go|rs|java|csproj)$/.test(
            n,
          )
        )
          seen.add('other')
        if (
          !/^(src|scripts|test|docs)\//i.test(p) &&
          !/^(package(-lock)?\.json|tsconfig\.json|pyproject\.toml|requirements\.txt|pnpm-lock\.yaml|uv\.lock|yarn\.lock|config\.example\.json)$/i.test(
            p,
          ) &&
          /\.(json5?|ya?ml|toml|ini|xml|csv|tsv|svg|gif|png|jpe?g|webp|woff2?|sql|txt|dat|wasm)$/i.test(
            n,
          )
        )
          candidates.push(p)
      }
    } finally {
      dir.closeSync()
    }
  }
  if (seen.has('ts')) seen.delete('node')
  if (seen.has('node') || seen.has('ts')) seen.delete('web')
  if (seen.has('node') || seen.has('ts') || seen.has('web')) seen.delete('js')
  const roots = [...applications].filter(
    (p) => !p || !/^(?:src|public|static|test|tests|docs|assets)\//i.test(p),
  )
  const stacks = [...seen].sort()
  return {
    stacks,
    roots: roots.sort().slice(0, 16),
    partial,
    resourceCandidates: candidates.sort().slice(0, 24),
    candidateCount: candidates.length,
  }
}
