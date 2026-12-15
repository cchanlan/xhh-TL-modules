import fs from 'node:fs/promises'
import { cacheEpoch, cacheName, imageType, readCache, writeCache } from './srWikiCache.js'
import { config } from './pluginConfig.js'
import fetch from 'node-fetch'

const bundledIndex = new URL('../resources/sr_wiki/index.json', import.meta.url)
const resourceBase = 'https://api.gitcode.com/api/v5/repos/ccxhan/xhh-sr-wiki-assets/raw/'
export const wikiAssetBase = resourceBase + 'assets/hsr/'
const pending = new Map()
let indexPromise, refreshPromise, epoch, retryAfter = 0
let rateGate = 0
let tokenWarned = false
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
function gitcodeToken() {
  const raw = String(config().gitcode_token || process.env.XHH_GITCODE_TOKEN || '').trim()
  return /^[\x21-\x7e]+$/.test(raw) ? raw : ''
}
function retryDelay(header, attempt) {
  const fallback = Math.min(1000 * attempt, 8000)
  if (!header) return fallback
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 20000)
  const when = Date.parse(header)
  return Number.isFinite(when) ? Math.min(Math.max(0, when - Date.now()), 20000) : fallback
}
async function rawFetch(target, headers, timeout, size) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout)
  try {
    const res = await fetch(target, { headers, signal: controller.signal, size })
    if (!res.ok) {
      const retryAfter = res.headers.get('retry-after')
      res.body?.destroy?.()
      return { ok: false, status: res.status, retryAfter }
    }
    return { ok: true, status: res.status, buffer: Buffer.from(await res.arrayBuffer()) }
  } finally { clearTimeout(timer) }
}
// GitCode 统一出口：可选只读令牌、鉴权失败自动退回匿名、429 按 Retry-After 退避并共享冷却。
export async function gitcodeFetch(target, { timeout = 25000, size, attempts = 3 } = {}) {
  const token = gitcodeToken()
  let authed = Boolean(token)
  for (let attempt = 1; ; attempt++) {
    const wait = rateGate - Date.now()
    if (wait > 0) await sleep(wait)
    const result = await rawFetch(target, authed ? { Authorization: 'Bearer ' + token } : {}, timeout, size)
    if (result.ok) return result
    if (authed && (result.status === 401 || result.status === 403)) {
      authed = false
      if (!tokenWarned) {
        tokenWarned = true
        globalThis.logger?.warn?.('[小火花星铁图鉴] GitCode 令牌鉴权失败（HTTP ' + result.status + '），改用匿名读取')
      }
      attempt--
      continue
    }
    if (result.status === 429) {
      const delay = retryDelay(result.retryAfter, attempt)
      rateGate = Math.max(rateGate, Date.now() + delay)
      if (attempt < attempts) { await sleep(delay); continue }
    }
    return result
  }
}
const validVersion = value => typeof value === 'string' && /^\d+(?:\.\d+){1,3}(?:\+\d+)?$/.test(value)
const object = value => value && typeof value === 'object' && !Array.isArray(value)
export async function wikiRequest(route) {
  if (typeof route !== 'string' || !/^[a-zA-Z0-9_./+\-]+$/.test(route) || route.includes('..') || route.startsWith('/')) throw new Error('Invalid resource repository route')
  const target = new URL(route, resourceBase)
  target.searchParams.set('ref', 'main')
  const result = await gitcodeFetch(target.toString(), { timeout: 25000, size: 32 * 1024 * 1024 })
  if (!result.ok) throw new Error('resource repository HTTP ' + result.status + ': ' + route)
  let data
  try { data = JSON.parse(result.buffer.toString('utf8')) } catch { throw new Error('Invalid resource repository JSON: ' + route) }
  if (!object(data)) throw new Error('Invalid resource repository JSON: ' + route)
  return data
}
function validIndex(index) {
  return index?.game === 'hsr' && index.schema === 2 && index.source === 'nanoka' && validVersion(index.latest) && validVersion(index.live) && Array.isArray(index.entries) && index.entries.length && Array.isArray(index.categories) && index.categories.length &&
    index.entries.every(row => object(row) && typeof row.name === 'string' && /^(lightcone|relicset|item)$/.test(row.kind) && /^\d+$/.test(row.gameId) && row.id === `${row.kind}-${row.gameId}` && validVersion(row.version))
}
export function refreshWikiIndex() {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    const index = await wikiRequest('index.json')
    if (!validIndex(index)) throw new Error('Invalid resource repository index')
    index.resourceRepository = 'gitcode'
    index.repositoryFetchedAt = Date.now()
    await writeCache('xhh-index.json', index)
    epoch = cacheEpoch()
    retryAfter = 0
    indexPromise = Promise.resolve(index)
    return index
  })().finally(() => { refreshPromise = null })
  return refreshPromise
}
// 短指令先查本地，只有确认是图鉴查询才需要联网。
export async function getWikiIndex(localOnly = false) {
  if (!indexPromise || epoch !== cacheEpoch()) {
    epoch = cacheEpoch()
    retryAfter = 0
    indexPromise = (async () => {
      const saved = await readCache('xhh-index.json')
      if (validIndex(saved)) return saved
      const bundled = JSON.parse(await fs.readFile(bundledIndex, 'utf8'))
      if (!validIndex(bundled)) throw new Error('Invalid bundled wiki index')
      return bundled
    })().catch(error => { indexPromise = null; throw error })
  }
  const index = await indexPromise
  if (localOnly || index.repositoryFetchedAt || Date.now() < retryAfter) return index
  try { return await refreshWikiIndex() }
  catch (error) {
    retryAfter = Date.now() + 60000
    globalThis.logger?.warn?.('[小火花星铁图鉴] 目录暂不可用，使用内置索引', error.message)
    return index
  }
}

async function versionFile(version, file, revision) {
  const key = version + '/' + file
  const target = cacheName('field', [revision, key], 'json')
  if (pending.has(target)) return pending.get(target)
  const task = (async () => {
    const cached = await readCache(target)
    if (object(cached?.data) && cached.source === 'gitcode') return cached.data
    const data = await wikiRequest('hsr/' + key)
    await writeCache(target, { source: 'gitcode', data })
    return data
  })().finally(() => pending.delete(target))
  pending.set(target, task)
  return task
}

export async function getWikiPage(entry, index) {
  const data = await versionFile(entry.version, `zh/${entry.kind}/${entry.gameId}.json`, index.updatedAt)
  return { entry, data, index }
}
const original = 'https://static.nanoka.cc/assets/hsr/'
const embed = data => 'data:image/webp;base64,' + data.toString('base64')
async function fetchImage(url, gitcode = false) {
  try {
    if (gitcode) {
      const res = await gitcodeFetch(url, { timeout: 10000, size: 12 * 1024 * 1024, attempts: 2 })
      return res.ok && imageType(res.buffer) === 'webp' ? res.buffer : null
    }
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000)
    try {
      const res = await fetch(url, { signal: controller.signal, size: 12 * 1024 * 1024 })
      if (!res.ok) { res.body?.destroy?.(); return null }
      const bytes = Buffer.from(await res.arrayBuffer())
      return imageType(bytes) === 'webp' ? bytes : null
    } finally { clearTimeout(timer) }
  } catch { return null }
}
async function asset(name, revision) {
  if (!/^(?:lightconemaxfigures|relicfigures|itemfigures)\/[a-zA-Z0-9_-]+\.webp$/.test(name)) return ''
  const file = cacheName('asset', [revision, name], 'webp')
  if (pending.has(file)) return pending.get(file)
  const task = (async () => {
    const cached = await readCache(file)
    if (cached) return embed(cached)
    const bytes = await fetchImage(wikiAssetBase + name + '?ref=main', true) || await fetchImage(original + name)
    if (!bytes) return ''
    await writeCache(file, bytes)
    return embed(bytes)
  })().finally(() => pending.delete(file))
  pending.set(file, task)
  return task
}

export async function enrichWikiAssets(page, revision) {
  // 只加载本页需要的图。不同晋阶等级会用到同一物品，按路径合并。
  const costs = page.sections.flatMap(section => (section.steps || []).flatMap(step => step.costs))
  const images = [page, ...page.parts, page.credits, ...(page.materials || []), ...costs].filter(row => row?.image)
  const unique = new Map(images.map(row => [row.image, '']))
  const queue = [...unique.keys()]
  async function worker() {
    while (queue.length) {
      const name = queue.shift()
      unique.set(name, await asset(name, revision))
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
  for (const row of images) row.image = unique.get(row.image)
  return images.every(row => row.image)
}
