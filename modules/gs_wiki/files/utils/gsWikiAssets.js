import fs from 'node:fs/promises'
import path from 'node:path'
import fetch from 'node-fetch'
import { gitcodeFetch, wikiAssetBase } from './gsWikiClient.js'
import { cacheName, imageType, readCache, writeCache } from './gsWikiCache.js'
import { fileURLToPath } from 'node:url'

const metaRoot = fileURLToPath(new URL('../../miao-plugin/resources/meta-gs/', import.meta.url))
const weaponTypes = ['sword', 'claymore', 'polearm', 'bow', 'catalyst']
const safeName = name => typeof name === 'string' && name.length > 0 && !/[\/\\\u0000]/.test(name) && name !== '.' && name !== '..'
const original = 'https://static.nanoka.cc/assets/gi/'
const pending = new Map()
const embed = data => 'data:image/webp;base64,' + data.toString('base64')

async function localWeapon(name) {
  if (!safeName(name)) return ''
  for (const type of weaponTypes) {
    try {
      const data = await fs.readFile(path.join(metaRoot, 'weapon', type, name, 'gacha.webp'))
      if (imageType(data) === 'webp') return embed(data)
    } catch (error) {
      if (error.code !== 'ENOENT') globalThis.logger?.warn?.('[小火花图鉴] 已有素材读取失败', error.message)
    }
  }
  return ''
}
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
async function asset(url, revision) {
  const name = url.startsWith(wikiAssetBase) ? url.slice(wikiAssetBase.length).replace(/\?ref=main$/, '')
    : url.startsWith(original) ? url.slice(original.length) : ''
  if (!/^[a-zA-Z0-9_-]+\.webp$/.test(name)) return ''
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

// 分页后只下载当前页面会显示的素材。重复使用的突破材料合并请求。
export async function enrichWikiAssets(page, revision) {
  const refs = new Map()
  const add = (obj, key) => {
    const url = obj?.[key]
    if (!url || url.startsWith('data:')) return
    if (!refs.has(url)) refs.set(url, [])
    refs.get(url).push([obj, key])
  }
  if (page.layout === 'weapon') {
    const weapon = page.weaponOverview
    const local = await localWeapon(page.name)
    if (local) { weapon.art = local; weapon.artIsIcon = false }
    else add(weapon, 'art')
    for (const group of weapon.materialGroups) {
      for (const tier of group.tierIcons) add(tier, 'url')
    }
  } else if (page.layout === 'artifact') {
    for (const piece of page.artifactOverview.pieces) add(piece, 'url')
  } else {
    add(page, 'hero')
    for (const section of page.sections) for (const block of section.blocks) {
      if (block.type === 'image') add(block, 'url')
      if (block.type === 'materials') for (const mat of block.items) add(mat, 'url')
    }
  }
  let complete = true
  const queue = refs.entries()
  async function worker() {
    for (const [url, uses] of queue) {
      const data = await asset(url, revision)
      if (!data) complete = false
      for (const [obj, key] of uses) obj[key] = data
    }
  }
  await Promise.all(Array.from({length: Math.min(4, refs.size)}, worker))
  if (page.layout === 'weapon' && !page.weaponOverview.art) {
    page.weaponOverview.art = page.hero ? await asset(page.hero, revision) : ''
    page.weaponOverview.artIsIcon = true
  }
  return complete
}
