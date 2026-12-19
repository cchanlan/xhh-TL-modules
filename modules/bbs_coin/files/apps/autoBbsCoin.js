import { taskIsCurrent } from '../utils/taskLifecycle.js'
import { protocolId, resolveDeliveryBot, subscriptionRoute, scheduledEvent, subscriptionMatches } from '../utils/delivery.js'
/** 米游币全量自动任务：主人 #开启全部米游币签到 / #关闭全部米游币签到。
 * 每天默认02:00读取全部存活账号；移除旧个人自动订阅。
 * #米游币签到 / #米游币任务：群友只处理本人账号，机器人主人处理 bot 全部账号；
 * #米游币余额 / #米币余额 仍为个人查询。
 * #自动米游币列表 / #自动米游币状态 查看本机器人全量计划。
 */

import fs from 'fs'
import path from 'path'
import moment from 'moment'
import plugin from '../../../lib/plugins/plugin.js'
import Runtime from '../../../lib/plugins/runtime.js'
import { runCoinTask, queryCoin, listBbsAccounts, listBbsOwners, FORUMS } from '../utils/bbsCoinClient.js'
import { createUser, getAliveMysIds } from '../utils/userBind.js'
import { signCookieFor, checkSignCookie, retrySignCookie } from '../utils/signCookieLifecycle.js'
import { signTargetLabel, pushSignSummary } from '../utils/signPush.js'
import { quoteEnabled, replyImage } from '../utils/replyHelper.js'
import { deliveryRejected } from '../utils/qqbotImage.js'
import { renderTpl } from '../utils/render.js'
import {
  config,
  pluginDir,
  toFileUrl,
  toDataUrl,
} from '../utils/pluginConfig.js'
import { guardModule } from '../utils/modules.js'

const DATA_DIR = path.join(pluginDir, 'data')
const CONFIG_FILE = path.join(DATA_DIR, 'bbs_coin.json')

// 全部账号默认凌晨 2 点开始；与游戏签到共用队列，避免同时请求。
const DEFAULT_CRON = '0 2 * * *'

// 任务互斥：定时任务与 #米游币签到 共用一把锁，避免同一账号被并发签到（米游社按重复请求记风控）
const LOCK_KEY = Symbol.for('xhh-TL.auto-sign.running.v2')
const running = globalThis[LOCK_KEY] || (globalThis[LOCK_KEY] = new Map())

// 汇总图各版块行图标（复用帮助图标）
const GAME_ICON = {
  gs: 'help/icons/gs-logo.webp',
  sr: 'help/icons/sr-logo.webp',
  zzz: 'help/icons/zzz.webp',
}

// ============ 配置读写 ============
// 结构：{ all: { "<bot>": { group, bot, user, account, revision } } }
function ensureDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  } catch (_) {}
}

function loadSubs() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) || {}
      const state = { all: data.all || {} }
      if (Object.keys(data).some(key => key !== 'all') && !saveSubs(state)) throw new Error('旧订阅清理失败')
      return state
    }
  } catch (error) { logger?.error?.('[xhh-TL][米游币] 读取配置失败：' + error.message) }
  return { all: {} }
}

function saveSubs(subs) {
  try {
    ensureDir()
    const temporary = CONFIG_FILE + '.' + process.pid + '.tmp'
    try { fs.writeFileSync(temporary, JSON.stringify(subs, null, 2)); fs.renameSync(temporary, CONFIG_FILE) }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary) }
    return true
  } catch (error) { logger?.error?.('[xhh-TL][米游币] 保存配置失败：' + error.message); return false }
}

/**
 * 解析签到版块。规则已变——任一版块签到即拿满，故只取第一个有效版块；
 * 配置留空或全错则回落到 gs（原神）。返回单元素数组供下游通用。
 */
function resolveGames() {
  const raw = String(config().bbs_coin_games || '').trim()
  if (!raw) return ['gs']
  const list = raw
    .split(/[,，\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => FORUMS[x])
  return list.length ? [list[0]] : ['gs']
}

export class autoBbsCoin extends plugin {
  constructor() {
    const cfg = config()
    const cron = cfg.bbs_coin_cron || DEFAULT_CRON

    super({
      name: '[小火花]米游币社区任务',
      dsc: '任一版块签到即拿满当日米游币（浏览/点赞/分享已取消）',
      event: 'message',
      priority: -Infinity,
      rule: [
        { reg: '^\\s*#?关闭全部米游币签到\\s*$', fnc: 'off', permission: 'master' },
        { reg: '^\\s*#?开启全部米游币签到\\s*$', fnc: 'on', permission: 'master' },
        // 立即执行
        { reg: '^\\s*#?米游币(?:签到|任务)\\s*$', fnc: 'runNow' },
        // 查余额（避开 xiaoyao 占用的 #米游币查询）
        { reg: '^\\s*#?米(?:游)?币余额\\s*$', fnc: 'balance' },
        // 列表
        { reg: '^\\s*#?自动米游币(?:列表|状态)\\s*$', fnc: 'listSubs' },
      ],
    })

    loadSubs() // 清理旧个人订阅，不自动开启全量任务。
    if (cfg.bbs_coin_enable !== false) {
      this.task = {
        name: 'xhh-TL-米游币社区任务',
        cron,
        fnc: () => this.runAll(),
        log: false,
      }
    } else {
      this.task = { name: '', fnc: '', cron: '' }
    }
  }

  _disabled(e) {
    if (config().bbs_coin_enable === false) {
      e.reply('米游币任务功能已被管理员关闭~', quoteEnabled())
      return true
    }
    return false
  }

  // 与 autoSign 一致：签到相关一律不支持私聊
  _groupOnly(e) {
    if (!e.isGroup) {
      e.reply('米游币任务仅支持在群内使用，请到群里发送该指令~', quoteEnabled())
      return true
    }
    return false
  }

  _masterGroup(e) {
    if (this._groupOnly(e)) return false
    if (!e.isMaster) { e.reply('仅机器人主人可以管理全部米游币签到', quoteEnabled()); return false }
    return true
  }

  async on(e) {
    if (!this._masterGroup(e) || this._disabled(e)) return true
    const subs = loadSubs(), route = subscriptionRoute(e)
    subs.all[route.bot] = route
    if (!saveSubs(subs)) { await e.reply('保存米游币签到设置失败，请稍后重试', quoteEnabled()); return true }
    const cron = config().bbs_coin_cron || DEFAULT_CRON
    await e.reply('已开启全部米游币签到' + (cron === DEFAULT_CRON ? '，每天凌晨 2 点开始' : '，按锅巴设置时间执行') + '\n自动读取 bot 保存的全部存活账号，定时推送范围：' + signTargetLabel(config(), 'bbs_coin_push_targets', route) + '；没有 CK 的账号直接跳过，CK 失效先刷新，确认仍失效后清除。\n发送 #关闭全部米游币签到 停用。', quoteEnabled())
    return true
  }

  async off(e) {
    if (!this._masterGroup(e)) return true
    const subs = loadSubs(), bot = subscriptionRoute(e).bot
    if (!subs.all[bot]) { await e.reply('当前机器人尚未开启全部米游币签到', quoteEnabled()); return true }
    delete subs.all[bot]
    if (!saveSubs(subs)) { await e.reply('保存米游币签到设置失败，请稍后重试', quoteEnabled()); return true }
    await e.reply('已关闭全部米游币签到', quoteEnabled())
    return true
  }

  async listSubs(e) {
    if (this._groupOnly(e)) return true
    const sub = loadSubs().all[String(e.self_id ?? e.bot?.uin ?? '')]
    await e.reply(sub ? '全部米游币签到：已开启\n执行时间：' + (config().bbs_coin_cron || DEFAULT_CRON) + '\n推送范围：' + signTargetLabel(config(), 'bbs_coin_push_targets', sub) : '全部米游币签到：未开启\n请机器人主人发送 #开启全部米游币签到。', quoteEnabled())
    return true
  }

  async _withLock(fn, e = null) {
    while (running.has(pluginDir)) {
      if (e) { await e.reply('签到任务正在执行，请稍后重试', quoteEnabled()); return true }
      await running.get(pluginDir)
    }
    if (!taskIsCurrent() || config().bbs_coin_enable === false) return false
    let release
    running.set(pluginDir, new Promise(resolve => { release = resolve }))
    try { return await fn() } finally { running.delete(pluginDir); release() }
  }

  // -------- 查余额 --------
  async balance(e) {
    if (this._groupOnly(e)) return true
    const accounts = await listBbsAccounts(e.user_id, e)
    if (!accounts.length) {
      e.reply('没有可用的米游社账号，请先【#扫码登录】~', quoteEnabled())
      return true
    }
    const lines = ['💰 米游币余额：']
    for (const acc of accounts) {
      const r = await queryCoin(acc)
      lines.push(
        r.ok
          ? `· ${acc.stuid}：${r.total} 币，今日已获得 ${r.todayTotal}，还可获取 ${r.canGet}`
          : `· ${acc.stuid}：${r.msg}`,
      )
    }
    e.reply(lines.join('\n'), quoteEnabled())
    return true
  }

  // -------- 立即执行 --------
  async runNow(e) {
    if (this._groupOnly(e) || this._disabled(e)) return true
    return this._withLock(() => (e.isMaster ? this._runAllNowInner(e) : this._runNowInner(e)), e)
  }

  /** 主人手动全量：与定时任务共用发现、去重、刷新和汇总，只把结果回给发起人。 */
  async _runAllNowInner(e) {
    const route = subscriptionRoute(e)
    await e.reply('开始全部米游币签到，正在读取 bot 保存的全部账号，请稍候…', quoteEnabled())
    try {
      await this.runGlobal(route, new Map(), { manual: e })
    } catch (error) {
      logger?.error?.('[xhh-TL][米游币] 手动全量签到失败：' + error.message)
      await e.reply('全部米游币签到执行失败，请稍后重试；已完成的签到不会撤销', quoteEnabled())
    }
    return true
  }

  async _runNowInner(e) {
    const user = await createUser(e.user_id, e)
    const accounts = (await listBbsAccounts(e.user_id, e, user)).filter(account => signCookieFor(user, account.stuid))
    if (!accounts.length) {
      e.reply(
        '没有可用的米游社账号，请先【#扫码登录】~',
        true,
      )
      return true
    }

    const games = resolveGames()
    e.reply(
      `开始米游币任务：${accounts.length} 个账号（任一版块签到即拿满），请稍候~`,
      true,
    )

    const results = await this.runAccounts(accounts, games, e)
    const lines = ['米游币任务结果：']
    for (const r of results) {
      if (r.code === 'ok' || r.code === 'done') {
        const row = r.rows[0]
        const tag = row ? `${row.name}${row.signed ? '✓' : '✗'}${row.err ? `(${row.err})` : ''}` : ''
        // pending = 签到成功但米游社还没结账，这时报币数会误导（见 bbsCoinClient 复查段）
        const amount = r.pending ? '已签到，收益稍后到账' : `今日已获得 ${r.gained} 币，共 ${r.after}`
        lines.push(`· ${r.stuid}：${amount}${tag ? `\n  ${tag}` : ''}`)
      } else {
        lines.push(`· ${r.stuid}：${r.msg}`)
      }
    }
    e.reply(lines.join('\n'), quoteEnabled())
    return true
  }

  /** 逐账号跑任务，账号间留间隔 */
  async runAccounts(accounts, games, e = null, current = () => true) {
    const results = []
    for (const acc of accounts) {
      if (!taskIsCurrent() || !current() || config().bbs_coin_enable === false) break
      try {
        const qq = String(acc.ownerQq || e?.originalUserId || e?.user_id || '')
        const user = await createUser(qq, e)
        if (!signCookieFor(user, acc.stuid)) continue
        const status = await checkSignCookie(user, acc.stuid, { e, qq })
        if (status.skipped) continue
        if (!status.ok) {
          results.push({ code: 'expired', msg: status.res?._xhhCkDeleted ? '登录凭据刷新后仍失效，已移除 CK，请重新【#扫码登录】' : '暂时无法恢复登录状态，请稍后重试', stuid: acc.stuid, rows: [] })
          continue
        }
        let result = await runCoinTask(acc, { games, e })
        // 社区权限不足与网络未知均保留 CK；只有通行证明确失效才进入刷新/清理。
        if (result.code === 'expired' && result.authState === 'expired') {
          let after = result
          const recovered = await retrySignCookie({ retcode: -100, message: '登录状态失效' }, {
            e, qq, cookie: status.cookie,
            retry: async () => {
              const fresh = (await listBbsAccounts(qq, e, user)).find(account => String(account.stuid) === String(acc.stuid))
              if (!fresh) return { retcode: 1, message: '暂无社区任务凭据' }
              after = await runCoinTask(fresh, { games, e })
              return after.code === 'ok' || after.code === 'done' ? { retcode: 0 }
                : after.authState === 'expired' ? { retcode: -100, message: '登录状态失效' }
                  : { retcode: 1, message: '社区任务暂不可用' }
            },
          })
          result = recovered._xhhCkDeleted
            ? { ...after, code: 'expired', msg: '登录凭据刷新后仍失效，已移除 CK，请重新【#扫码登录】' } : after
        }
        results.push(result)
      } catch (err) {
        logger?.error?.(`[xhh-TL][米游币] ${acc.stuid} 任务异常: ${err.message}`)
        results.push({ code: 'fail', msg: '任务异常', stuid: acc.stuid, rows: [], gained: 0, after: 0, pending: false })
      }
      // 账号间间隔，降低风控
      await new Promise((r) => setTimeout(r, 2000 + Math.floor(Math.random() * 2000)))
    }
    return results
  }

  // ============ 全部账号自动任务 ============
  async runAll() {
    if (config().bbs_coin_enable === false) return
    return this._withLock(async () => {
      const cache = new Map()
      for (const route of Object.values(loadSubs().all)) {
        if (!taskIsCurrent()) break
        try { await this.runGlobal(route, cache) }
        catch (error) { logger?.error?.('[xhh-TL][米游币] 全量任务失败：' + error.message) }
      }
    })
  }

  async runGlobal(route, cache = new Map(), { manual = null } = {}) {
    // 手动全量不依赖自动计划记录，但仍受模块开关和热重载约束。
    const current = () => taskIsCurrent() && config().bbs_coin_enable !== false && (!!manual || subscriptionMatches(loadSubs().all[route.bot], route))
    const games = resolveGames(), start = Date.now(), accounts = new Map(), missing = new Map()
    const agg = { participants: new Set(), gained: 0, totalCoin: 0, failed: 0, pending: 0, signedAcc: 0, alreadyAcc: 0, missing: 0, readErrors: 0, cleanedStokens: 0, rows: {} }
    for (const game of games) agg.rows[game] = { signed: 0, err: 0 }
    for (const qq of await listBbsOwners()) {
      if (!current()) return
      try {
        // Users.ltuids is authoritative for unbinds. Skip orphan-only owners before
        // loading stoken YAML, and reuse the same snapshot in account discovery.
        let binding = null
        try { binding = await getAliveMysIds(qq) } catch (_) {}
        if (binding?.hasRow && !binding.ids?.size) continue
        const event = this.makeFakeE(qq, route.group, { ...route, user: qq, account: qq })
        const user = await createUser(qq, event)
        for (const [id, mys] of Object.entries(user.mysUsers || {})) {
          if (signCookieFor(user, id)) missing.set(String(id), qq)
        }
        for (const acc of await listBbsAccounts(qq, event, user, binding)) {
          if (!signCookieFor(user, acc.stuid)) continue
          const id = String(acc.stuid), prior = accounts.get(id)
          if (!prior) accounts.set(id, { account: { ...acc, ownerQq: String(qq), owners: [String(qq)], alts: [...(acc.alts || [])] }, event, qq })
          else {
            prior.account.owners ||= [String(prior.account.ownerQq || prior.qq)].filter(Boolean)
            if (!prior.account.owners.includes(String(qq))) prior.account.owners.push(String(qq))
            const cookies = new Set([prior.account.cookie, ...prior.account.alts.map(a => a.cookie)])
            for (const candidate of [acc, ...(acc.alts || [])]) if (!cookies.has(candidate.cookie)) {
              const { alts, ...credential } = candidate
              prior.account.alts.push(credential); cookies.add(candidate.cookie)
            }
          }
        }
      } catch (error) { agg.readErrors++; logger?.warn?.('[xhh-TL][米游币] 账号读取失败：' + (error?.name || 'Error')) }
    }
    for (const [id, qq] of missing) if (!accounts.has(id)) { agg.missing++; agg.failed++; agg.rows[games[0]].err++; agg.participants.add(String(qq)) }
    for (const [id, item] of accounts) {
      if (!current()) return
      agg.participants.add(String(item.qq))
      let result = cache.get(id)
      if (!result) {
        const results = await this.runAccounts([item.account], games, item.event, current)
        if (!results.length) { if (!current()) return; continue }
        result = results[0]; cache.set(id, result)
      }
      this._tallyCoin(agg, result)
    }
    if (!current()) return
    let ownerNoticeSubmitted = true
    if (!manual && agg.cleanedStokens) ownerNoticeSubmitted = await this._notifyOwnerCredentialCleanup(route, agg.cleanedStokens, current)
    if (!current()) return
    const ownerNotice = !manual && agg.cleanedStokens
      ? ownerNoticeSubmitted ? '失效凭据清理提示私聊发送请求已提交给主人。' : '失效凭据清理提示私聊发送未成功，请检查主人好友和投递能力。'
      : ''
    const text = (manual ? '全部账号米游币签到完成：新签到 ' : '全部米游币签到完成：新签到 ') + agg.signedAcc + '，已完成 ' + agg.alreadyAcc + '，失败 ' + agg.failed + (agg.cleanedStokens ? '；已清理失效 stoken ' + agg.cleanedStokens + ' 份' : '') + '；缺少登录凭据 ' + agg.missing + '，账号读取失败 ' + agg.readErrors + '。' + ownerNotice
    const image = await this.buildReport(agg, games, this._fmtCost(Date.now() - start)).catch(error => {
      logger?.error?.('[xhh-TL][米游币] 汇总渲染失败：' + error.name)
    })
    if (manual) {
      let sent = false
      if (image) {
        try { sent = (await replyImage(manual, image, quoteEnabled())) !== false }
        catch (error) { logger?.warn?.('[xhh-TL][米游币] 手动汇总图回复失败：' + error.name) }
      }
      if (!sent || agg.readErrors) await manual.reply(text, quoteEnabled())
      return
    }
    await pushSignSummary({key:'bbs_coin_push_targets', route, current, image, text, supplement: !ownerNoticeSubmitted && agg.cleanedStokens > 0})
  }

  /** 定时清理失效 stoken 后，仅把状态私聊给主人；不将凭据或账号号回退到群。 */
  async _notifyOwnerCredentialCleanup(route, count, current) {
    const recipient = String(route?.account || route?.user || '')
    if (!recipient || !route?.bot || !taskIsCurrent() || !current()) return false
    try {
      const bot = resolveDeliveryBot(route.bot, route.group)
      const friend = await bot.pickFriend?.(protocolId(recipient))
      if (typeof friend?.sendMsg !== 'function') throw new Error('主人私聊不可用')
      const text = `米游币签到已清理 ${count} 份确认失效的 stoken，后续不再反复尝试；对应账号需重新扫码登录。`
      if (!taskIsCurrent() || !current()) return false
      const receipt = await friend.sendMsg(text)
      if (deliveryRejected(receipt)) throw new Error('主人私聊发送失败')
      logger?.mark?.('[xhh-TL][米游币] 已提交失效 stoken 清理提示给主人私聊')
      return true
    } catch (error) {
      logger?.warn?.(`[xhh-TL][米游币] 失效 stoken 清理提示私发失败：${error?.name || 'Error'}`)
      return false
    }
  }

  _tallyCoin(agg, r) {
    if (r.code === 'ok' || r.code === 'done') {
      agg.gained += r.gained || 0
      agg.totalCoin += r.after || 0
      if (r.pending) agg.pending++
      // done = 今日已签满，本次一条签到请求都没发；签到返回 -5003 的同理
      if (r.code === 'done') agg.alreadyAcc++
      else if ((r.rows || []).some((x) => x.signed && !x.already)) agg.signedAcc++
      else if ((r.rows || []).some((x) => x.already)) agg.alreadyAcc++
    } else {
      agg.failed++
      agg.cleanedStokens += Number(r.cleanedStokens || 0)
      logger?.mark?.(`[xhh-TL][米游币] ${r.stuid} 失败(${r.code})：${r.msg || '未知'}`)
    }
    for (const row of r.rows || []) {
      const bucket = agg.rows[row.game]
      if (!bucket) continue
      if (row.signed) bucket.signed++
      if (row.err && row.err !== '已签过') bucket.err++
    }
  }

  /** 毫秒 → “X小时Y分Z秒” */
  _fmtCost(ms) {
    const s = Math.max(0, Math.round(ms / 1000))
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    let out = ''
    if (h) out += `${h}小时`
    if (h || m) out += `${m}分`
    out += `${sec}秒`
    return out
  }

  /** 每轮只渲染一次米游币汇总图 */
  async buildReport(agg, games, totalCost) {
    // 配置里开了哪些版块就画哪些行，全 0 的也照画。
    // 早先会把「一件事没做」的行 continue 掉、行空则整张图不发，
    // 结果「今日已拿满」和「任务没触发」在群里长得一模一样，只能翻日志分辨。
    const rows = []
    for (const game of games) {
      const b = agg.rows[game]
      if (!b) continue
      rows.push({
        name: FORUMS[game].name,
        icon: toFileUrl(path.join(pluginDir, 'resources', GAME_ICON[game])),
        signed: b.signed,
        err: b.err,
      })
    }
    if (!rows.length) {
      // bbs_coin_games 配置为空或所有订阅者均无可用账号，仍然出图说明情况
      logger?.mark?.(`[xhh-TL][米游币] 无可渲染版块，仍发空图`)
    }

    // 一件事都没做时给一句话说明，免得三行全 0 被当成故障
    let note = ''
    if (!agg.participants.size) {
      note = 'bot 暂无可用米游社账号，请先扫码登录'
    } else if (!rows.length) {
      note = '无可渲染版块，请主人检查米游币版块配置'
    } else {
      const idle = !rows.some((r) => r.signed)
      if (idle) {
        note = agg.failed
          ? '本次未能完成，可发送 #米游币签到 重试'
          : '今日米游币已拿满，无需重复任务'
      } else if (agg.pending) {
        // 签上了但米游社还没结账：数字一时是旧的，得说一句，否则看着像白跑一趟
        note = '米游社结账有延迟，本次收益稍后到账'
      }
    }

    if (agg.cleanedStokens) {
      note = `${agg.cleanedStokens} 份确认失效的 stoken 已从签到候选中清理，请本人重新扫码登录`
    }
    if (agg.missing) note += (note ? '；' : '') + agg.missing + ' 个账号缺少米游币登录凭据，请本人扫码登录'
    if (agg.readErrors) note += (note ? '；' : '') + agg.readErrors + ' 项账号读取失败，请稍后重试'

    const image = await this.renderSummary({
      rows,
      gained: agg.gained,
      totalCoin: agg.totalCoin,
      failed: agg.failed,
      note,
      totalCost,
      signedAcc: agg.signedAcc,
      alreadyAcc: agg.alreadyAcc,
    })
    return image
  }

  /** 组装 renderData 并出图；定时场景借 Runtime 拿 render 能力 */
  async renderSummary({
    rows, gained, totalCoin, failed, note, totalCost, signedAcc = 0, alreadyAcc = 0,
  }) {
    const cfg = config()
    // 主题优先级：米游币 → 自动签到 → 角色持有率 → 全部深渊 → 浅色
    const themeRaw = String(
      cfg.bbs_coin_theme || cfg.auto_sign_theme || cfg.hold_rate_theme || cfg.gs_all_abyss_theme || 'light',
    ).toLowerCase()
    const theme = themeRaw === 'dark' ? 'dark' : 'light'
    // 品牌素材随本模块分发；不依赖可选商城或背景素材模块。
    const mysLogo = toDataUrl(path.join(pluginDir, 'resources/bbs_coin/mys-logo.webp'))
    const mysMascot = toDataUrl(path.join(pluginDir, 'resources/bbs_coin/mys-mascot.png'))
    const fontUrl = toFileUrl(path.join(pluginDir, 'resources/font/NotoSansCJKsc-Regular.ttf'))
    const tplFile = path.join(pluginDir, 'resources/bbs_coin/bbs_coin.html')

    const renderData = {
      theme,
      // 图上「+250」是账号当日合计，得同时给出账号总数才自洽
      accountTotal: signedAcc + alreadyAcc,
      signedAcc,
      alreadyAcc,
      brandArt: toDataUrl(path.join(pluginDir, 'resources/help/icons/spark.webp')),
      mysLogo,
      mysMascot,
      fontUrl,
      gained,
      totalCoin,
      failed,
      note,
      totalCost,
      rows,
      generatedAt: moment().format('MM-DD HH:mm'),
    }

    const fakeE = this.makeFakeE('0', '')
    // reply:false → 只拿 webp buffer，发送由调用方负责
    return (await renderTpl(fakeE, {
      tpl: 'bbs_coin',
      tplFile,
      data: renderData,
      baseScale: 2.0,
      rem: true,
      reply: false,
    })) || null
  }

  /** 构造假 e，供定时场景 render 复用 */
  makeFakeE(qq, groupId, route={}) {
    // 纯渲染不选择发送账号；主动任务必须携带订阅来源。
    if(!groupId){const e={user_id:qq,message:[],msg:'',reply:async()=>false,sender:{nickname:String(qq)}};e.runtime=new Runtime(e);return e}
    return scheduledEvent(qq,groupId,route,Runtime)
  }
}

export default autoBbsCoin

// 关掉 bbs_coin_enable 后，米游币相关指令不再响应
guardModule(autoBbsCoin, 'bbs_coin', ['off', 'on', 'runNow', 'balance', 'listSubs'])
