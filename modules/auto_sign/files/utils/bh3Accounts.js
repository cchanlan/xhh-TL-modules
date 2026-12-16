/** 崩坏3按当前用户全部存活米游社账号发现角色；不借用公共CK，不从UID推导区服。 */
import fetch from 'node-fetch'
import { signCookieFor, retrySignCookie } from './signCookieLifecycle.js'

export async function getBh3SignAccounts(user, { e, qq } = {}) {
  const accounts = [], errors = [], seen = new Map()
  let conflict = false
  for (const [ltuid, mys] of Object.entries(user.mysUsers || {})) {
    if (mys?.type === 'hoyolab') continue
    let ck = signCookieFor(user, ltuid)
    const failure = (code, msg) => errors.push({ uid: `米游社账号 ${ltuid}`, game: 'bh3', code, msg })
    if (!ck) {
      if (mys?.ck && /cookie_token(?:_v2)?=/.test(mys.ck)) failure('fail', '角色属主与登录账号不一致')
      continue
    }
    const sourceGame = ['gs', 'sr', 'zzz'].find(g => mys?.uids?.[g]?.length)
    const sourceUid = sourceGame ? String(mys.uids[sourceGame][0]) : ''
    try {
      const read = cookie => fetch('https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie?game_biz=bh3_cn', {
        headers: { Cookie: cookie, Referer: 'https://webstatic.mihoyo.com/bbs/event/signin/bh3/index.html' },
        signal: AbortSignal.timeout(12000),
      }).then(r => { if (!r.ok) throw new Error('角色接口请求失败'); return r.json() })
      let res = await read(ck)
      res = await retrySignCookie(res, { e, qq, uid: sourceUid, game: sourceGame, cookie: ck, retry: read, onSuccess: value => { ck = value } })
      if (Number(res?.retcode) !== 0) {
        const expired = [-1, -100, -101, -10001, 1001, 10001, 10103].includes(Number(res?.retcode))
        failure(expired ? 'expired' : 'fail', expired ? '登录暂时无法恢复，请稍后重试；持续失败请【#扫码登录】' : '崩坏3角色查询失败，请稍后重试')
        continue
      }
      if (!Array.isArray(res?.data?.list)) throw new Error('角色列表格式异常')
      const pending = [], keys = new Set()
      for (const role of res.data.list) {
        if (role.game_biz !== 'bh3_cn') continue
        const uid = String(role.game_uid || ''), region = String(role.region || '')
        if (!/^\d+$/.test(uid) || !/^[a-zA-Z0-9_]+$/.test(region)) throw new Error('角色信息不完整')
        const key = `${region}:${uid}`
        if (seen.has(key) && seen.get(key) !== ltuid) { conflict = true; throw new Error('签到角色归属冲突') }
        if (keys.has(key) || seen.has(key)) continue
        keys.add(key)
        pending.push({ uid, region, ltuid, ck, sourceUid, sourceGame,
          regionName: String(role.region_name || region), nickname: String(role.nickname || '') })
      }
      // 整个账号的列表验证完成才提交；坏角色不能变成“只签了首个角色”。
      for (const key of keys) seen.set(key, ltuid)
      accounts.push(...pending)
    } catch (error) {
      globalThis.logger?.warn?.('[xhh-TL][崩坏3签到] 角色读取失败：' + (error?.name || 'Error'))
      failure('fail', '崩坏3角色读取失败，请稍后重试')
    }
  }
  return { accounts: conflict ? [] : accounts, errors }
}
