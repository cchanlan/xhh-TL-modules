import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const store = path.resolve(pluginRoot, '..', '..', 'data', 'ww-redeem')
const runtime = path.join(pluginRoot, 'resources', 'ww_redeem', 'bin')
export const COMMAND = '^ww使用兑换码(?:\\s|$)'
export const VERIFY = '^ww(?:验证码|验证)\\s*\\d{6}\\s*$'
export const HISTORY = '^ww兑换记录\\s*$'
const errors = {
  input: '请求内容无效，请重新发送兑换指令。', state_read: '鸣潮登录记录读取失败，请联系管理员检查数据目录。',
  state_write: '鸣潮登录记录保存失败，请联系管理员检查数据目录权限。', identity_mismatch: '登录账号与当前鸣潮绑定不一致，请在早柚 xwuid 重新登录当前账号。',
  network: '鸣潮登录服务暂时连接失败，请稍后再试。', response_invalid: '鸣潮登录服务返回异常，请稍后再试。',
  sdk_login: '鸣潮登录状态未能续期，请稍后重试；持续失败请通过早柚 xwuid 重新登录。', sdk_token: '鸣潮登录凭据获取失败，请稍后再试。',
  bbs_account: '库街区账号无法唯一确认，请通过早柚 xwuid 重新登录当前鸣潮账号。', bbs_login: '库街区登录确认失败，请检查早柚 xwuid 的登录状态。',
  sms_send: '鸣潮登录需要短信验证，但验证码发送失败，请稍后再试。', verification_expired: '验证已过期，请重新发送 ww使用兑换码 和兑换码。',
  verification_format: '请发送 ww验证 加六位短信验证码。', verification_rejected: '短信验证未通过，请检查验证码后重试；五分钟内仍可接续原任务。',
  game_ticket: '鸣潮游戏登录票据获取失败，请稍后再试。', gateway: '鸣潮游戏连接中断，请稍后查看兑换记录。',
  gateway_timeout: '鸣潮游戏响应超时，请查看兑换记录，未确认的兑换不会自动重发。', game_logout: '鸣潮游戏连接已退出，请勿同时在其他设备登录后重试。',
  game_login: '鸣潮游戏登录失败，请稍后再试。', game_enter: '鸣潮进入游戏失败，请稍后再试。', game_rejected: '鸣潮游戏服务拒绝了请求，请稍后再试。',
  crypto: '鸣潮协议版本暂不兼容，请更新鸣潮兑换码模块。', protocol: '鸣潮协议版本暂不兼容，请更新鸣潮兑换码模块。',
  internal: '鸣潮兑换核心运行异常，请更新模块后重试。', config: '鸣潮兑换核心校验失败，请重新安装模块。',
}
export function parseCodes(message) {
  const payload = String(message || '').replace(/^ww使用兑换码\s*/, '').trim()
  if (!payload) return []
  const codes = [...new Set(payload.split(/\s+/).filter(Boolean))]
  if (codes.length > 20) throw new Error('一次最多兑换20个码，请分批发送。')
  if (codes.some(code => !/^[A-Za-z0-9_-]{1,64}$/.test(code))) throw new Error('兑换码仅支持字母、数字、下划线和短横线，多个码请用空格或换行隔开。')
  return codes
}
export function resultText(result) {
  const code = Number(result.errorCode)
  if (code === 0) return '兑换成功'
  return ({ 200266: '兑换功能暂未开放', 200267: '操作频繁，请稍后重试', 200271: '兑换处理中，请稍后查看',
    200272: '兑换码不存在', 200273: '兑换码批次不存在', 200274: '不在有效兑换时间内', 200275: '兑换码领取次数已达上限',
    200276: '当前账号领取次数已达上限', 200277: '同组兑换码领取次数已达上限', 200278: '未满足兑换条件',
    200279: '服务端未能登记兑换次数', 200280: '兑换码长度不正确', 200281: '兑换码字符不正确', 200287: '兑换码已过期' })[code] || `兑换未成功（${code}）`
}
function atomicJson(file, value) {
  fs.mkdirSync(store, { recursive: true, mode: 0o700 })
  const tmp = file + '.' + crypto.randomUUID() + '.tmp'
  try { fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, file) }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) }
}
export function statePath(owner, uid) { return path.join(store, crypto.createHash('sha256').update(`${owner}:${uid}`).digest('hex') + '.json') }
function pendingPath(owner) { return path.join(store, `pending-${crypto.createHash('sha256').update(String(owner)).digest('hex')}.json`) }
export function readPending(owner) {
  try {
    const row = JSON.parse(fs.readFileSync(pendingPath(owner), 'utf8'))
    return row.owner === String(owner) && row.expiresAt > Date.now() ? row : null
  } catch { return null }
}
export function readHistory(owner, uid) {
  try { const record = JSON.parse(fs.readFileSync(statePath(owner, uid), 'utf8')); return record.owner === String(owner) && record.uid === String(uid) ? record.batchJob || null : null }
  catch { return null }
}
export async function accountLock(uid, fn) {
  const key = `Yunzai:xhh:ww-redeem:lock:${uid}`, token = crypto.randomUUID()
  if (!globalThis.redis?.set || !globalThis.redis?.eval) throw new Error('鸣潮兑换需要机器人 Redis 服务正常运行。')
  if (!await redis.set(key, token, { NX: true, EX: 900 })) throw new Error('该鸣潮账号正在兑换，请等待当前任务结束。')
  try { return await fn() }
  finally { await redis.eval('if redis.call("get",KEYS[1]) == ARGV[1] then return redis.call("del",KEYS[1]) else return 0 end', { keys: [key], arguments: [token] }).catch(() => {}) }
}
export async function runWavesCore(request, { onEvent = () => {}, spawnImpl = spawn } = {}) {
  const platform = `${process.platform}-${process.arch}`
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'manifest.json'), 'utf8')) }
  catch { throw new Error('鸣潮兑换核心缺失，请重新安装鸣潮兑换码模块。') }
  const entry = manifest.platforms?.[platform]
  if (!entry) throw new Error(`鸣潮兑换暂不支持 ${platform}；支持 Linux x64/ARM64 和 Windows x64。`)
  const binary = path.join(runtime, entry.file)
  if (!fs.existsSync(binary) || crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') !== entry.sha256) throw new Error('鸣潮兑换核心文件校验失败，请重新安装模块。')
  if (process.platform !== 'win32') fs.chmodSync(binary, 0o700)
  return await new Promise((resolve, reject) => {
    const child = spawnImpl(binary, [], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const events = []; let buffer = '', bytes = 0, finished = false, protocolError = false
    const timeout = setTimeout(() => { protocolError = true; child.kill() }, Math.max(180000, (request.codes?.length || 20) * 25000 + 90000))
    const settle = error => { if (finished) return; finished = true; clearTimeout(timeout); error ? reject(error) : resolve(events) }
    child.stdout.on('data', data => {
      bytes += data.length
      if (bytes > 1024 * 1024) { protocolError = true; child.kill(); return }
      buffer += data.toString('utf8')
      let pos
      while ((pos = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, pos); buffer = buffer.slice(pos + 1)
        try { const event = JSON.parse(line); events.push(event); onEvent(event) }
        catch { protocolError = true; child.kill() }
      }
    })
    child.stderr.on('data', () => {})
    child.stdin.on('error', () => {})
    child.on('error', () => settle(new Error('鸣潮兑换核心无法启动，请检查系统架构与执行权限。')))
    child.on('close', exit => {
      if (protocolError || buffer.trim()) return settle(new Error('鸣潮兑换核心运行中断，请查看兑换记录，未确认的兑换不会自动重发。'))
      const failure = events.findLast ? events.findLast(event => event.event === 'error') : [...events].reverse().find(event => event.event === 'error')
      if (failure) return settle(new Error(errors[failure.code] || errors.internal))
      if (exit !== 0 || !events.some(event => ['done', 'sms_required', 'ready'].includes(event.event))) return settle(new Error(errors.internal))
      settle()
    })
    child.stdin.end(JSON.stringify(request) + '\n')
  })
}
export async function performWavesRedemption(owner, account, action, codes = [], verifyCode = '') {
  const pending = readPending(owner)
  if (action === 'verify' && (!pending || pending.uid !== account.uid)) throw new Error('当前没有该账号五分钟内的待验证兑换任务，请重新发送 ww使用兑换码 和兑换码。')
  return accountLock(account.uid, async () => {
    const events = await runWavesCore({ action, owner: String(owner), uid: account.uid, statePath: statePath(owner, account.uid),
      auth: { token: account.token, did: account.did }, codes, verifyCode }, { onEvent(event) {
      if (event.event === 'sms_required') atomicJson(pendingPath(owner), { owner: String(owner), uid: account.uid, expiresAt: Number(event.expiresAt) })
      if (event.event === 'sdk_ready' && fs.existsSync(pendingPath(owner))) fs.unlinkSync(pendingPath(owner))
    } })
    return events
  })
}
