import plugin from '../../../lib/plugins/plugin.js'
import { isModuleEnabled } from '../utils/modules.js'
import { getCurrentWavesCodes } from '../utils/wavesRedeemCodes.js'
import { getWavesRedeemAccount } from '../utils/wavesRedeemAccount.js'
import { COMMAND, VERIFY, HISTORY, parseCodes, performWavesRedemption, readPending, readHistory, resultText } from '../utils/wavesRedeemClient.js'

export class wavesRedeem extends plugin {
  constructor() {
    super({ name: '[小火花]鸣潮兑换码', dsc: '早柚xwuid账号的鸣潮官服兑换码', event: 'message', priority: -110,
      rule: [{ reg: COMMAND, fnc: 'redeem' }, { reg: VERIFY, fnc: 'verify' }, { reg: HISTORY, fnc: 'history' }] })
  }
  async redeem(e) {
    if (!isModuleEnabled('ww_redeem')) return false
    try {
      let codes = parseCodes(e.msg)
      const account = await getWavesRedeemAccount(e.user_id)
      if (!codes.length) {
        await e.reply('正在获取当前鸣潮可用兑换码，使用与早柚 w兑换码 相同的数据源和过滤规则。')
        codes = await getCurrentWavesCodes({ databasePath: account.databasePath })
        if (!codes.length) { await e.reply('当前暂无可用鸣潮兑换码。'); return true }
        codes = parseCodes('ww使用兑换码 ' + codes.join(' '))
      }
      await e.reply(`正在为鸣潮 UID ${account.uid} 兑换${codes.length}个码，同一次登录中间隔5秒处理。`)
      return await this.execute(e, account, 'redeem', codes)
    } catch (error) { await e.reply(error.message); return true }
  }
  async verify(e) {
    if (!isModuleEnabled('ww_redeem') || !readPending(e.user_id)) return false
    if (e.isGroup) { await e.reply('请私聊机器人发送 ww验证 加六位验证码，验证后会接续原兑换任务。'); return true }
    try {
      const account = await getWavesRedeemAccount(e.user_id)
      return await this.execute(e, account, 'verify', [], String(e.msg).match(/\d{6}/)?.[0] || '')
    } catch (error) { await e.reply(error.message); return true }
  }
  async execute(e, account, action, codes = [], verifyCode = '') {
    const events = await performWavesRedemption(e.user_id, account, action, codes, verifyCode)
    const sms = events.find(event => event.event === 'sms_required')
    if (sms) { await e.reply('鸣潮首次登录或验证状态失效，需要短信验证。验证码已发送（已有待验证任务时不会重复发送）。\n请在5分钟内私聊发送：ww验证123456\n支持 ww验证码123456，验证成功后自动接续原兑换任务。'); return true }
    const done = [...events].reverse().find(event => event.event === 'done')
    if (!done) throw new Error('鸣潮兑换未完成，请发送 ww兑换记录 查看已确认结果。')
    await e.reply([`鸣潮 UID ${account.uid}`, ...done.results.map(row => `${row.code}：${resultText(row)}`)].join('\n'))
    return true
  }
  async history(e) {
    if (!isModuleEnabled('ww_redeem')) return false
    try {
      const account = await getWavesRedeemAccount(e.user_id), job = readHistory(e.user_id, account.uid)
      if (!job) { await e.reply('当前鸣潮账号暂无兑换记录。'); return true }
      const rows = (job.results || []).map(row => `${row.code}：${resultText(row)}`)
      if (job.pendingCode) rows.push(`${job.pendingCode}：结果尚未确认，不会自动重发`)
      await e.reply([`鸣潮 UID ${account.uid} 最近兑换记录`, ...rows, ...(rows.length ? [] : ['暂无已确认的兑换结果'])].join('\n'))
    } catch (error) { await e.reply(error.message) }
    return true
  }
}
