import fs from 'node:fs/promises'
import { cacheEpoch, cacheName, imageType, readCache, writeCache } from './srWikiCache.js'
import fetch from 'node-fetch'

const bundledIndex = new URL('../resources/sr_wiki/index.json', import.meta.url)
const resourceBase = 'https://api.gitcode.com/api/v5/repos/ccxhan/xhh-sr-wiki-assets/raw/'
export const wikiAssetBase = resourceBase + 'assets/hsr/'
const pending = new Map()
let indexPromise, refreshPromise, epoch, retryAfter = 0
const validVersion = value => typeof value === 'string' && /^\d+(?:\.\d+){1,3}(?:\+\d+)?$/.test(value)
const object = value => value && typeof value === 'object' && !Array.isArray(value)
export async function wikiRequest(route) {
  if (typeof route !== 'string' || !/^[a-zA-Z0-9_./+\-]+$/.test(route) || route.includes('..') || route.startsWith('/')) throw new Error('Invalid resource repository route')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)
  try {
    const target = new URL(route, resourceBase)
    target.searchParams.set('ref', 'main')
    const response = await fetch(target, { signal: controller.signal, size: 32 * 1024 * 1024 })
    if (!response.ok) throw new Error('resource repository HTTP ' + response.status + ': ' + route)
    const data = await response.json()
    if (!object(data)) throw new Error('Invalid resource repository JSON: ' + route)
    return data
  } finally { clearTimeout(timer) }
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
async function fetchImage(url) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000)
  try {
    const res = await fetch(url, { signal: controller.signal, size: 12 * 1024 * 1024 })
    if (!res.ok) { res.body?.destroy?.(); return null }
    const bytes = Buffer.from(await res.arrayBuffer())
    return imageType(bytes) === 'webp' ? bytes : null
  } catch { return null } finally { clearTimeout(timer) }
}
async function asset(name, revision) {
  if (!/^(?:lightconemaxfigures|relicfigures|itemfigures)\/[a-zA-Z0-9_-]+\.webp$/.test(name)) return ''
  const file = cacheName('asset', [revision, name], 'webp')
  if (pending.has(file)) return pending.get(file)
  const task = (async () => {
    const cached = await readCache(file)
    if (cached) return embed(cached)
    const bytes = await fetchImage(wikiAssetBase + name + '?ref=main') || await fetchImage(original + name)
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
