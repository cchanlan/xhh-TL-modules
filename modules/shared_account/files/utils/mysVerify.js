/** 米游社自动过码：兼容 Cookie 全流程服务与仅接收极验参数的解码服务。 */
import fetch from 'node-fetch'
import crypto from 'node:crypto'
import { config } from './pluginConfig.js'
import { solverSettings, solverRequest, isGeetestSolver } from './solverConfig.js'

const log = {
  mark: (...args) => (typeof logger !== 'undefined' ? logger.mark(...args) : console.log(...args)),
  error: (...args) => (typeof logger !== 'undefined' ? logger.error(...args) : console.error(...args)),
}
const md5 = value => crypto.createHash('md5').update(value).digest('hex')
const CHALLENGE_GAME = { bh3: '1', sr: '6', zzz: '8', hyg: '10', planet: '10' }

function ds(query = '', body = '') {
  const t = Math.floor(Date.now() / 1000), r = crypto.randomInt(100000, 1000000)
  return `${t},${r},${md5(`salt=xV8v4Qu54lUKrEYFZkJhB8cuOh9Asafs&t=${t}&r=${r}&b=${body}&q=${query}`)}`
}

async function requestSolver(settings, payload, timeout = 360000) {
  const method = isGeetestSolver(settings) && /\/geetest\/?$/.test(new URL(settings.address).pathname) ? 'GET' : 'POST'
  const { url, options } = solverRequest(settings, payload, method)
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) })
  if (!response.ok) throw Object.assign(new Error('过码服务请求失败'), { code: 'SOLVER_HTTP', status: response.status })
  return response.json()
}

function captchaParams(captcha) {
  const risk = captcha?.gt_result || captcha || {}
  const v4 = risk.geetest_v4 || risk.v4_info || (risk.captcha_id && !risk.gt ? risk : null)
  if (v4 && typeof v4.captcha_id === 'string') return { captcha_id: v4.captcha_id, ...(typeof v4.risk_type === 'string' ? { risk_type: v4.risk_type } : {}) }
  if (typeof risk.gt === 'string' && typeof risk.challenge === 'string') return { gt: risk.gt, challenge: risk.challenge, ...(typeof risk.gt_version === 'string' ? { gt_version: risk.gt_version } : {}) }
  return null
}

function v4Headers(result) {
  const values = result?.geetest_v4 || result?.v4_info || result || {}
  const headers = {}
  for (const key of ['lot_number', 'captcha_output', 'pass_token', 'gen_time']) {
    const value = values[key] ?? result?.headers?.[`x-rpc-${key}`]
    if ((typeof value === 'string' || typeof value === 'number') && String(value).length <= 16384 && !/[\r\n]/.test(String(value))) headers[`x-rpc-${key}`] = String(value)
  }
  return Object.keys(headers).length === 4 ? { ...headers, 'x-rpc-captcha_version': 'v4' } : null
}

/** Cookie 留在插件与米游社之间，外部极验服务只接收验证码参数。 */
async function solveGeetest(settings, payload, captcha) {
  const app = payload.clientType === '2'
  const prefix = app ? 'misc/api/' : 'misc/wapi/'
  const headers = {
    Cookie: payload.cookie,
    'x-rpc-app_version': '2.40.1', 'x-rpc-client_type': payload.clientType || '5',
    'x-rpc-device_id': payload.deviceId || 'Yz-probe123', 'x-rpc-device_fp': payload.deviceFp || '38d7ee834d1e9',
    'User-Agent': 'miHoYoBBS/2.40.1', 'X-Requested-With': 'com.mihoyo.hyperion',
    Origin: 'https://webstatic.mihoyo.com', Referer: 'https://webstatic.mihoyo.com',
  }
  const game = String(payload.game || '').toLowerCase()
  if (CHALLENGE_GAME[game]) headers['x-rpc-challenge_game'] = CHALLENGE_GAME[game]
  let params = captchaParams(captcha)
  if (!params) {
    const gids = ['hyg', 'planet'].includes(game) ? '10' : game === 'bh3' ? '1' : '2'
    const query = app ? 'is_high=false' : `gids=${gids}&is_high=false`
    const result = await fetch(`https://bbs-api.miyoushe.com/${prefix}createVerification?${query}`, {
      headers: { ...headers, DS: ds(query) }, signal: AbortSignal.timeout(15000), redirect: 'error',
    }).then(r => r.json())
    if (result?.retcode !== 0) {
      log.mark(`[xhh-TL][verify] 米游社申请验证未成功（${Number.isInteger(result?.retcode) ? result.retcode : '无状态码'}）`)
      return null
    }
    params = captchaParams(result.data)
  }
  if (!params) return null
  const raw = await requestSolver(settings, params)
  const result = raw?.data || raw
  if (params.captcha_id) {
    const solved = v4Headers(result)
    return solved ? { result: 'ok', headers: solved } : null
  }
  const validate = result?.validate || result?.geetest_validate
  const challenge = result?.challenge || result?.geetest_challenge || params.challenge
  if (typeof validate !== 'string' || !validate || typeof challenge !== 'string' || !challenge) return null
  const body = JSON.stringify({ geetest_challenge: challenge, geetest_validate: validate, geetest_seccode: result.seccode || result.geetest_seccode || `${validate}|jordan` })
  const verified = await fetch(`https://bbs-api.miyoushe.com/${prefix}${app ? 'verifyVerification' : 'verifyVerfication'}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', DS: ds('', body) },
    body, signal: AbortSignal.timeout(15000), redirect: 'error',
  }).then(r => r.json())
  if (verified?.retcode !== 0) log.mark(`[xhh-TL][verify] 米游社回交验证未成功（${Number.isInteger(verified?.retcode) ? verified.retcode : '无状态码'}）`)
  return verified?.retcode === 0 ? { result: 'ok', challenge: verified.data?.challenge || challenge } : null
}

/** 单次过码；显式传不同地址时，必须同时传该地址自己的 autoVerifyToken。 */
export async function solveByLocalService({ cookie, autoVerifyAddr, autoVerifyToken, autoVerifyTokenType, autoVerifyMode, device = null, deviceFp = '', clientType = '', game = '', challengeOut = null, captcha = null }) {
  if (challengeOut) { delete challengeOut.challenge; delete challengeOut.headers }
  try {
    const settings = solverSettings(config(), autoVerifyAddr, { token: autoVerifyToken, tokenType: autoVerifyTokenType, mode: autoVerifyMode })
    if (!settings.address) return false
    const payload = { cookie }
    const id = typeof device === 'object' && device ? device.id : device
    const fp = (typeof device === 'object' && device ? device.fp : '') || deviceFp || ''
    if (id) { payload.deviceId = String(id); payload.deviceFp = String(fp) }
    if (clientType) payload.clientType = String(clientType)
    if (game) payload.game = String(game)
    if (captcha && typeof captcha === 'object') {
      const params = captchaParams(captcha)
      if (params) payload.captcha = params.captcha_id ? { geetest_v4: params } : params
    }
    const result = isGeetestSolver(settings) ? await solveGeetest(settings, payload, captcha) : (await requestSolver(settings, payload))?.data
    if (result?.result !== 'ok') { log.mark('[xhh-TL][verify] 自动验证服务未返回有效验证结果'); return false }
    if (challengeOut) {
      challengeOut.challenge = typeof result.challenge === 'string' ? result.challenge : ''
      const headers = v4Headers(result)
      if (headers) challengeOut.headers = headers
      if (!challengeOut.challenge && !challengeOut.headers) return false
    }
    log.mark('[xhh-TL][verify] 自动验证服务返回有效结果')
    return true
  } catch (error) {
    const reason = error?.code === 'SOLVER_HTTP' ? `HTTP ${error.status}` : error?.name === 'TimeoutError' ? '请求超时' : '网络或响应异常'
    log.error(`[xhh-TL][verify] 自动验证服务不可用（${reason}），请检查服务地址与 token`)
    return false
  }
}

/** 保持旧调用签名；第四个参数可传 { token, tokenType, mode }。 */
export async function solveBatchByLocalService(cookies, autoVerifyAddr, game = '', overrides = {}) {
  const count = cookies.length
  if (!count) return []
  try {
    const settings = solverSettings(config(), autoVerifyAddr, overrides)
    if (!settings.address) return new Array(count).fill(false)
    if (isGeetestSolver(settings)) {
      const results = new Array(count).fill(false)
      let next = 0
      await Promise.all(Array.from({ length: Math.min(4, count) }, async () => {
        while (next < count) {
          const index = next++
          results[index] = await solveByLocalService({ cookie: cookies[index], autoVerifyAddr: settings.address, autoVerifyToken: settings.token, autoVerifyTokenType: settings.tokenType, autoVerifyMode: settings.mode, game })
        }
      }))
      return results
    }
    const payload = { cookies }
    if (game) payload.game = String(game)
    const result = await requestSolver(settings, payload, 600000)
    const values = result?.data?.results
    if (!Array.isArray(values)) return new Array(count).fill(false)
    const results = Array.from({ length: count }, (_, index) => values[index]?.ok === true)
    log.mark(`[xhh-TL][verify] 批量自动过码完成：${results.filter(Boolean).length}/${count} 成功`)
    return results
  } catch {
    log.error('[xhh-TL][verify] 批量过码服务不可用，请检查服务地址与 token')
    return new Array(count).fill(false)
  }
}

export default { solveByLocalService, solveBatchByLocalService }
