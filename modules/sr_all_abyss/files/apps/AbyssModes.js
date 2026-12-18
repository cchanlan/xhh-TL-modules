import plugin from '../../../lib/plugins/plugin.js'
import lodash from 'lodash'

import { queryMention } from '../utils/userAvatar.js'
import { eventBot } from '../utils/qqbotImage.js'
import { config } from '../utils/pluginConfig.js'
import { guardModule } from '../utils/modules.js'
import { prepareMysContext } from '../utils/runtimePatch.js'
import {
  MODE_CONFIG,
  pickFloors,
  peakPayload,
  collectAvatars,
  renderMode,
} from './modeRenderer.js'

// miao-plugin 模型（动态导入，和 allAbyssModule 共用同一进程内实例）
let MysApi, Player, Character
let miaoLoaded = false

async function loadMiao() {
  if (miaoLoaded) return true
  try {
    const models = await import('../../miao-plugin/models/index.js')
    MysApi = models.MysApi
    Player = models.Player
    Character = models.Character
    miaoLoaded = true
    return true
  } catch (err) {
    console.error('[xhh-TL][srMode] 加载 miao-plugin 模块失败:', err)
    return false
  }
}

function ensureChallengeMethods(mys) {
  if (!mys) return mys
  if (!mys.getChallengeChaos) {
    mys.getChallengeChaos = async function (type = 1) {
      return await this.getData('spiralAbyss', { schedule_type: type })
    }
  }
  if (!mys.getChallengeStory) {
    mys.getChallengeStory = async function (type = 1) {
      return await this.getData('challengeStory', { schedule_type: type })
    }
  }
  if (!mys.getChallengeBoss) {
    mys.getChallengeBoss = async function (type = 1) {
      return await this.getData('challengeBoss', { schedule_type: type })
    }
  }
  if (!mys.getChallengePeak) {
    mys.getChallengePeak = async function (type = 1) {
      return await this.getData('challengePeak', { schedule_type: type === 2 ? 3 : 1 })
    }
  }
  if (!mys.checkCk) {
    mys.checkCk = async function () {
      try {
        return !!(this.ck || this.ckInfo?.ck)
      } catch (_) {
        return false
      }
    }
  }
  return mys
}

function matchTrailblazerId(playerAvatarIds, apiId) {
  const id = apiId * 1
  const baseId = id % 2 === 0 ? id - 1 : id
  return [baseId, baseId + 1].find(i => playerAvatarIds.includes(i + '')) || apiId
}

/** 把战报ID对齐到账号实际命途，避免开拓者头像/装备查错人。 */
function normalizeIds(player, ids) {
  const owned = player.getAvatarIds()
  lodash.forEach(ids, (a) => {
    if (a?.id > 8000) a.id = matchTrailblazerId(owned, a.id)
  })
}

const MODE_ALIASES = {
  chaos: {
    label: '混沌回忆',
    tag: 'chaos',
    reg: '^(?:\\*|#\\*|#?星铁|#?\\*星铁)(?:本期|上期)?(?:混沌回忆|混沌|忘却之庭|忘却)(?:[ |][0-9]*)?(?:数据)?$',
  },
  story: {
    label: '虚构叙事',
    tag: 'story',
    reg: '^(?:\\*|#\\*|#?星铁|#?\\*星铁)(?:本期|上期)?(?:虚构叙事|虚构|叙事)(?:[ |][0-9]*)?(?:数据)?$',
  },
  boss: {
    label: '末日幻影',
    tag: 'boss',
    reg: '^(?:\\*|#\\*|#?星铁|#?\\*星铁)(?:本期|上期)?(?:末日幻影|末日|幻影)(?:[ |][0-9]*)?(?:数据)?$',
  },
  peak: {
    label: '异相仲裁',
    tag: 'peak',
    reg: '^(?:\\*|#\\*|#?星铁|#?\\*星铁)(?:本期|上期)?(?:异相仲裁|异相|仲裁)(?:[ |][0-9]*)?(?:数据)?$',
  },
}

export class AbyssModes extends plugin {
  constructor() {
    super({
      name: '[小火花]星铁单模式战绩',
      dsc: '星铁混沌/虚构/末日/异相单模式战绩',
      event: 'message',
      priority: config().abyss_priority ?? -98,
      rule: Object.values(MODE_ALIASES).map((mode) => ({
        reg: mode.reg,
        fnc: `query_${mode.tag}`,
      })),
    })
  }

  async query_chaos(e) { return await renderSingle(e, 'chaos') }
  async query_story(e) { return await renderSingle(e, 'story') }
  async query_boss(e) { return await renderSingle(e, 'boss') }
  async query_peak(e) { return await renderSingle(e, 'peak') }
}

async function renderSingle(e, tag) {
  const meta = MODE_CONFIG[tag]
  const mode = MODE_ALIASES[tag]
  try {
    if (!await loadMiao()) {
      e.reply('已知问题，稍后重试')
      return false
    }

    const targetQq = queryMention(e)
    if (targetQq) e.at = String(targetQq)
    const qq = String(targetQq || e.user_id || '')
    let qqname = qq === String(e.user_id) ? (e.sender?.card || e.sender?.nickname || qq) : qq
    if (targetQq && e.group) {
      try {
        const member = e.group.pickMember?.(targetQq)
        qqname = member?.card || member?.nickname || qqname
      } catch (_) {}
    }
    if (targetQq && qqname === qq) {
      try {
        const bot = eventBot(e)
        const info = await bot?.getGroupMemberInfo?.(String(e.group_id), qq)
        qqname = info?.card || info?.nickname || qqname
      } catch (_) {}
    }

    e.isSr = true
    await prepareMysContext(e, 'sr')
    let mys = await MysApi.init(e, 'all')
    if (!mys || !await mys.checkCk()) {
      e.reply(mys ? `UID: ${mys.uid} 登录暂时无法自动恢复，请稍后重试；持续失败请【#扫码登录】` : `请先【#扫码登录】或绑定 CK 后再使用 ${e.original_msg || e.msg || `*${mode.label}`}`)
      return false
    }
    mys = ensureChallengeMethods(mys)

    const uid = mys.uid
    const msg = e.original_msg || e.msg || ''
    const type = /上期/.test(msg) ? 2 : 1
    const player = Player.create(e)
    let payload
    let avatars = {}
    let mysFailed = false

    try {
      const res = tag === 'peak' ? await mys.getChallengePeak(type) : await mys[meta.api](type)
      payload = tag === 'peak' ? peakPayload(res) : pickFloors(res, tag, type, Character)
      if (!payload) {
        e.reply(`暂未获得${type === 2 ? '上期' : '本期'}${mode.label}挑战数据...`)
        return false
      }
      normalizeIds(player, tag === 'peak'
        ? [].concat(payload.record?.boss_record?.avatars || [], ...(payload.record?.mob_records || []).map(r => r?.avatars || []))
        : payload.floors.flatMap(f => (f.nodes || []).flatMap(n => n?.avatars || [])))
      const finalIds = collectAvatars(tag, payload)
      try {
        if (!mys.isSelfCookie) {
          const _mys = await MysApi.init(e, 'cookie')
          if (_mys && await _mys.checkCk()) {
            await player.refreshProfile(2, true)
          }
        } else {
          await player.refreshProfile(2, true)
        }
        await player.refreshTalent(finalIds)
      } catch (err) {
        logger.debug('[xhh-TL][srMode] 刷新角色信息失败:', err.message)
        mysFailed = true
      }
      const avatarData = resolveAvatarData(player, finalIds, Character)
      lodash.forEach(avatarData, (av) => {
        if (!av?.talent) return
        av.talentCount = Object.keys(av.talent).length
        lodash.forEach(av.talent, (t, key) => {
          const talentMaxMap = { a: 7, e: 12, q: 12, t: 12, me: 7, mt: 7, j: 12 }
          t.max = talentMaxMap[key] || 12
        })
      })
      avatars = avatarData
    } catch (err) {
      logger.error('[xhh-TL][srMode] 获取战绩失败:', err)
      e.reply(`${mode.label}查询失败，请稍后重试`)
      return false
    }

    const nickname = payload?.source?.role?.nickname
      || payload?.role?.nickname
      || player.name
      || '开拓者'
    return await renderMode(e, {
      tag,
      type,
      data: payload,
      avatars,
      uid,
      nickname,
      mysFailed,
    })
  } catch (err) {
    console.error('[xhh-TL][srMode] error:', err)
    e.reply(`${mode.label}查询出现错误，请稍后重试`)
    return false
  }
}

/** 与 *全部深渊 共用角色回查逻辑：普通/加强形态只做可逆映射，不猜装备。 */
function resolveAvatarData(player, ids, characters) {
  const requested = [...new Set(ids.map(String))]
  let cached = {}
  try { cached = player.getAvatarData(ids) || {} } catch (_) {}
  const lookup = (data, id) => Array.isArray(data) ? data.find(a => String(a?.id) === id) : data?.[id]
  const read = id => {
    try { return lookup(player.getAvatarData([id]) || {}, id) } catch (_) { return null }
  }
  const weaponImage = row => row?.weapon?.img || row?.weapon?.icon || row?.weapon?.imgs?.icon || ''
  const relicImages = row => Array.isArray(row?.artisSet?.imgs) ? row.artisSet.imgs.filter(Boolean) : []
  const result = {}
  for (const id of requested) {
    const found = lookup(cached, id) || read(id)
    const exact = found && (!found.id || String(found.id) === id) ? found : null
    const row = { ...(exact || {}), id: Number(id) || id }
    if ((!weaponImage(row) || !relicImages(row).length) && typeof characters?.getAltFormId === 'function') {
      try {
        const alternative = String(characters.getAltFormId(Number(id), 'sr') || '')
        const reversible = alternative !== id && /^\d+$/.test(alternative) && String(characters.getAltFormId(Number(alternative), 'sr')) === id
        if (reversible) {
          const sameRole = read(alternative)
          if (sameRole && String(sameRole.id) === alternative) {
            const sources = {}
            if (!weaponImage(row) && weaponImage(sameRole)) {
              row.weapon = { ...sameRole.weapon, img: weaponImage(sameRole) }
              sources.weapon = alternative
            }
            if (!relicImages(row).length && relicImages(sameRole).length) {
              row.artisSet = { ...sameRole.artisSet, imgs: [...relicImages(sameRole)] }
              sources.relics = alternative
            }
            if (Object.keys(sources).length) row.equipmentSources = sources
          }
        }
      } catch (_) {}
    }
    if (row.weapon && weaponImage(row)) row.weapon = { ...row.weapon, img: weaponImage(row) }
    row.equipmentMissing = !weaponImage(row) && !relicImages(row).length
    result[id] = row
  }
  return result
}

export const modeTags = Object.keys(MODE_ALIASES)

// 四个单模式指令共用一个总开关，和 *全部深渊 的 all_abyss 分开。
guardModule(AbyssModes, 'sr_abyss_modes', ['query_chaos', 'query_story', 'query_boss', 'query_peak'])