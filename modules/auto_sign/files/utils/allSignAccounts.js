/** 全量签到仅枚举存活绑定，再向米游社查询该 CK 实际拥有的角色。 */
import fs from 'node:fs'
import path from 'node:path'
import fetch from 'node-fetch'
import { queryAll } from './sqlite.js'
import { getStokenDirs } from './pluginConfig.js'
import { signCookieFor, retrySignCookie } from './signCookieLifecycle.js'

const BIZ = { hk4e_cn: 'gs', hkrpg_cn: 'sr', nap_cn: 'zzz', hyg_cn: 'hyg', bh3_cn: 'bh3' }
export async function getAllSignOwners() {
  const ids = new Set()
  const database = path.join(process.cwd(), 'data/db/data.db')
  if (fs.existsSync(database)) {
    const rows = await queryAll(database, 'SELECT id FROM Users')
    if (!Array.isArray(rows)) throw new Error('无法读取账号数据库')
    for (const row of rows) if (row.id) ids.add(String(row.id))
  }
  for (const dir of getStokenDirs()) {
    if (!fs.existsSync(dir)) continue
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (file.isFile() && /^[^/\\]+\.yaml$/.test(file.name)) ids.add(file.name.slice(0, -5))
    }
  }
  return [...ids].sort()
}

export async function discoverSignAccounts(user, { e, qq, seen = new Set(), current = () => true } = {}) {
  const games = { gs: [], sr: [], zzz: [], hyg: [], bh3: [] }, errors = []
  const expiredQqs = new Set()
  for (const [ltuid, mys] of Object.entries(user.mysUsers || {})) {
    if (!current()) break
    if (mys?.type === 'hoyolab' || seen.has(String(ltuid))) continue
    const sourceGame = ['gs', 'sr', 'zzz'].find(g => mys?.uids?.[g]?.length)
    const sourceUid = sourceGame ? String(mys.uids[sourceGame][0]) : ''
    let ck = signCookieFor(user, ltuid)
    if (!ck) {
      if (mys?.ck && /cookie_token(?:_v2)?=/.test(mys.ck)) errors.push('登录凭据与绑定账号不一致')
      continue
    }
    try {
      const owner = /(?:^|;\s*)(?:account_id|ltuid)(?:_v2)?=([^;]+)/.exec(ck)?.[1]
      if (!owner || owner !== String(ltuid)) { errors.push('登录凭据与绑定账号不一致'); continue }
      const read = cookie => fetch('https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie', {
        headers: { Cookie: cookie, Referer: 'https://act.mihoyo.com/' }, signal: AbortSignal.timeout(12000),
      }).then(r => { if (!r.ok) throw new Error('角色接口请求失败'); return r.json() })
      if (!current()) break
      let res = await read(ck)
      if (current()) res = await retrySignCookie(res, { e, qq, uid: sourceUid, game: sourceGame, cookie: ck, retry: read, onSuccess: value => { ck = value } })
      if (res?._xhhCkDeleted) expiredQqs.add(String(qq))
      if (Number(res?.retcode) !== 0 || !Array.isArray(res?.data?.list)) { errors.push('角色查询失败，请检查登录状态'); continue }
      const accountRoles = { gs: [], sr: [], zzz: [], hyg: [], bh3: [] }, roles = new Set()
      for (const role of res.data.list) {
        const game = BIZ[role.game_biz]
        if (!game) continue
        const uid = String(role.game_uid || ''), region = String(role.region || '')
        if (!/^\d+$/.test(uid) || !/^[a-zA-Z0-9_]+$/.test(region)) throw new Error('角色信息不完整')
        const key = game + ':' + region + ':' + uid
        if (roles.has(key)) continue
        roles.add(key)
        accountRoles[game].push({ uid, region, ltuid: String(ltuid), ck, sourceUid, sourceGame, regionName: String(role.region_name || region), nickname: String(role.nickname || '') })
      }
      for (const game of Object.keys(games)) games[game].push(...accountRoles[game])
      seen.add(String(ltuid))
    } catch (error) {
      errors.push('角色读取失败，请稍后重试')
      globalThis.logger?.warn?.('[xhh-TL][全部签到] 角色读取失败：' + (error?.name || 'Error'))
    }
  }
  return { games, errors, expiredQqs: [...expiredQqs] }
}
