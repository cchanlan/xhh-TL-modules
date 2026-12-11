/** Same primary provider and filtering as XutheringWavesUID's w兑换码. */
import fs from 'node:fs'
import path from 'node:path'
const provider = 'https://newsimg.5054399.com/comm/mlcxqcommon/static/wap/js/data_102.js'
const backupProvider = 'https://wh.loping151.site/top/waves/code'
const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36', Referer: 'https://www.4399.com/', Accept: '*/*' }
function chinaParts(date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date).map(p => [p.type, Number(p.value)]))
}
export function isWavesCodeExpired(label, now = new Date()) {
  const match = String(label || '').match(/(\d{1,2})月(\d{1,2})日(\d{1,2})点/)
  if (!match) return false
  const [, month, day, hour] = match.map(Number), year = chinaParts(now).year
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 24) return false
  const expiry = y => Date.UTC(y, month - 1, day, hour === 24 ? 24 : hour) - 8 * 3600000 - (hour === 24 ? 1000 : 0)
  let deadline = expiry(year)
  if (deadline - now.getTime() >= 183 * 86400000) deadline = expiry(year - 1)
  else if (now.getTime() - deadline >= 183 * 86400000) deadline = expiry(year + 1)
  return now.getTime() > deadline
}
export function filterCurrentWavesCodes(rows, now = new Date()) {
  if (!Array.isArray(rows)) throw new Error('鸣潮兑换码列表格式异常，请稍后重试。')
  return [...new Set(rows.filter(row => row && String(row.is_fail ?? '0') !== '1' && row.order !== 'MINGCHAO' && !isWavesCodeExpired(row.label, now))
    .map(row => String(row.order || '').trim()).filter(code => /^[A-Za-z0-9_-]{1,64}$/.test(code)))]
}
async function requestRows(url, requestHeaders, fetchImpl) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await fetchImpl(url, { headers: requestHeaders, signal: controller.signal })
    if (!response.ok) throw new Error('provider unavailable')
    const raw = await response.text()
    if (raw.length > 1024 * 1024) throw new Error('provider response too large')
    const body = raw.trim().replace(/;\s*$/, '')
    const value = JSON.parse(body.startsWith('[') || body.startsWith('{') ? body : body.slice(body.indexOf('=') + 1).trim())
    return Array.isArray(value) ? value : value?.data
  } finally { clearTimeout(timer) }
}
function fallbackToken(databasePath) {
  if (!databasePath) return ''
  try {
    const config = JSON.parse(fs.readFileSync(path.join(path.dirname(databasePath), 'plugins_configs', 'XutheringWavesUID.json'), 'utf8'))
    const value = config.WavesToken
    return typeof value === 'string' ? value : typeof value?.data === 'string' ? value.data : ''
  } catch { return '' }
}
export async function getCurrentWavesCodes({ databasePath = '', fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const parts = chinaParts(now), stamp = `${parts.year - 1900}${parts.month - 1}${parts.day}${parts.hour}${parts.minute}`
  try { return filterCurrentWavesCodes(await requestRows(`${provider}?${stamp}&callback=?&_=${now.getTime()}`, headers, fetchImpl), now) }
  catch {
    const token = fallbackToken(databasePath)
    if (token) {
      try { return filterCurrentWavesCodes(await requestRows(backupProvider, { Authorization: `Bearer ${token}` }, fetchImpl), now) } catch {}
    }
    throw new Error('获取当前鸣潮兑换码失败，请稍后重试，或将 w兑换码 查到的码接在 ww使用兑换码 后手动兑换。')
  }
}
