import fs from 'node:fs/promises'
import { cacheEpoch, cacheName, readCache, writeCache } from './gsWikiCache.js'
import { config } from './pluginConfig.js'
import fetch from 'node-fetch'

const bundledIndex = new URL('../resources/gs_wiki/index.json', import.meta.url)
const resourceBase = 'https://api.gitcode.com/api/v5/repos/ccxhan/xhh-genshin-wiki-assets/raw/'
export const wikiAssetBase = resourceBase + 'assets/gi/'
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
        globalThis.logger?.warn?.('[小火花图鉴] GitCode 令牌鉴权失败（HTTP ' + result.status + '），改用匿名读取')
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
export const wikiSources = [
  { kind: 'weapon', category: '5', name: '武器', list: 'weapon.json', page: 'weapon' },
  { kind: 'artifact', category: '218', name: '圣遗物', list: 'artifact.json', page: 'artifact' },
  { kind: 'monster', category: '6', name: '敌人', list: 'monster.json', page: 'monster' },
  { kind: 'item', category: 'item', name: '背包', list: 'zh/item.json', all: 'zh/item_all.json', page: 'item' },
  { kind: 'furniture', category: 'furniture', name: '洞天', list: 'furniture.json', page: 'furniture' },
  { kind: 'suite', category: 'suite', name: '摆设套装', list: 'suite.json', page: 'furnituresuit', detail: 'suite' },
  { kind: 'gcg', category: 'gcg', name: '七圣召唤', list: 'gcg.json', page: 'gcg' },
  { kind: 'costume', category: 'costume', name: '奇域装扮', list: 'zh/beyond/costume.json', all: 'zh/beyond/costume_all.json', page: 'beyond' },
  { kind: 'costumesuit', category: 'costumesuit', name: '奇域套装', list: 'zh/beyond/costume_suit.json', all: 'zh/beyond/costume_suit_all.json', page: 'beyond/set' },
  { kind: 'beyonditem', category: 'beyonditem', name: '奇域背包', list: 'zh/beyond/item.json', all: 'zh/beyond/item_all.json', page: 'beyond/inventory' },
]
const validVersion = value => typeof value === 'string' && /^\d+(?:\.\d+){1,3}(?:\+\d+)?$/.test(value)
const object = value => value && typeof value === 'object' && !Array.isArray(value)
export function wikiImage(icon) {
  return typeof icon === 'string' && /^[A-Za-z0-9_\-]+$/.test(icon) ? wikiAssetBase + icon + '.webp?ref=main' : ''
}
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
  return index?.schema === 2 && index.source === 'nanoka' && validVersion(index.latest) && validVersion(index.live) && index.entries?.length && index.categories?.length
}
// 模块内置目录升级后不能被旧磁盘缓存覆盖；同修订保留已下载目录。
export function selectWikiIndex(bundled, saved) {
  const valid = [saved, bundled].filter(validIndex)
  if (!valid.length) throw new Error('Invalid bundled wiki index')
  const revision = value => Number.isFinite(value?.updatedAt) ? value.updatedAt : 0
  return valid.reduce((best, row) => revision(row) > revision(best) ? row : best)
}
export function refreshWikiIndex() {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    const remote = await wikiRequest('index.json')
    if (!validIndex(remote)) throw new Error('Invalid resource repository index')
    const index = { ...selectWikiIndex(await getWikiIndex(true), remote), resourceRepository: 'gitcode', repositoryFetchedAt: Date.now() }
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
      let bundled
      try { bundled = JSON.parse(await fs.readFile(bundledIndex, 'utf8')) }
      catch (error) { if (!validIndex(saved)) throw error }
      return selectWikiIndex(bundled, saved)
    })().catch(error => { indexPromise = null; throw error })
  }
  const index = await indexPromise
  if (localOnly || index.repositoryFetchedAt || Date.now() < retryAfter) return index
  try { return await refreshWikiIndex() }
  catch (error) {
    retryAfter = Date.now() + 60000
    globalThis.logger?.warn?.('[小火花图鉴] 目录暂不可用，使用内置索引', error.message)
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
    const data = await wikiRequest('gi/' + key)
    await writeCache(target, { source: 'gitcode', data })
    return data
  })().finally(() => pending.delete(target))
  pending.set(target, task)
  return task
}
export async function getWikiPage(id, index) {
  index ||= await getWikiIndex()
  const entry = index.entries.find(row => row.id === String(id))
  if (!entry) throw new Error('Unknown nanoka entry')
  const source = wikiSources.find(row => row.kind === entry.kind)
  if (!source || !/^\d+$/.test(entry.gameId) || !validVersion(entry.version)) throw new Error('Invalid nanoka entry')
  const load = file => versionFile(entry.version, file, index.updatedAt)
  let data
  if (source.all) data = (await load(source.all))[entry.gameId]
  else data = await load('zh/' + (source.detail || source.kind) + '/' + entry.gameId + '.json')
  if (!object(data)) throw new Error('nanoka detail unavailable: ' + entry.id)
  let items = {}
  if (['weapon', 'monster', 'furniture', 'suite'].includes(entry.kind) && !entry.skin) items = await load('zh/item_all.json')
  if (entry.kind === 'suite') {
    items = { ...items }
    for (const row of index.entries.filter(row => row.kind === 'furniture')) items[row.gameId] = { name: row.name, icon: row.raw.icon }
  }
  const artifacts = {}
  if (entry.kind === 'monster') {
    for (const row of index.entries.filter(row => row.kind === 'artifact')) artifacts[row.gameId] = row.name
  }
  const references = {}
  if (entry.kind === 'gcg') {
    for (const row of index.entries.filter(row => row.kind === 'gcg')) references['A' + row.gameId] = row.name
    for (const [prefix, file] of [['K', 'keyword'], ['C', 'card'], ['S', 'skill']]) {
      const values = await load('zh/gcg/' + file + '.json')
      for (const [id, row] of Object.entries(values)) if (row.name) references[prefix + id] = row.name
    }
  }
  return { source: 'nanoka', id: entry.id, name: entry.name, entry, data, items, artifacts, references }
}
