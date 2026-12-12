import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fetch from 'node-fetch'

const root = fileURLToPath(new URL('../data/gs-wiki/nanoka/', import.meta.url))
const resourceBase = 'https://api.gitcode.com/api/v5/repos/ccxhan/xhh-genshin-wiki-assets/raw/'
export const wikiAssetBase = resourceBase + 'assets/gi/'
const pending = new Map()
let indexPromise, refreshPromise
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
async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid + '.tmp'
  await fs.writeFile(tmp, JSON.stringify(data))
  await fs.rename(tmp, file)
}
async function readJson(file) { try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') globalThis.logger?.warn?.('[小火花图鉴] 缓存读取失败', error.message); return null } }
function validIndex(index) {
  return index?.schema === 2 && index.source === 'nanoka' && validVersion(index.latest) && validVersion(index.live) && index.entries?.length && index.categories?.length
}
export function refreshWikiIndex() {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    const index = await wikiRequest('index.json')
    if (!validIndex(index)) throw new Error('Invalid resource repository index')
    index.resourceRepository = 'gitcode'
    index.repositoryFetchedAt = Date.now()
    await writeJson(path.join(root, 'index.json'), index)
    indexPromise = Promise.resolve(index)
    return index
  })().finally(() => { refreshPromise = null })
  return refreshPromise
}
export function getWikiIndex() {
  if (!indexPromise) indexPromise = (async () => {
    let cachedIndex = null
    for (const file of [path.join(root, 'index.json'), fileURLToPath(new URL('../resources/gs_wiki/index.json', import.meta.url))]) {
      const index = await readJson(file)
      if (!validIndex(index)) continue
      cachedIndex ||= index
      if (file === path.join(root, 'index.json') && index.resourceRepository === 'gitcode' && index.repositoryFetchedAt > Date.now() - 86400000) {
        return index
      }
    }
    try { return await refreshWikiIndex() }
    catch (error) {
      if (cachedIndex) {
        globalThis.logger?.warn?.('[小火花图鉴] GitCode 资源库暂不可用，使用本地索引', error.message)
        return cachedIndex
      }
      throw error
    }
  })().catch(error => { indexPromise = null; throw error })
  return indexPromise
}
async function versionFile(version, file) {
  const key = version + '/' + file
  if (pending.has(key)) return pending.get(key)
  const task = (async () => {
    const target = path.join(root, 'fields', key)
    const cached = await readJson(target)
    if (cached?.source === 'gitcode' && cached.savedAt > Date.now() - 86400000 && object(cached.data)) return cached.data
    try {
      const data = await wikiRequest('gi/' + key)
      await writeJson(target, { savedAt: Date.now(), source: 'gitcode', data })
      return data
    } catch (error) {
      if (object(cached?.data)) { globalThis.logger?.warn?.('[小火花图鉴] GitCode 资料获取失败，使用已存字段', error.message); return cached.data }
      throw error
    }
  })().finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}
export async function getWikiPage(id) {
  const index = await getWikiIndex()
  const entry = index.entries.find(row => row.id === String(id))
  if (!entry) throw new Error('Unknown nanoka entry')
  const source = wikiSources.find(row => row.kind === entry.kind)
  if (!source || !/^\d+$/.test(entry.gameId) || !validVersion(entry.version)) throw new Error('Invalid nanoka entry')
  let data
  if (source.all) data = (await versionFile(entry.version, source.all))[entry.gameId]
  else data = await versionFile(entry.version, 'zh/' + (source.detail || source.kind) + '/' + entry.gameId + '.json')
  if (!object(data)) throw new Error('nanoka detail unavailable: ' + entry.id)
  let items = {}
  if (['weapon', 'monster', 'furniture', 'suite'].includes(entry.kind) && !entry.skin) items = await versionFile(entry.version, 'zh/item_all.json')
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
      const values = await versionFile(entry.version, 'zh/gcg/' + file + '.json')
      for (const [id, row] of Object.entries(values)) if (row.name) references[prefix + id] = row.name
    }
  }
  return { source: 'nanoka', id: entry.id, name: entry.name, entry, data, items, artifacts, references }
}
