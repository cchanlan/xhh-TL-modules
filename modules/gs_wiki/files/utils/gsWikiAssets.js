import fs from 'node:fs/promises'
import path from 'node:path'
import fetch from 'node-fetch'
import { wikiAssetBase } from './gsWikiClient.js'
import { fileURLToPath } from 'node:url'

const metaRoot = fileURLToPath(new URL('../../miao-plugin/resources/meta-gs/', import.meta.url))
const weaponTypes = ['sword', 'claymore', 'polearm', 'bow', 'catalyst']
const safeName = name => typeof name === 'string' && name.length > 0 && !/[\/\\\u0000]/.test(name) && name !== '.' && name !== '..'
async function image(file) {
  try {
    const data = await fs.readFile(file)
    return 'data:image/webp;base64,' + data.toString('base64')
  } catch (error) {
    if (error.code !== 'ENOENT') globalThis.logger?.warn?.('[小火花图鉴] 已有素材读取失败', error.message)
    return ''
  }
}

const remoteImages = new Map()
async function hasRemoteImage(url) {
  const cached = remoteImages.get(url)
  if (cached && cached.expires > Date.now()) return cached.promise
  const promise = (async () => {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 6000)
    try { const response = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-15' }, signal: controller.signal }); const type = response.headers.get('content-type') || ''; const ok = response.ok && /^(?:image\/|application\/octet-stream)/i.test(type); response.body?.destroy?.(); return ok }
    catch { return false }
    finally { clearTimeout(timer) }
  })()
  if (remoteImages.size >= 512) remoteImages.delete(remoteImages.keys().next().value)
  remoteImages.set(url, { expires: Date.now() + 3600000, promise })
  return promise
}
export async function enrichWikiAssets(view) {
  if (!safeName(view.name)) return view
  if (view.weaponOverview) {
    for (const type of weaponTypes) {
      const art = await image(path.join(metaRoot, 'weapon', type, view.name, 'gacha.webp'))
      if (art) { view.weaponOverview.art = art; view.weaponOverview.artIsIcon = false; view.weaponOverview.artLabel = ''; break }
    }
  }
  const art = view.weaponOverview?.art
  if (art?.startsWith(wikiAssetBase) && art !== view.hero && !(await hasRemoteImage(art))) {
    view.weaponOverview.art = view.hero
    view.weaponOverview.artIsIcon = true
  } else if (view.weaponOverview) {
    view.weaponOverview.artIsIcon = view.weaponOverview.art === view.hero
  }
  return view
}
