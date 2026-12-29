// A local hint for the agent. Never infer authorization from directory contents.
import fs from 'node:fs'
import path from 'node:path'
import { VERSION, validLock } from './templates.mjs'

function stat(file) {
  try {
    const info = fs.lstatSync(file)
    if (info.isSymbolicLink()) throw new Error('linked input')
    return info
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}
function context(args) {
  if (args.length !== 1 || !path.isAbsolute(args[0])) throw new Error('expected absolute path')
  if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(args[0])) throw new Error('expected drive path')
  const root = path.resolve(args[0])
  for (let p = root; ; p = path.dirname(p)) {
    if (!stat(p)?.isDirectory()) throw new Error('missing or invalid directory')
    if (path.dirname(p) === p) break
  }
  const dir = fs.opendirSync(root)
  try {
    if (!dir.readSync()) return { state: 'empty' }
  } finally {
    dir.closeSync()
  }
  const scripts = path.join(root, 'scripts')
  const parent = stat(scripts)
  if (!parent) return { state: 'unmanaged' }
  if (!parent.isDirectory()) throw new Error('unexpected scripts entry')
  const lock = path.join(scripts, 'lifecycle.lock.json')
  const info = stat(lock)
  if (!info) return { state: 'unmanaged' }
  if (!info.isFile() || info.nlink !== 1 || info.size > 256 * 1024) throw new Error('unsafe lock')
  const saved = JSON.parse(fs.readFileSync(lock, 'utf8'))
  if (!validLock(saved)) throw new Error('unrecognized lock')
  const { version, stack } = saved
  const order = VERSION.localeCompare(version, 'en', { numeric: true })
  return {
    state: 'managed',
    stack,
    version,
    template: order > 0 ? 'available' : order < 0 ? 'project-newer' : 'current',
  }
}
try {
  console.log(JSON.stringify({ localVersion: VERSION, ...context(process.argv.slice(2)) }))
} catch {
  console.log(JSON.stringify({ localVersion: VERSION, state: 'unknown' }))
  process.exitCode = 2
}
