/** 两种签到共用的 CK 生命周期；只处理明确失效的本账号凭据。 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import YAML from 'yaml'
import fetch from 'node-fetch'
import { createUser } from './userBind.js'
import { cookiePart, refreshCkDetailed, findStokenEntry } from './auth.js'
import { getStokenCandidateFiles } from './pluginConfig.js'
import { addDeleted } from './deletedCk.js'

function cookieAccountId(cookie) {
  const ids = ['account_id', 'account_id_v2', 'ltuid', 'ltuid_v2']
    .map(key => cookiePart(cookie, key)).filter(Boolean)
  return ids.length && ids.every(id => id === ids[0]) ? ids[0] : ''
}

function cookieToken(cookie, field = 'cookie_token') {
  return cookiePart(cookie, field) || cookiePart(cookie, field === 'cookie_token' ? 'cookie_token_v2' : 'cookie_token')
}

export function signCookieFor(user, accountId) {
  const account = user?.mysUsers?.[String(accountId)]
  if (!account || account.type === 'hoyolab') return ''
  const cookie = typeof account.ck === 'string' ? account.ck : ''
  const id = cookieAccountId(cookie)
  const token = cookieToken(cookie)
  return id === String(accountId) && token && !['null', 'undefined'].includes(token) ? cookie : ''
}
export function signLoginExpired(res) {
  return !!res && [-1, -100, -101, -10001, 1001, 10001, 10103].includes(Number(res.retcode)) &&
    /(登录|login|过期|失效|expired)/i.test(res.message || '')
}

/** 所有数据库写入都比较旧 CK；不解绑 UID，也不删除其他账号。 */
export async function writeSignCookie({ qq, accountId, oldCookie, cookie, e, user,
  dbFile = path.join(process.cwd(), 'data/db/data.db'), files = getStokenCandidateFiles(String(qq)) }) {
  let changed = false
  if (fs.existsSync(dbFile)) {
    const sql = "UPDATE MysUsers SET ck = ? WHERE ltuid = ? AND ck = ? AND EXISTS (SELECT 1 FROM Users WHERE id = ? AND instr(',' || ltuids || ',', ',' || ? || ',') > 0)"
    const args = [cookie, String(accountId), oldCookie, String(qq), String(accountId)]
    let driver
    try { const { DatabaseSync } = await import('node:sqlite'); driver = { sync: new DatabaseSync(dbFile) } }
    catch (error) { if (!['ERR_UNKNOWN_BUILTIN_MODULE', 'ERR_MODULE_NOT_FOUND'].includes(error?.code)) throw error }
    if (!driver) {
      const require = createRequire(path.join(process.cwd(), 'package.json'))
      try { const Database = require('better-sqlite3'); driver = { sync: new Database(dbFile) } }
      catch (error) { if (error?.code !== 'MODULE_NOT_FOUND' && !/bindings|\.node/.test(error?.message || '')) throw error }
      if (!driver) {
        const sqlite = require('sqlite3')
        const db = await new Promise((resolve, reject) => { const db = new sqlite.Database(dbFile, error => error ? reject(error) : resolve(db)) })
        driver = { async: db }
      }
    }
    try {
      if (driver.sync) {
        driver.sync.exec('PRAGMA busy_timeout = 1500')
        changed = Number(driver.sync.prepare(sql).run(...args).changes) === 1
      } else changed = await new Promise((resolve, reject) => driver.async.run(sql, args, function (error) { error ? reject(error) : resolve(this.changes === 1) }))
    } finally {
      if (driver.sync) driver.sync.close()
      else await new Promise(resolve => driver.async.close(resolve))
    }
    if (!changed) return false
  }
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const data = YAML.parse(fs.readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object') continue
    let dirty = false
    for (const entry of Object.values(data)) {
      if (!entry || typeof entry !== 'object') continue
      const raw = entry.ck || entry.cookie || entry.ck_stoken || ''
      const id = String(entry.stuid || entry.ltuid || cookieAccountId(raw))
      if (id !== String(accountId)) continue
      let entryDirty = false
      for (const field of ['ck', 'cookie', 'ck_stoken']) {
        if (entry[field] !== oldCookie) continue
        if (cookie) entry[field] = cookie
        else delete entry[field]
        entryDirty = dirty = changed = true
      }
      for (const field of ['cookie_token', 'cookie_token_v2']) {
        const oldToken = cookiePart(oldCookie, field)
        if (!oldToken || String(entry[field] || '') !== oldToken) continue
        const newToken = cookieToken(cookie, field)
        if (cookie && newToken) entry[field] = newToken
        else delete entry[field]
        entryDirty = dirty = changed = true
      }
    }
    if (dirty) fs.writeFileSync(file, YAML.stringify(data))
  }
  const owners = [user]
  if (e?.runtime?.NoteUser?.create && !e.runtime._xhhCompatNoteUser) owners.push(await e.runtime.NoteUser.create(String(qq)))
  if (!fs.existsSync(dbFile) && !changed) {
    const account = owners.map(owner => owner?.mysUsers?.[accountId]).find(owner => owner?.ck === oldCookie)
    if (account?.db?.constructor?.update) {
      const result = await account.db.constructor.update({ ck: cookie }, { where: { ltuid: accountId, ck: oldCookie } })
      changed = Number(result?.[0]) === 1
    } else if (account && cookie && typeof account.save === 'function') {
      account.ck = cookie
      try { changed = await account.save() !== false } catch (error) { account.ck = oldCookie; throw error }
    }
  }
  if (!changed) return false
  for (const owner of owners) {
    const account = owner?.mysUsers?.[accountId]
    if (account?.ck !== oldCookie) continue
    account.ck = cookie
    if (account.db) account.db.ck = cookie
    if (cookie) await account.initCache?.()
    else for (const game of Object.keys(account.uids || {})) await account.disable?.(game)
  }
  for (const info of Object.values(e?.runtime?._mysInfo || {})) {
    if (String(info?.ckInfo?.ltuid || '') !== String(accountId) || info.ckInfo.ck !== oldCookie) continue
    info.ckInfo.ck = cookie
    for (const api of [info.mys, info.mysApi]) if (api?.cookie === oldCookie) api.cookie = cookie
  }
  return true
}

/** 登录明确失败才换票。网络/风控/签名问题既不换票，也不删凭据。 */
export async function retrySignCookie(res, { e, qq, uid = '', game = 'gs', cookie = '', retry, onSuccess,
  refreshCk = refreshCkDetailed, loadUser = createUser, findEntry = findStokenEntry,
  writeCookie = writeSignCookie, markDeleted = addDeleted } = {}) {
  if (!signLoginExpired(res) || !qq || !cookie || typeof retry !== 'function') return res
  const accountId = cookieAccountId(cookie)
  const failed = state => ({ ...res, _xhhCkRefresh: state })
  if (!accountId) return res
  try {
    let user = await loadUser(String(qq), e)
    if (signCookieFor(user, accountId) !== cookie) return failed('unavailable')
    qq = String(user.qq || qq)
    const entry = findEntry(qq, uid, { strict: true, accountId })
    const entryToken = entry?.stoken || cookiePart(entry?.ck_stoken || '', 'stoken')
    const out = await refreshCk(qq, uid, { accountId })
    let final = res
    if (out?.ck) {
      const probe = { mysUsers: { [accountId]: { ck: out.ck } } }
      if (!signCookieFor(probe, accountId)) return failed('unavailable')
      final = await retry(out.ck)
      if (Number(final?.retcode) === 0) {
        user = await loadUser(String(qq), e)
        if (signCookieFor(user, accountId) !== cookie) return failed('unavailable')
        if (!await writeCookie({ qq, accountId, oldCookie: cookie, cookie: out.ck, e, user })) return failed('unavailable')
        await onSuccess?.(out.ck)
        globalThis.logger?.mark?.('[xhh-TL][签到CK] 自动刷新并重试成功 [account:' + accountId + ']')
        return final
      }
      if (!signLoginExpired(final)) return final || failed('unavailable')
    } else if (!out?.stokenDead && entry) return failed('unavailable')
    // 等待网络期间的重新扫码、换 CK 或解绑都优先于旧请求的删除决定。
    user = await loadUser(String(qq), e)
    const currentEntry = findEntry(qq, uid, { strict: true, accountId })
    const currentToken = currentEntry?.stoken || cookiePart(currentEntry?.ck_stoken || '', 'stoken')
    if (signCookieFor(user, accountId) !== cookie || currentToken !== entryToken) return failed('unavailable')
    if (!await writeCookie({ qq, accountId, oldCookie: cookie, cookie: '', e, user })) return failed('unavailable')
    if (entryToken) markDeleted(qq, [{ stuid: accountId, stoken: entryToken }])
    globalThis.logger?.mark?.('[xhh-TL][签到CK] 刷新后仍失效，已清除 CK [account:' + accountId + ']')
    return { ...final, _xhhCkRefresh: 'expired', _xhhCkDeleted: true }
  } catch (error) {
    globalThis.logger?.warn?.('[xhh-TL][签到CK] 凭据处理未完成：' + (error?.name || 'Error'))
    return failed('unavailable')
  }
}

export async function checkSignCookie(user, accountId, { e, qq, ...options } = {}) {
  let cookie = signCookieFor(user, accountId)
  if (!cookie) return { ok: false, skipped: true, cookie: '' }
  const read = ck => fetch('https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie', {
    headers: { Cookie: ck, Referer: 'https://act.mihoyo.com/' }, signal: AbortSignal.timeout(12000),
  }).then(async response => { if (!response.ok) throw new Error('角色接口请求失败'); return response.json() })
  let res = await read(cookie)
  res = await retrySignCookie(res, { ...options, e, qq, cookie, retry: read, onSuccess: value => { cookie = value } })
  return { ok: Number(res?.retcode) === 0, skipped: false, cookie, res }
}
