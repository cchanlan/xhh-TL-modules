import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

// 每套 Bot 独立保存公开资料，不使用聊天账号、群号或用户输入作为路径。
const temp = path.resolve('temp')
const root = path.join(temp, 'xttj')
const owned = /^xhh-(?:index\.json|(?:field-[a-f0-9]{64}\.json|asset-[a-f0-9]{64}\.webp|page-[a-f0-9]{64}\.(?:jpeg|png|webp)))$/
const symbol = Symbol.for('xhh-TL.srWikiCache.v1')
const state = globalThis[symbol] ??= { readers: 0, clearing: null, epoch: 0 }
export const cacheEpoch = () => state.epoch
export function cacheName(type, keys, ext) {
  const hash = createHash('sha256').update(JSON.stringify(keys)).digest('hex')
  return `xhh-${type}-${hash}.${ext}`
}

// 锅巴与机器人可能分别加载模块，共用清理状态，避免清理后被正在下载的旧内容回填。
export async function withWikiCache(fn) {
  while (state.clearing) await state.clearing.catch(() => {})
  state.readers++
  try { return await fn() } finally { state.readers-- }
}
async function directory(create) {
  for (const dir of [temp, root]) {
    if (create) {
      try { await fs.mkdir(dir) } catch (err) { if (err.code !== 'EEXIST') throw err }
    }
    const stat = await fs.lstat(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('图鉴缓存路径不是普通目录')
  }
}
const warn = err => globalThis.logger?.warn?.('[小火花星铁图鉴] 缓存读写失败', err.message)
export async function readCache(name) {
  if (!owned.test(name)) return null
  try {
    await directory(false)
    const file = path.join(root, name)
    const st = await fs.lstat(file)
    if (!st.isFile() || st.size > 48 * 1024 * 1024) return null
    const bytes = await fs.readFile(file)
    if (name.endsWith('.json')) return JSON.parse(bytes.toString('utf8'))
    return imageType(bytes) ? bytes : null
  } catch (err) { if (err.code !== 'ENOENT') warn(err); return null }
}
export function imageType(data) {
  if (!Buffer.isBuffer(data) || data.length < 16) return ''
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' && data.readUInt32LE(4) + 8 === data.length) return 'webp'
  if (data.readUInt32BE(0) === 0x89504e47 && data.toString('ascii', data.length - 8, data.length - 4) === 'IEND') return 'png'
  if (data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9) return 'jpeg'
  return ''
}
export async function writeCache(name, data) {
  if (!owned.test(name)) return false
  const target = path.join(root, name)
  const tmp = target + '.' + randomUUID() + '.tmp'
  let created = false
  try {
    await directory(true)
    const handle = await fs.open(tmp, 'wx', 0o600)
    created = true
    try { await handle.writeFile(Buffer.isBuffer(data) ? data : JSON.stringify(data)) } finally { await handle.close() }
    await fs.rename(tmp, target)
    return true
  } catch (err) {
    if (created) await fs.unlink(tmp).catch(() => {})
    warn(err)
    return false
  }
}
export async function clearWikiCache() {
  if (state.readers || state.clearing) return { busy: true }
  state.clearing = (async () => {
    const result = { removed: 0, bytes: 0, failed: 0 }
    state.epoch++
    try { await directory(false) } catch (err) { if (err.code === 'ENOENT') return result; throw err }
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      if (!entry.isFile() || !owned.test(entry.name)) continue
      const file = path.join(root, entry.name)
      try {
        const st = await fs.lstat(file)
        if (!st.isFile()) continue
        await fs.unlink(file)
        result.removed++
        result.bytes += st.size
      } catch (err) { if (err.code !== 'ENOENT') { warn(err); result.failed++ } }
    }
    return result
  })()
  try { return await state.clearing } finally { state.clearing = null }
}
