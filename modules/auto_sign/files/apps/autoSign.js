import { taskIsCurrent } from '../utils/taskLifecycle.js'
import { protocolId, resolveDeliveryBot, subscriptionRoute, scheduledEvent, subscriptionMatches } from '../utils/delivery.js'
/** 米游社签到：保留个人手动签到，主人统一管理全部 CK 的每日自动签到。
 * #全部游戏签到（群友仅本人；主人bot全部账号），#开启全部游戏签到 / #关闭全部游戏签到（仅主人）
 * #原神签到 / #星铁签到 / #绝区零签到 / #星布谷地签到 / #崩坏3签到（个人手动）
 * #签到列表 / #签到状态 / #签到查询（可加“自动”前缀）
 */

import fs from 'fs'
import path from 'path'
import moment from 'moment'
import plugin from '../../../lib/plugins/plugin.js'
import Runtime from '../../../lib/plugins/runtime.js'
import { createUser } from '../utils/userBind.js'
import { getServer } from '../utils/mysClient.js'
import { getAllSignOwners, discoverSignAccounts } from '../utils/allSignAccounts.js'
import { getSignAccounts } from '../utils/signAccounts.js'
import { getHygSignAccounts } from '../utils/hygAccounts.js'
import { getBh3SignAccounts } from '../utils/bh3Accounts.js'
import { signCookieFor } from '../utils/signCookieLifecycle.js'
import { signOne, GAME_LABEL } from '../utils/signClient.js'
import { config, pluginDir, toFileUrl, toDataUrl } from '../utils/pluginConfig.js'
import { signTargetLabel, pushSignSummary } from '../utils/signPush.js'
import { quoteEnabled, replyImage } from '../utils/replyHelper.js'
import { deliveryRejected } from '../utils/qqbotImage.js'
import { renderTpl } from '../utils/render.js'
import { guardModule } from '../utils/modules.js'

const DATA_DIR = path.join(pluginDir, 'data')
const CONFIG_FILE = path.join(DATA_DIR, 'auto_sign.json')

// 全部账号统一在凌晨 2 点开始。
const DEFAULT_CRON = '0 2 * * *'
const LOCK_KEY = Symbol.for('xhh-TL.auto-sign.running.v2')
const running = globalThis[LOCK_KEY] || (globalThis[LOCK_KEY] = new Map())

const GAMES = ['gs', 'sr', 'zzz', 'hyg', 'bh3']

const GAME_ALIAS = {
  gs: '(?:原神|yuanshen|ys)',
  sr: '(?:星铁|崩铁|星穹铁道|xt)',
  zzz: '(?:绝区零|zzz)',
  hyg: '(?:星布谷地|星布|谷地|hyg|planet)',
  bh3: '(?:崩坏3|崩坏三|崩三|bh3)',
}

// 汇总图各游戏行图标（resources/help/icons 下的 logo）
const GAME_ICON = {
  gs: 'help/icons/gs-logo.webp',
  sr: 'help/icons/sr-logo.webp',
  zzz: 'help/icons/zzz.webp',
  hyg: 'auto_sign/hyg.png',
  bh3: 'auto_sign/bh3.png',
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
      const subs = { all: data.all || {} }
      if (GAMES.some(game => Object.hasOwn(data, game)) && !saveSubs(subs)) throw new Error('旧订阅清理失败')
      return subs
    }
  } catch (err) {
    logger?.error?.('[xhh-TL][自动签到] 读取配置失败: ' + err.message)
  }
  return { all: {} }
}

function saveSubs(subs) {
  try {
    ensureDir()
    const temporary = `${CONFIG_FILE}.${process.pid}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(subs, null, 2))
      fs.renameSync(temporary, CONFIG_FILE)
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary) }
    return true
  } catch (err) {
    logger?.error?.(`[xhh-TL][自动签到] 保存配置失败: ${err.message}`)
    return false
  }
}

export class autoSign extends plugin {
  constructor() {
    const cfg = config()
    const cron = cfg.auto_sign_cron || DEFAULT_CRON

    super({
      name: '[小火花]米游社自动签到',
      dsc: '原神/星铁/绝区零/星布谷地/崩坏3 每日自动签到',
      event: 'message',
      priority: -Infinity,
      rule: [
        { reg: '^\\s*#?全部游戏签到\\s*$', fnc: 'signAll' },
        { reg: '^\\s*#?开启全部游戏签到\\s*$', fnc: 'onAll', permission: 'master' },
        { reg: '^\\s*#?关闭全部游戏签到\\s*$', fnc: 'offAll', permission: 'master' },
        // 立即签到
        { reg: `^\\s*#?${GAME_ALIAS.gs}签到\\s*$`, fnc: 'signGs' },
        { reg: `^\\s*#?${GAME_ALIAS.sr}签到\\s*$`, fnc: 'signSr' },
        { reg: `^\\s*#?${GAME_ALIAS.zzz}签到\\s*$`, fnc: 'signZzz' },
        { reg: `^\\s*#?${GAME_ALIAS.hyg}签到\\s*$`, fnc: 'signHyg' },
        { reg: `^\\s*#?${GAME_ALIAS.bh3}签到\\s*$`, fnc: 'signBh3' },
        // 列表
        { reg: '^\\s*#?(?:自动)?签到(?:列表|状态|查询)\\s*$', fnc: 'listSubs' },
      ],
    })

    loadSubs() // 一次性清理旧个人自动签到订阅，不自动开启全量计划。
    this.task = cfg.auto_sign_enable !== false
      ? { name: 'xhh-TL-米游社全部自动签到', cron, fnc: () => this.runAll(), log: false }
      : { name: '', fnc: '', cron: '' }
  }

  // 全量操作仅主人可用；群管理权限不等同于机器人主人。
  _masterGroup(e) {
    if (this._groupOnly(e)) return false
    if (!e.isMaster) { e.reply('仅机器人主人可以管理全部账号签到', quoteEnabled()); return false }
    return true
  }

  async onAll(e) {
    if (!this._masterGroup(e) || this._disabled(e)) return true
    const subs = loadSubs(), route = subscriptionRoute(e)
    subs.all[route.bot] = route
    if (!saveSubs(subs)) { await e.reply('保存自动签到设置失败，请稍后重试', quoteEnabled()); return true }
    const cron = config().auto_sign_cron || DEFAULT_CRON
    await e.reply('已开启全部账号自动签到' + (cron === DEFAULT_CRON ? '，每天凌晨 2 点开始' : '，按锅巴设置的签到时间执行') + '\n自动读取 bot 保存的存活 CK，签到全部支持的游戏角色，定时推送范围：' + signTargetLabel(config(), 'auto_sign_push_targets', route) + '。\n发送 #全部游戏签到 立即执行；#关闭全部游戏签到 停用。', quoteEnabled())
    return true
  }

  async offAll(e) {
    if (!this._masterGroup(e)) return true
    const subs = loadSubs(), bot = subscriptionRoute(e).bot
    if (!subs.all[bot]) { await e.reply('当前机器人尚未开启全部账号自动签到', quoteEnabled()); return true }
    delete subs.all[bot]
    if (!saveSubs(subs)) { await e.reply('保存自动签到设置失败，请稍后重试', quoteEnabled()); return true }
    await e.reply('已关闭全部账号自动签到', quoteEnabled())
    return true
  }

  async _withLock(fn, e = null) {
    while (running.has(pluginDir)) {
      if (e) { await e.reply('签到任务正在执行，请等待本轮完成', quoteEnabled()); return false }
      await running.get(pluginDir)
    }
    if (!taskIsCurrent() || config().auto_sign_enable === false) return false
    let release
    running.set(pluginDir, new Promise(resolve => { release = resolve }))
    try { return await fn() } finally { running.delete(pluginDir); release() }
  }

  async signAll(e) {
    if (this._groupOnly(e) || this._disabled(e)) return true
    await this._withLock(async () => {
      await e.reply(e.isMaster ? '开始全部游戏签到，正在读取 bot 保存的 CK 和游戏角色，请稍候…' : '开始个人全部游戏签到，正在读取你绑定的账号和游戏角色，请稍候…', quoteEnabled())
      try {
        const route = subscriptionRoute(e)
        await this.runGlobal(route, new Map(), e, e.isMaster ? null : route.account)
      }
      catch (error) { logger?.error?.('[xhh-TL][全部游戏签到] 执行失败：' + error.message); await e.reply('全部游戏签到执行失败，请稍后重试；已完成的签到不会撤销', quoteEnabled()) }
    }, e)
    return true
  }

  async runGlobal(route, cache = new Map(), manual = null, personalOwner = null) {
    const current = () => taskIsCurrent() && config().auto_sign_enable !== false && (manual || subscriptionMatches(loadSubs().all[route.bot], route))
    const agg = { games: {} }
    for (const game of GAMES) agg.games[game] = { ok: 0, already: 0, expired: 0, fail: 0 }
    const start = Date.now(), seen = new Set(), roles = new Set(), expiredQqs = new Set()
    let readErrors = 0
    const owners = personalOwner === null ? await getAllSignOwners() : [String(personalOwner)]
    for (const qq of owners) {
      if (!current()) break
      try {
        // 不借用发起主人的 user/account，逐个创建真实 CK 属主上下文。
        const event = this.makeFakeE(qq, route.group, { ...route, user: qq, account: qq })
        const user = await createUser(qq, event)
        const found = await discoverSignAccounts(user, { e: event, qq, seen, current })
        readErrors += found.errors.length
        for (const expiredQq of found.expiredQqs || []) expiredQqs.add(String(expiredQq))
        for (const game of GAMES) {
          if (!current()) break
          const accounts = (found.games[game] || []).filter(a => {
            const key = game + ':' + a.region + ':' + a.uid
            if (roles.has(key)) return false
            roles.add(key); return true
          })
          if (!accounts.length) continue
          const results = await this.signUserGame(event, qq, game, null, { user, found: { accounts, errors: [] }, current, cache })
          for (const result of results) {
            this._tally(agg.games[game], result.code)
            if (result.code === 'expired') expiredQqs.add(String(qq))
          }
        }
      } catch (error) {
        readErrors++
        logger?.warn?.('[xhh-TL][全部游戏签到] 账号读取失败：' + (error?.name || 'Error'))
      }
    }
    if (!current()) return
    const count = Object.values(agg.games).reduce((n, b) => n + b.ok + b.already + b.expired + b.fail, 0)
    const failed = Object.values(agg.games).reduce((n, b) => n + b.expired + b.fail, 0)
    const expiredOwners = [...expiredQqs].filter(Boolean).sort()
    let ownerQqsSubmitted = true
    if (expiredOwners.length) ownerQqsSubmitted = await this._sendExpiredOwnerQqs(route, expiredOwners, current)
    if (!current()) return
    const ownerDetailStatus = expiredOwners.length
      ? ownerQqsSubmitted ? '失效 QQ 清单私聊发送请求已提交给主人。' : '失效 QQ 清单私聊发送未成功，请检查主人好友和投递能力。'
      : ''
    const text = (count ? '全部游戏签到完成：成功 ' + (count - failed) + '，失败 ' + failed + '。' : '本轮没有可签到的游戏角色。') + (readErrors ? '有 ' + readErrors + ' 项账号或角色读取失败，请检查登录状态后重试。' : (!count ? '请先扫码登录并确认账号下有支持的游戏角色。' : '')) + ownerDetailStatus
    const image = await this.buildReport(agg, this._fmtCost(Date.now() - start)).catch(error => {
      logger?.error?.('[xhh-TL][自动签到] 汇总渲染失败：' + error.name)
    })
    if (!current()) return
    if (manual) {
      let sent = false
      if (image) {
        try { sent = (await replyImage(manual, image, quoteEnabled())) !== false }
        catch (error) { logger?.warn?.('[xhh-TL][自动签到] 手动汇总图回复失败：' + error.name) }
      }
      if (!sent || readErrors || !ownerQqsSubmitted) await manual.reply(text, quoteEnabled())
      return
    }
    await pushSignSummary({key:'auto_sign_push_targets', route, current, image, text, supplement:readErrors > 0 || (expiredOwners.length > 0 && !ownerQqsSubmitted)})
  }

  /** 登录失效的属主 QQ 只私发给开启计划/发起全量任务的人，不放进群汇总。 */
  async _sendExpiredOwnerQqs(route, expiredQqs, current) {
    const recipient = String(route?.account || route?.user || '')
    if (!recipient || !route?.bot || !taskIsCurrent() || !current()) return false
    try {
      const bot = resolveDeliveryBot(route.bot, route.group)
      const friend = await bot.pickFriend?.(protocolId(recipient))
      if (typeof friend?.sendMsg !== 'function') throw new Error('主人私聊不可用')
      const text = `全部游戏签到发现登录凭据失效，请对应账号重新扫码登录：\n${expiredQqs.map(qq => `QQ：${qq}`).join('\n')}`
      if (!taskIsCurrent() || !current()) return false
      const receipt = await friend.sendMsg(text)
      if (deliveryRejected(receipt)) throw new Error('主人私聊发送失败')
      logger?.mark?.(`[xhh-TL][自动签到] 已提交 ${expiredQqs.length} 个失效账号 QQ 的主人私聊发送请求`)
      return true
    } catch (error) {
      logger?.warn?.(`[xhh-TL][自动签到] 失效账号 QQ 私发失败：${error?.name || 'Error'}`)
      return false
    }
  }

  _disabled(e) {
    if (config().auto_sign_enable === false) {
      e.reply('自动签到功能已被管理员关闭~', quoteEnabled())
      return true
    }
    return false
  }

  // 签到相关指令一律不支持私聊：仅群内可用
  _groupOnly(e) {
    if (!e.isGroup) {
      e.reply('签到相关功能仅支持在群内使用，请到群里发送该指令~', quoteEnabled())
      return true
    }
    return false
  }

  // -------- 立即签到 --------
  async signGs(e) { return this._signNow(e, 'gs') }
  async signSr(e) { return this._signNow(e, 'sr') }
  async signZzz(e) { return this._signNow(e, 'zzz') }
  async signHyg(e) { return this._signNow(e, 'hyg') }
  async signBh3(e) { return this._signNow(e, 'bh3') }

  async _signNow(e, game) {
    if (this._groupOnly(e) || this._disabled(e)) return true
    await this._withLock(() => this._signNowUnlocked(e, game), e)
    return true
  }

  async _signNowUnlocked(e, game) {
    if (this._groupOnly(e)) return true
    if (this._disabled(e)) return true
    const label = GAME_LABEL[game]
    let results
    try {
      results = await this.signUserGame(e, e.user_id, game, e)
    } catch (err) {
      logger?.error?.(`[xhh-TL][自动签到] 读取账号失败 ${e.user_id}/${game}: ${err.message}`)
      e.reply('读取账号失败，请稍后重试~', quoteEnabled())
      return true
    }
    if (!results.length && game === 'bh3') {
      e.reply('当前已登录的米游社账号没有崩坏3角色，请先进入游戏创建角色，再发送 #崩坏3签到', quoteEnabled())
      return true
    }
    if (!results.length && game === 'hyg') {
      e.reply('当前米游社账号没有星布谷地角色，请先进入游戏创建角色，再发送 #星布谷地签到', quoteEnabled())
      return true
    }
    if (!results.length) {
      e.reply(`你还没有绑定${label}账号，请先【#扫码登录】米游社~`, quoteEnabled())
      return true
    }
    const lines = [`${label}签到结果：`]
    for (const r of results) lines.push(`· ${r.uid}${r.regionName ? `（${r.regionName}）` : ""}：${r.msg}`)
    e.reply(lines.join('\n'), quoteEnabled())
    return true
  }

  // -------- 全量计划状态 --------
  async listSubs(e) {
    if (this._groupOnly(e)) return true
    const route = loadSubs().all[String(e.self_id ?? e.bot?.uin ?? '')]
    await e.reply(route
      ? '全部账号自动签到：已开启\n执行时间：' + (config().auto_sign_cron || DEFAULT_CRON) + '\n推送范围：' + signTargetLabel(config(), 'auto_sign_push_targets', route)
      : '全部账号自动签到：未开启\n请机器人主人发送 #开启全部游戏签到，每天凌晨 2 点开始。', quoteEnabled())
    return true
  }

  /**
   * 对某 QQ 某游戏名下全部绑定 UID 逐个签到。
   * @returns {Promise<Array<{uid,code,msg,game}>>}
   */
  async _accounts(user, game, e, qq) {
    if (game === 'bh3') return getBh3SignAccounts(user, { e, qq })
    return game === 'hyg' ? getHygSignAccounts(user, { e, qq }) : { accounts: getSignAccounts(user, game), errors: [] }
  }

  async signUserGame(e, qq, game, realE = null, prepared = null) {
    const results = []
    const event = realE || e
    const user = prepared?.user || await createUser(qq, event)
    const found = prepared?.found || await this._accounts(user, game, event, qq)
    const accounts = found.accounts
    results.push(...found.errors)
    logger?.debug?.(`[xhh-TL][自动签到] ${qq}/${game} 可签角色=${accounts.map(({ uid, ltuid }) => `${uid}@${ltuid}`).join(',') || '无'}`)
    if (!accounts.length) return results

    for (const { uid, ltuid, ck: boundCk, region, regionName, sourceUid, sourceGame } of accounts) {
      if (!taskIsCurrent() || config().auto_sign_enable === false || (prepared?.current && !prepared.current())) break
      const key = game + ':' + (region || getServer(uid, game)) + ':' + uid
      if (prepared?.cache?.has(key)) { results.push(prepared.cache.get(key)); continue }
      try {
        // 每个角色执行前重读属主，前一个角色已清理的 CK 不会继续参与。
        const liveUser = await createUser(qq, event)
        const ck = signCookieFor(liveUser, ltuid)
        if (!ck) continue
        // 签到撞码时只会走全自动过码服务，定时任务（e 为空）同样有效
        const opts = {
          autoVerifyAddr: config().auto_verify_addr || '',
          e: event, qq, region, bindingUid: sourceUid, bindingGame: sourceGame,
        }
        const r = await signOne(uid, ck, game, opts)
        if (game === 'bh3') { r.region = region; r.regionName = regionName || region }
        prepared?.cache?.set(key, r)
        logger?.debug?.(`[xhh-TL][自动签到] ${qq}/${game} uid=${uid} ltuid=${ltuid} 结果=${r.code}`)
        results.push(r)
      } catch (err) {
        logger?.error?.(`[xhh-TL][自动签到] ${qq}/${uid} 签到异常: ${err.message}`)
        results.push({ uid, code: 'fail', msg: `${GAME_LABEL[game]} 签到异常`, game })
      }
      // 账号间轻微间隔，降低风控
      await new Promise((r) => setTimeout(r, 800 + Math.floor(Math.random() * 700)))
    }
    // 接口失败也必须回报；空列表只表示没有找到绑定，不能吞掉失败后冒充未绑定。
    return results
  }

  // ============ 定时全量签到 ============
  async runAll() {
    if (config().auto_sign_enable === false) return
    return this._withLock(async () => {
      const cache = new Map()
      for (const route of Object.values(loadSubs().all)) {
        if (!taskIsCurrent()) break
        try { await this.runGlobal(route, cache) }
        catch (error) { logger?.error?.('[xhh-TL][全部游戏签到] 定时执行失败：' + error.message) }
      }
    })
  }

  /** 把单条签到结果码累加进该游戏的统计桶 */
  _tally(bucket, code) {
    switch (code) {
      case 'ok': bucket.ok++; break
      case 'already': bucket.already++; break
      case 'expired': bucket.expired++; break
      // captcha / first_bind / fail / 其他 → 统一计失败
      default: bucket.fail++; break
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

  /** 每轮只渲染一次签到汇总图 */
  async buildReport(agg, totalCost) {
    // 只列有签到活动的游戏（任一计数 > 0）
    // 图上只给「成功 / 失败」两列：already（今天已签过）本就是签上了的正常终态，
    // expired（凭证失效）和 fail 一样都是没签上 —— 这也正是下面 unsigned 的口径。
    // 细分（已签 / 失效 / 撞码）留在日志里，不往用户眼前堆。
    const rows = []
    let unsigned = 0
    for (const game of GAMES) {
      const b = agg.games[game]
      const total = b.ok + b.already + b.expired + b.fail
      if (!total) continue
      unsigned += b.expired + b.fail
      rows.push({
        name: GAME_LABEL[game],
        icon: toFileUrl(path.join(pluginDir, 'resources', GAME_ICON[game])),
        ok: b.ok + b.already,
        fail: b.expired + b.fail,
      })
    }
    if (!rows.length) return // 该群本轮无任何可签账号

    const image = await this.renderSummary({ rows, unsigned, totalCost })
    // 图上只剩「成功 / 失败」两列，细分唯一的去处就是这条日志 ——
    // 「凭证失效」和「撞码失败」的处理方式完全不同，排查时必须能分开看
    const detail = GAMES
      .map((g) => [g, agg.games[g]])
      .filter(([, b]) => b.ok + b.already + b.expired + b.fail)
      .map(([g, b]) => `${g} 签上${b.ok}/已签${b.already}/失效${b.expired}/失败${b.fail}`)
      .join('，')
    logger?.mark?.(`[xhh-TL][自动签到] 汇总统计（${rows.length} 个游戏，未签 ${unsigned}${detail ? `；${detail}` : ''}）`)
    return image
  }

  /** 组装 renderData 并出图；定时场景借 Runtime 拿 render 能力 */
  async renderSummary({ rows, unsigned, totalCost }) {
    const cfg = config()
    // 主题优先级：自动签到 → 角色持有率 → 全部深渊 → 浅色（各项可留空逐级回落）
    const themeRaw = String(
      cfg.auto_sign_theme || cfg.hold_rate_theme || cfg.gs_all_abyss_theme || 'light',
    ).toLowerCase()
    const theme = themeRaw === 'dark' ? 'dark' : 'light'
    // 品牌素材随本模块分发；不依赖可选商城或背景素材模块。
    const mysLogo = toDataUrl(path.join(pluginDir, 'resources/auto_sign/mys-logo.webp'))
    const mysMascot = toDataUrl(path.join(pluginDir, 'resources/auto_sign/mys-mascot.png'))
    const fontUrl = toFileUrl(path.join(pluginDir, 'resources/font/NotoSansCJKsc-Regular.ttf'))
    const tplFile = path.join(pluginDir, 'resources/auto_sign/auto_sign.html')

    const renderData = {
      theme,
      brandArt: toDataUrl(path.join(pluginDir, 'resources/help/icons/spark.webp')),
      mysLogo,
      mysMascot,
      fontUrl,
      totalCost,
      unsigned,
      completed: rows.reduce((sum, row) => sum + row.ok, 0),
      roleTotal: rows.reduce((sum, row) => sum + row.ok + row.fail, 0),
      rows,
      generatedAt: moment().format('MM-DD HH:mm'),
    }

    // 定时场景无真实 e，用假 e + Runtime 复用渲染引擎
    const fakeE = this.makeFakeE('0', '')
    // reply:false → 只拿 webp buffer，发送由调用方负责
    return (await renderTpl(fakeE, {
      tpl: 'auto_sign',
      tplFile,
      data: renderData,
      baseScale: 2.0,
      rem: true,
      reply: false,
    })) || null
  }

  /** 构造假 e，供定时场景 createUser/render 复用 */
  makeFakeE(qq, groupId, route={}) {
    // 纯渲染不选择发送账号；主动任务必须携带订阅来源。
    if(!groupId){const e={user_id:qq,message:[],msg:'',reply:async()=>false,sender:{nickname:String(qq)}};e.runtime=new Runtime(e);return e}
    return scheduledEvent(qq,groupId,route,Runtime)
  }
}

export default autoSign

// 关掉 auto_sign_enable 后，签到与自动签到订阅指令都不再响应
guardModule(autoSign, 'auto_sign', [
  'signGs', 'signSr', 'signZzz', 'signHyg', 'signBh3',
  'listSubs', 'signAll', 'onAll', 'offAll',
])
