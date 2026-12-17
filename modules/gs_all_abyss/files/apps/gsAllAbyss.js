import { weaponArt } from '../utils/gsFolio.js'
/**
 * 原神 #全部深渊
 * 合并：深境螺旋 + 幽境危战 + 小剧诗关键关（3/6/8/10 + 圣牌）
 * 战绩手册：只列十二层阵容，保留全期统计
 *
 * 命令：#全部深渊 / 全部深渊
 * 支持 @某人 查询对方数据（头像/昵称显示被@的人）
 */

import moment from 'moment'
import YAML from 'yaml'
import lodash from 'lodash'
import { Character, MysApi, Player, HardChallenge } from '../../miao-plugin/models/index.js'
import { prepareMysContext } from '../utils/runtimePatch.js'
import { config, pluginDir } from '../utils/pluginConfig.js'
import { replyProgress } from '../utils/replyHelper.js'
import { renderTpl } from '../utils/render.js'
import { resolveTargetQq, resolveDisplayName, faceUrl, pickGsBgImage } from '../utils/gsHelper.js'
import { guardModule } from '../utils/modules.js'

function getVal(obj, pathStr) {
  return pathStr.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

/** 角色图：战绩条优先立绘/侧身，队伍卡用头像 */
function resolveCharImgs(id, avatarDataMap = {}) {
  const sid = String(id || '')
  const own = avatarDataMap[sid] || avatarDataMap[Number(sid)] || {}
  let face = own.face || own.qFace || ''
  let gacha = own.gacha || own.splash || own.side || ''
  let name = own.name || own.abbr || sid
  try {
    const char = Character.get(Number(sid)) || Character.get(name)
    if (char) {
      name = char.name || name
      const imgs = char.getImgs?.(own.costume || '') || {}
      face = face || imgs.face || imgs.qFace || char.face || char.qFace || ''
      // 战绩条背景：gacha > splash > side > face
      gacha = gacha || imgs.gacha || imgs.splash || imgs.side || imgs.face || ''
    }
  } catch (_) {}
  return {
    name,
    face: faceUrl(face),
    gacha: faceUrl(gacha || face),
  }
}

function resolveById(id, avatarDataMap = {}, extra = {}) {
  const sid = String(id)
  const own = avatarDataMap[sid] || avatarDataMap[Number(sid)] || {}
  // 优先接口/面板全名，避免 abbr 过短或奇怪（如哥伦比娅→少女）
  let name = extra.name || own.name || own.abbr || sid
  let face = own.face || own.qFace || ''
  let star = own.star || extra.rarity || 4
  let level = extra.level || own.level || 0
  let elem = own.elem || ''
  let cons = extra.cons ?? own.cons
  let gacha = own.gacha || own.splash || ''
  if (sid) {
    try {
      const char = Character.get(Number(sid))
      if (char) {
        // 全名优先；仅当没有中文全名时才用 abbr
        if (!name || name === sid || /^\d+$/.test(name)) {
          name = char.name || char.abbr || name
        } else if (name === char.abbr && char.name) {
          // 已是简称则升为全名，保证「丝柯克」「哥伦比娅」完整
          name = char.name
        }
        const imgs = char.getImgs?.(own.costume || '') || {}
        face = face || imgs.face || imgs.qFace || char.face || char.qFace || ''
        gacha = gacha || imgs.gacha || imgs.splash || imgs.side || ''
        star = char.star || star
        elem = char.elem || elem
      }
    } catch (_) {}
  }
  // 仍是面板 abbr 且能拿到全名
  if (own.name && own.name.length >= (name?.length || 0)) name = own.name

  // 武器：米游社 detail / 面板均可能有
  let weapon = null
  const ow = own.weapon || {}
  if (ow.name || ow.id || ow.img) {
    let wImg = ow.img || ow.icon || ow.imgs?.icon || ''
    weapon = {
      name: ow.name || ow.abbr || '',
      abbr: ow.abbr || ow.name || '',
      level: ow.level,
      affix: ow.affix,
      star: ow.star,
      img: faceUrl(wImg),
      art: weaponArt(ow.name),
    }
  }

  // 圣遗物套装
  let artis = null
  const set = own.artisSet
  if (set && (set.name || set.sName || (Array.isArray(set.names) && set.names.length) || (Array.isArray(set.imgs) && set.imgs.length))) {
    const names = set.names || []
    const imgs = (set.imgs || []).filter(Boolean).slice(0, 2).map(u => faceUrl(u))
    artis = {
      name: set.sName || set.name || names.join('+') || '',
      names,
      imgs,
    }
  }

  // 热度 UP（危战赋光）
  const isUp = !!(own.is_popularity || extra.is_popularity)

  return {
    id: sid,
    name,
    face: faceUrl(face),
    gacha: faceUrl(gacha || face),
    star,
    level,
    elem,
    cons: cons == null || cons === '' ? null : cons,
    typeLabel: extra.typeLabel || '',
    weapon,
    artis,
    isUp,
    talent: {
      a: own.talent?.a?.level ?? own.talent?.a?.original ?? '',
      e: own.talent?.e?.level ?? own.talent?.e?.original ?? '',
      q: own.talent?.q?.level ?? own.talent?.q?.original ?? '',
    },
  }
}

/** 去掉 HTML 色标，压成短词条 */
function cleanDescList(list, max = 8) {
  if (!Array.isArray(list)) return []
  return list
    .map(d => String(d || '')
      .replace(/\\n/g, ' ')
      .replace(/\/n/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim())
    .filter(Boolean)
    // 不截断单条长度，机制全文展示
    .slice(0, max)
}

function intToRoman(num) {
  if (num < 1 || num > 3999) return String(num)
  const thousands = ['', 'M', 'MM', 'MMM']
  const hundreds = ['', 'C', 'CC', 'CCC', 'CD', 'D', 'DC', 'DCC', 'DCCC', 'CM']
  const tens = ['', 'X', 'XX', 'XXX', 'XL', 'L', 'LX', 'LXX', 'LXXX', 'XC']
  const ones = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']
  return (
    thousands[Math.floor(num / 1000)] +
    hundreds[Math.floor((num % 1000) / 100)] +
    tens[Math.floor((num % 100) / 10)] +
    ones[num % 10]
  )
}

function isKeyRound(round) {
  if (!round) return false
  if (round.is_tarot) return true
  return [3, 6, 8, 10].includes(Number(round.round_id))
}

/** 十二层按间展示。出场统计与米游社全期最佳分开计算。 */
function buildAbyssSection(resAbyss, avatarDataMap) {
  if (!resAbyss || !Array.isArray(resAbyss.floors) || !resAbyss.floors.length) {
    return { ok: false, reason: '无深渊数据' }
  }
  const playedFloors = resAbyss.floors.map(f => ({ ...f, levels: (f.levels || []).map(lv => ({ ...lv,
    battles: (lv.battles || []).map(b => ({ ...b, avatars: (b.avatars || []).filter(a => Number(a?.id || a?.avatar_id) > 0) })).filter(b => b.avatars.length),
  })).filter(lv => lv.battles.length) })).filter(f => f.levels.length)
  if (!playedFloors.length) return { ok: false, reason: '无深渊战绩' }
  const floors = playedFloors.filter(f => Number(f.index) === 12)
  const appearances = gsCountAvatars(playedFloors.flatMap(f => (f.levels || []).flatMap(lv =>
    (lv.battles || []).map(b => (b.avatars || []).map(a => resolveById(a.id || a.avatar_id, avatarDataMap, a))))))
  const floorList = floors.map(floor => {
    const levels = (floor.levels || []).map(level => {
      const battles = (level.battles || []).map(battle => {
        const side = Number(battle.index) === 1 ? '上半' : '下半'
        const avatars = (battle.avatars || []).map(a =>
          resolveById(a.id || a.avatar_id, avatarDataMap, {
            level: a.level,
            rarity: a.rarity,
            name: a.name,
          }),
        )
        let time = ''
        if (battle.timestamp) {
          time = moment(new Date(Number(battle.timestamp) * 1000)).format('MM-DD HH:mm')
        }
        return { side, avatars, time }
      })
      const up = battles.find(b => b.side === '上半') || null
      const down = battles.find(b => b.side === '下半') || null
      const starNum = Number(level.star ?? 0) || 0
      const starText = '★'.repeat(Math.min(3, Math.max(0, starNum))) + '☆'.repeat(Math.max(0, 3 - starNum))
      return {
        index: level.index,
        star: starNum,
        starText,
        up,
        down,
        time: up?.time || down?.time || '',
        battles,
      }
    })

    return { index: 12, star: floor.star ?? 0, max_star: floor.max_star ?? 9, levels }
  })

  // 深渊战绩条（米游社 rank）
  const fmtVal = (key, v) => {
    if (v == null || v === '') return '-'
    if (['dmg', 'takeDmg', 'damage', 'take_damage'].includes(key) || key === 'dmg' || key === 'takeDmg') {
      const n = Number(v)
      if (!Number.isFinite(n)) return String(v)
      return n >= 10000 ? `${(n / 10000).toFixed(1)} W` : String(n)
    }
    return `${v}次`
  }
  const pickRank = (arr, key) => {
    const row = Array.isArray(arr) && arr[0] ? arr[0] : null
    if (!row) return null
    const id = row.avatar_id || row.id
    const av = resolveById(id, avatarDataMap, {
      name: row.avatar_name || row.name,
      rarity: row.rarity,
    })
    const imgs = resolveCharImgs(id, avatarDataMap)
    // 战绩条优先立绘；没有就用侧身/头像
    let portrait = av.gacha || imgs.gacha || imgs.face || av.face || ''
    if (!portrait && (row.avatar_icon || row.icon)) {
      portrait = String(row.avatar_icon || row.icon)
      if (!/^https?:\/\//i.test(portrait) && !portrait.startsWith('file://') && !portrait.startsWith('base64://')) {
        portrait = faceUrl(portrait)
      }
    }
    return {
      id,
      title: key,
      value: fmtVal(key, row.value),
      avatar: {
        ...av,
        face: av.face || imgs.face,
        gacha: portrait,
      },
      rawValue: row.value,
    }
  }
  const stats = [
    { key: 'dmg', title: '最强一击', raw: resAbyss.damage_rank },
    { key: 'takeDmg', title: '最高承伤', raw: resAbyss.take_damage_rank },
    { key: 'defeat', title: '最多击破', raw: resAbyss.defeat_rank },
    { key: 'e', title: '元素战技', raw: resAbyss.normal_skill_rank },
    { key: 'q', title: '元素爆发', raw: resAbyss.energy_skill_rank },
  ].map(s => {
    const r = pickRank(s.raw, s.key)
    return r ? { ...r, title: s.title } : null
  }).filter(Boolean) // 有数据就展示；无 face 时 CSS 仍可显示数值卡


  return {
    ok: true,
    schedule: resAbyss.start_time
      ? moment(new Date(Number(resAbyss.start_time) * 1000)).format('M') + '月'
      : (resAbyss.schedule_id ? String(resAbyss.schedule_id) : ''),
    maxFloor: resAbyss.max_floor || '-',
    totalBattle: resAbyss.total_battle_times ?? '-',
    totalStar: resAbyss.total_star ?? resAbyss.floors.reduce((s, f) => s + (Number(f.star) || 0), 0),
    floors: floorList,
    stats,
    appearances,
  }
}

/** 幽境危战：最佳记录 */
function buildHardSection(lvs, popularityList, avatarDataMap) {
  if (!lvs) return { ok: false, reason: '无危战数据' }

  function score(data) {
    if (data?.has_data && data.best && data.challenge?.some(ch => ch.teams?.some(a => Number(a?.avatar_id) > 0))) return (Number(data.best.difficulty) || 0) * 1000 - (Number(data.best.second) || 0)
    return 0
  }
  // 取 single / mp 更优
  const played = [lvs.single, lvs.mp].filter(data => data?.has_data && data.best && data.challenge?.some(ch => ch.teams?.some(a => Number(a?.avatar_id) > 0)))
  if (!played.length) return { ok: false, reason: '无危战通关' }
  const best = played.sort((a, b) => score(b) - score(a))[0]
  lvs = { ...lvs, best: { ...best, challenge: best.challenge.map(ch => ({ ...ch, teams: (ch.teams || []).filter(a => Number(a?.avatar_id) > 0) })).filter(ch => ch.teams.length) } }

  let hc
  try {
    hc = new HardChallenge(lvs, popularityList || [])
  } catch (err) {
    logger.error('[xhh][gsAllAbyss] HardChallenge 解析失败:', err)
    return { ok: false, reason: '危战解析失败' }
  }
  const data = hc.getData()
  // 合并假角色 + 赋光 UP
  let map = { ...avatarDataMap }
  try {
    map = hc.addFakeCharacters(map) || map
  } catch (_) {}
  try {
    if (typeof hc.applyPopularity === 'function') {
      map = hc.applyPopularity(map) || map
    }
  } catch (_) {}

  const challs = (data.challs || []).map(ch => {
    const avatars = (ch.avatars || []).map(a => {
      const av = resolveById(a.avatar_id, map, {
        level: a.level,
        name: a.name, // 接口全名优先
        cons: a.rank,
      })
      // UP 标记
      const mid = map[String(a.avatar_id)] || map[a.avatar_id]
      if (mid?.is_popularity) av.isUp = true
      return av
    })
    const m = ch.monster || {}
    // 完整机制文案（去 HTML 色标，保留多条）
    const descs = cleanDescList(
      Array.isArray(m.desc) ? m.desc : (m.desc ? [m.desc] : []),
      10,
    )
    // best dps
    const best = (ch.best_avatars || []).map((b, i) => {
      const av = resolveById(b.avatar_id, map)
      return {
        title: i === 0 ? '最强一击' : '最高总伤害',
        dps: b.dps,
        avatar: av,
      }
    })
    return {
      name: ch.name,
      second: ch.second,
      monster: {
        name: m.name || ch.name || '未知',
        level: m.level || '',
        icon: m.icon || '',
        descs,
      },
      avatars,
      best,
    }
  })

  if (!challs.some(ch => ch.avatars.length)) return { ok: false, reason: '无危战战绩' }
  const diffMap = { 1: '普通', 2: '进阶', 3: '困难', 4: '险恶', 5: '无畏', 6: '绝境' }
  return {
    ok: true,
    difficulty: data.best?.difficulty,
    difficultyName: diffMap[data.best?.difficulty] || String(data.best?.difficulty || '-'),
    second: data.best?.second ?? '-',
    start_time: data.start_time,
    end_time: data.end_time,
    challs,
  }
}

/** 小剧诗关键关 */
function buildRoleSection(lvs, avatarDataMap) {
  if (!lvs?.has_detail_data) return { ok: false, reason: '无剧诗数据' }
  const rounds = lvs.detail?.rounds_data || []
  const stages = []
  for (const round of rounds) {
    if (!isKeyRound(round) || !round.avatars?.some(a => Number(a?.avatar_id) > 0)) continue
    const isTarot = !!round.is_tarot
    const roundId = Number(round.round_id)
    const tarotNo = Number(round.tarot_serial_no || 0)
    const title = isTarot
      ? `圣牌挑战 ${intToRoman(tarotNo || 1)}`
      : `第 ${roundId} 幕`
    const avatars = (round.avatars || []).filter(a => Number(a?.avatar_id) > 0).map(a => {
      const type = Number(a.avatar_type || 1)
      return resolveById(a.avatar_id, avatarDataMap, {
        level: a.level,
        name: a.name,
        typeLabel: { 1: '', 2: '试用', 3: '助演' }[type] || '',
      })
    })
    const enemies = (round.enemies || []).map(en => ({
      name: en.name || '未知',
      level: en.level || '',
      icon: en.icon || '',
    }))
    let finishTime = ''
    if (round.finish_time) {
      finishTime = moment(new Date(Number(round.finish_time) * 1000)).format('MM-DD HH:mm')
    }
    stages.push({
      key: isTarot ? `t${tarotNo}` : `r${roundId}`,
      title,
      kind: isTarot ? 'tarot' : 'room',
      is_get_medal: !!round.is_get_medal,
      finish_time: finishTime,
      avatars,
      enemies,
    })
  }
  const roomOrder = { 3: 1, 6: 2, 8: 3, 10: 4 }
  stages.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'room' ? -1 : 1
    if (a.kind === 'room') {
      return (roomOrder[Number(a.key.slice(1))] || 99) - (roomOrder[Number(b.key.slice(1))] || 99)
    }
    return a.key.localeCompare(b.key)
  })
  if (!stages.length) return { ok: false, reason: '未打关键关' }

  const stat = lvs.stat || {}
  const difficultyMap = { 1: '简单', 2: '普通', 3: '困难', 4: '卓越', 5: '月谕' }
  return {
    ok: true,
    month: lvs.schedule?.start_date_time?.month || '-',
    difficultyName: difficultyMap[stat.difficulty_id] || '-',
    totalTime: lvs.detail?.fight_statisic?.total_use_time ?? stat.total_use_time ?? '-',
    coin: stat.coin_num ?? '-',
    stages,
  }
}

function gsCountAvatars(lists) {
  const hit = {}
  for (const list of lists) {
    for (const a of list || []) {
      if (!a?.id) continue
      hit[a.id] = hit[a.id] || { id: a.id, n: 0, face: a.face || '', name: a.name || '', star: a.star || 5 }
      hit[a.id].n += 1
      if (!hit[a.id].face) hit[a.id].face = a.face || ''
      if (!hit[a.id].name) hit[a.id].name = a.name || ''
    }
  }
  return lodash.orderBy(Object.values(hit), ['n'], ['desc']).slice(0, 10)
}

function collectAvatarIds(...idLists) {
  const set = new Set()
  for (const list of idLists) {
    for (const id of list || []) if (id) set.add(String(id))
  }
  return [...set]
}

export class gsAllAbyss extends plugin {
  constructor() {
    super({
      name: '[小火花]原神全部深渊',
      dsc: '原神深渊+危战+小剧诗三合一',
      event: 'message',
      // 高于星铁 *全部深渊，优先吃掉 #全部深渊
      priority: config().gs_all_abyss_priority ?? -99,
      rule: [
        {
          // 严格：仅「#全部深渊」或「全部深渊」（@ 由消息段处理）
          reg: '^\\s*#?全部深渊\\s*$',
          fnc: 'query',
        },
      ],
    })
  }

  async query(e) {
    if (config().gs_all_abyss === false) return false
    const raw = String(e.original_msg || e.msg || '').trim()
    // 二次校验：去掉空白后必须是 全部深渊 / #全部深渊
    if (!/^#?全部深渊$/.test(raw)) return false

    // @ 他人：数据与头像/昵称都用被@的人
    const targetQq = resolveTargetQq(e)
    if (targetQq) e.at = targetQq

    const periodText = '本期'

    await replyProgress(e, `正在获取${periodText}原神全部深渊…`)

    await prepareMysContext(e, 'gs')
    const mys = await MysApi.init(e, 'cookie')
    if (!mys || !await mys.checkCk()) {
      return e.reply(
        mys
          ? `UID: ${mys.uid} 登录暂时无法自动恢复，请稍后重试；持续失败请【#扫码登录】`
          : '请先【#扫码登录】后再使用 #全部深渊',
      )
    }
    const uid = mys.uid
    const player = Player.create(e)

    // 并行拉三类数据 + 角色列表
    let resAbyss, resHard, resHardPop, resRole, resDetail
    try {
      ;[resAbyss, resHard, resHardPop, resRole, resDetail] = await Promise.all([
        mys.getSpiralAbyss(1).catch(err => {
          logger.error('[xhh][gsAllAbyss] 深渊失败:', err)
          return null
        }),
        mys.getHardChallenge().catch(err => {
          logger.error('[xhh][gsAllAbyss] 危战失败:', err)
          return null
        }),
        mys.getHardChallengePopularity().catch(() => null),
        mys.getRoleCombat(true).catch(err => {
          logger.error('[xhh][gsAllAbyss] 剧诗失败:', err)
          return null
        }),
        mys.getCharacter().catch(() => null),
      ])
    } catch (err) {
      logger.error('[xhh][gsAllAbyss] 拉取失败:', err)
      return e.reply(`获取失败，请稍后重试`)
    }

    if (resDetail?.avatars?.length > 3) {
      try {
        delete resDetail._res
        player.setMysCharData(resDetail)
      } catch (_) {}
    }

    const hardLvs = getVal(resHard, 'data.0')
    const roleLvs = getVal(resRole, 'data.0')
    // 收集角色 id，统一取面板（含圣遗物套装需要 detail）
    const abyssIds = []
    if (resAbyss?.floors) {
      for (const f of resAbyss.floors) {
        for (const lv of f.levels || []) {
          for (const b of lv.battles || []) {
            for (const a of b.avatars || []) abyssIds.push(a.id || a.avatar_id)
          }
        }
      }
    }
    const hardIds = []
    if (hardLvs?.best?.challenge || hardLvs?.single?.best?.challenge || hardLvs?.mp?.best?.challenge) {
      const pickChalls = (node) => {
        for (const c of node?.challenge || node?.best?.challenge || []) {
          for (const t of c.teams || []) hardIds.push(t.avatar_id)
        }
      }
      pickChalls(hardLvs.single)
      pickChalls(hardLvs.mp)
      pickChalls(hardLvs.best)
    }
    const roleIds = []
    for (const r of roleLvs?.detail?.rounds_data || []) {
      if (!isKeyRound(r)) continue
      for (const a of r.avatars || []) {
        if (Number(a.avatar_type) === 1) roleIds.push(a.avatar_id)
      }
    }

    const allIds = collectAvatarIds(abyssIds, hardIds, roleIds)
    let avatarDataMap = {}
    try {
      // 先刷 mys 角色详情（含武器/圣遗物 mysArtis），再取 getDetail
      if (allIds.length) {
        try {
          // detail: 强制刷新 mys 详情；talent 天赋
          await player.refresh({
            detail: 1,
            talent: 1,
            ids: allIds,
          })
        } catch (err) {
          logger.debug('[xhh][gsAllAbyss] refresh detail 失败:', err?.message)
          try { await player.refreshTalent(allIds) } catch (_) {}
        }
      }

      // 优先用 refreshAndGetAvatarData 组装（含 artisSet）
      try {
        const ret = await player.refreshAndGetAvatarData({
          ids: allIds,
          detail: 0, // 刚刷过
          talent: 0,
          rank: false,
          materials: false,
          retType: 'object',
          sort: false,
        }, 'gs')
        if (ret && typeof ret === 'object') {
          for (const [k, v] of Object.entries(ret)) avatarDataMap[String(k)] = v
        }
      } catch (_) {
        const rawMap = player.getAvatarData(allIds) || {}
        if (Array.isArray(rawMap)) {
          for (const a of rawMap) avatarDataMap[String(a.id)] = a
        } else {
          for (const [k, v] of Object.entries(rawMap)) avatarDataMap[String(k)] = v
        }
      }

      // 补：对 map 里仍无 artisSet 的角色，从 Avatar 实例再取一次
      for (const id of allIds) {
        const sid = String(id)
        const cur = avatarDataMap[sid]
        if (cur?.artisSet?.names?.length || cur?.artisSet?.imgs?.length) continue
        try {
          const av = player.getAvatar?.(id) || player.getAvatar?.(Number(id))
          if (!av) continue
          const ds = av.getDetail?.() || {}
          // getDetail 已含 artisSet getter
          if (!ds.face && av.char) {
            const imgs = av.char.getImgs?.(av.costume) || {}
            ds.face = imgs.face || imgs.qFace
          }
          avatarDataMap[sid] = { ...(cur || {}), ...ds }
        } catch (_) {}
      }
    } catch (err) {
      logger.debug('[xhh][gsAllAbyss] 角色面板失败:', err?.message)
    }

    const abyss = buildAbyssSection(resAbyss, avatarDataMap)
    const hard = buildHardSection(
      hardLvs,
      resHardPop?.avatar_list || resHardPop?.data?.avatar_list || [],
      avatarDataMap,
    )
    const role = buildRoleSection(roleLvs, avatarDataMap)

    if (!abyss.ok && !hard.ok && !role.ok) {
      return e.reply(`暂未获得${periodText}深渊 / 危战 / 剧诗数据…`)
    }

    const qq = targetQq || e.user_id || e.sender?.user_id || ''
    const qqname = await resolveDisplayName(e, qq)
    const bgImage = pickGsBgImage('xhh-TL/gsAllAbyss')
    // 毛玻璃主题：light=初版浅色玻璃 / dark=深色半透明（锅巴可配）
    const themeRaw = String(config().gs_all_abyss_theme || 'light').toLowerCase()
    const theme = themeRaw === 'dark' ? 'dark' : 'light'
    const tplFile = pluginDir + '/resources/gs_all_abyss/gs_all_abyss.html'

    const renderData = {
      periodText,
      uid,
      qq,
      qqname,
      bgImage,
      theme,
      generatedAt: moment().format('MM-DD HH:mm'),
      abyss,
      hard,
      role,
      modeCount: [abyss, hard, role].filter(section => section.ok).length,

    }

    return renderTpl(e, {
      tpl: 'gs_all_abyss',
      tplFile,
      data: renderData,
      baseScale: 1,
      rem: true,
    })
  }
}

// 关掉 gs_all_abyss 后 #全部深渊 不再响应
guardModule(gsAllAbyss, 'gs_all_abyss', ['query'])
