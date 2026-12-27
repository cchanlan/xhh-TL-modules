/**
 * 星铁单模式战绩的数据整理（纯函数，不依赖宿主与第三方库）。
 * 视觉与渲染在 modeRenderer.js；拆开是为了能用真实接口数据单独回放验证。
 *
 * 模式：混沌回忆 / 虚构叙事 / 末日幻影 / 异相仲裁。
 * 星启模式是混沌/虚构/末日最高难度的额外关，名称带「星启模式」后缀，
 * 它的额外星单列，不能和普通难度混在一起，也不能因为过滤最高难度而丢掉。
 */
export const MODE_CONFIG = {
  chaos: { label: '混沌回忆', en: 'MEMORY OF CHAOS', api: 'getChallengeChaos' },
  story: { label: '虚构叙事', en: 'PURE FICTION', api: 'getChallengeStory' },
  boss: { label: '末日幻影', en: 'APOCALYPTIC SHADOW', api: 'getChallengeBoss' },
  peak: { label: '异相仲裁', en: 'ANOMALY ARBITRATION', api: 'getChallengePeak' },
}

const ELEM_MAP = {
  physical: 'elem-phy.webp',
  fire: 'elem-fire.webp',
  ice: 'elm-ice.webp',
  lightning: 'elem-elec.webp',
  wind: 'elem-wind.webp',
  quantum: 'elem-auantum.webp',
  imaginary: 'elem-imaginary.webp',
}

export function elemIcon(element) {
  return ELEM_MAP[element] || ''
}

export function timeCalc(t) {
  if (!t) return ''
  const date = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`
  return `${date} ${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`
}

function toNum(val) {
  return Number(val) || 0
}

function peakBossTitle(bossInfo, hardMode) {
  const hardName = String(bossInfo?.hard_mode_name_mi18n || '').trim()
  const base = hardName.replace(/[\s·•・]*绝境$/u, '').trim() || '将杀王棋'
  if (!hardMode) return base
  return /绝境$/.test(hardName) ? hardName : `${base}·绝境`
}

function playedNode(node) {
  return Array.isArray(node?.avatars) && node.avatars.some(a => Number(a?.id) > 0)
}

function pickBuff(node) {
  const buff = node?.buff || node?.maze_buff || (Array.isArray(node?.buff_list) ? node.buff_list[0] : null)
  if (!buff) return null
  return {
    name: buff.name_mi18n || buff.name || '关卡效果',
    desc: buff.desc_mi18n || buff.desc || '',
  }
}

/** 「漆黑残响其十二星启模式」→ { name: '漆黑残响其十二', starMode: true } */
export function splitFloorName(raw) {
  const name = String(raw || '').trim()
  const m = name.match(/^(.*?)(?:[·•・\s]*星启模式)$/)
  return m ? { name: m[1].trim(), starMode: true } : { name, starMode: false }
}

/**
 * 取层规则与 fork 喵一致：
 *  - 混沌回忆：全部 12 层（快速通关层保留，只显示标题行）
 *  - 虚构叙事：最高 4 层
 *  - 末日幻影：全部已打难度
 * 剔除没有任何节点对象的空壳（版本重置/未开启）；快速通关是真实战绩，不能丢。
 */
export function pickFloors(res, tag, type, Character) {
  const all = Array.isArray(res?.all_floor_detail) ? res.all_floor_detail : []
  const hasNodes = f => [f?.node_1, f?.node_2, f?.node_3].some(Boolean)
  const hasPlayed = f => [f?.node_1, f?.node_2, f?.node_3].some(playedNode)
  let floors = all.filter(f => hasNodes(f) && (f?.is_fast || hasPlayed(f)))
  if (tag === 'story') floors = floors.slice(0, 4)
  if (!floors.length) return null
  const normalizeNode = (node, idx) => {
    if (!playedNode(node)) return null
    const avatars = node.avatars.filter(a => Number(a?.id) > 0).map((a) => {
      const char = Character?.get?.(a.id, true)
      if (char) {
        a.name = a.name || char.name
        a.abbr = a.abbr || char.abbr
      }
      return a
    })
    return { ...node, avatars, score: node.score || 0, time: timeCalc(node.challenge_time), buff: pickBuff(node), index: idx }
  }
  const group = tag === 'boss' ? res?.groups?.[0] : res?.groups?.[type - 1]
  const bossIcons = {
    0: group?.upper_boss?.icon,
    1: group?.lower_boss?.icon,
    2: group?.tierce_boss?.icon,
  }
  const floorsOut = floors.map((floor) => {
    const node1 = normalizeNode(floor?.node_1, 0)
    const node2 = normalizeNode(floor?.node_2, 1)
    const node3 = normalizeNode(floor?.node_3, 2)
    const isStory = tag === 'story'
    const isFast = !!floor?.is_fast
    const extraStar = toNum(floor?.extra_star_num)
    const { name, starMode } = splitFloorName(floor?.name)
    const nodes = [node1, node2, node3].map((node, idx) => node ? {
      label: nodeLabel(node.index ?? idx),
      score: tag === 'chaos' ? 0 : toNum(node.score),
      time: node.time || '',
      avatars: node.avatars || [],
      buff: node.buff || null,
      bossIcon: tag === 'boss' ? (bossIcons[node.index ?? idx] || '') : '',
    } : null).filter(Boolean)
    return {
      ...floor,
      name: name || (tag === 'chaos' ? '混沌回忆' : tag === 'story' ? '虚构叙事' : '末日幻影'),
      starMode,
      isFast,
      star: Math.max(0, toNum(floor?.star_num) - extraStar),
      extraStar,
      score: isStory && isFast ? 0 : toNum(node1?.score) + toNum(node2?.score) + toNum(node3?.score),
      roundNum: isStory && isFast ? 0 : floor?.round_num,
      nodes,
    }
  })
  return {
    group: group || {},
    battleNum: res?.battle_num,
    totalStar: toNum(res?.star_num),
    extraStar: toNum(res?.extra_star_num),
    totalScore: res?.score || 0,
    bestFloor: res?.max_floor,
    floors: floorsOut,
  }
}
function normalizePeakAvatars(avatars, Character) {
  return (Array.isArray(avatars) ? avatars : []).map((avatar) => {
    const out = { ...avatar }
    const char = Character?.get?.(out.id, true)
    if (char) {
      out.name = out.name || char.name
      out.abbr = out.abbr || char.abbr
    }
    return out
  })
}

export function peakPayload(res, Character) {
  const record = res?.challenge_peak_records?.[0]
  if (!record?.has_challenge_record) return null
  const bossRecord = record?.boss_record || {}
  const mobRecords = record?.mob_records || []
  const mobInfos = record?.mob_infos || []
  const normalizedRecord = {
    ...record,
    boss_record: {
      ...bossRecord,
      avatars: normalizePeakAvatars(bossRecord.avatars, Character),
    },
    mob_records: mobRecords.map(recordItem => ({
      ...recordItem,
      avatars: normalizePeakAvatars(recordItem?.avatars, Character),
    })),
  }
  const hasBoss = normalizedRecord.boss_record.avatars.some(a => Number(a?.id) > 0)
  const mobs = mobInfos
    .map((info, idx) => ({ info, rec: normalizedRecord.mob_records[idx] || {} }))
    .filter(({ rec }) => Array.isArray(rec?.avatars) && rec.avatars.some(a => Number(a?.id) > 0))
  if (!hasBoss && !mobs.length) return null
  const rankList = ['ChallengePeakRankIconTypeNone', 'ChallengePeakRankIconTypeBronze', 'ChallengePeakRankIconTypeGold', 'ChallengePeakRankIconTypeSilver', 'ChallengePeakRankIconTypeUltra']
  const iconType = rankList.indexOf(res?.challenge_peak_best_record_brief?.challenge_peak_rank_icon_type)
  return {
    record: normalizedRecord,
    iconType: iconType < 0 ? 0 : iconType,
    brief: res?.challenge_peak_best_record_brief || {},
    source: res,
  }
}

export function collectAvatars(tag, payload) {
  const ids = []
  const add = (a) => {
    if (Number(a?.id) > 0 && !ids.includes(a.id)) ids.push(a.id)
  }
  if (tag === 'peak') {
    (payload.record?.boss_record?.avatars || []).forEach(add)
    ;(payload.record?.mob_records || []).forEach(rec => (rec?.avatars || []).forEach(add))
  } else {
    ;(payload?.floors || []).forEach(floor => (floor.nodes || [])
      .forEach(node => (node?.avatars || []).forEach(add)))
  }
  return ids
}

function nodeLabel(idx) {
  return `节点${idx + 1}`
}

/** 单模式数据整理成图鉴风模板需要的结构。 */
export function buildView(tag, data, type) {
  const cfg = MODE_CONFIG[tag]
  const base = { mode: tag, en: cfg.en, title: cfg.label, type }

  if (tag === 'peak') {
    const rec = data.record || {}
    const bossRec = rec.boss_record || {}
    const bossInfo = rec.boss_info || {}
    const brief = data.brief || {}
    const mobs = (rec.mob_infos || []).map((info, idx) => {
      const mob = rec.mob_records?.[idx] || {}
      return {
        name: info.name || `骑士${idx + 1}`,
        isFast: !!mob.is_fast,
        cleared: !!mob.has_challenge_record,
        rounds: mob.has_challenge_record ? mob.round_num : null,
        stars: toNum(mob.star_num),
        time: mob.challenge_time ? timeCalc(mob.challenge_time) : '',
        avatars: Array.isArray(mob.avatars) ? mob.avatars : [],
      }
    })
    const hardMode = !!bossRec.hard_mode
    const bossName = peakBossTitle(bossInfo, hardMode)
    return {
      ...base,
      period: [rec?.group?.game_version ? `${rec.group.game_version}版本更新后` : '', timeCalc(rec?.group?.end_time)].filter(Boolean).join(' ~ '),
      summary: {
        bossStars: toNum(brief.boss_stars ?? bossRec.star_num),
        mobStars: toNum(brief.mob_stars),
        battles: brief.total_battle_num ?? rec.battle_num ?? 0,
      },
      version: rec?.group?.game_version || '',
      boss: {
        name: bossName,
        hardMode: hardMode,
        cleared: !!bossRec.has_challenge_record,
        rounds: bossRec.has_challenge_record ? bossRec.round_num : null,
        stars: toNum(bossRec.star_num),
        time: bossRec.challenge_time ? timeCalc(bossRec.challenge_time) : '',
        avatars: Array.isArray(bossRec.avatars) ? bossRec.avatars : [],
        buff: pickBuff(bossRec),
      },
      knights: mobs,
    }
  }

  const first = data.floors?.[0] || {}
  return {
    ...base,
    period: [timeCalc(data.group?.begin_time), timeCalc(data.group?.end_time)].filter(Boolean).join(' — '),
    summary: {
      stars: toNum(first.star),
      extraStars: toNum(data.extraStar ?? first.extraStar),
      battles: data.battleNum,
      totalRounds: ['chaos', 'story'].includes(tag) && first.roundNum != null ? first.roundNum : null,
      totalScore: tag === 'story' || tag === 'boss' ? data.totalScore || 0 : 0,
      bestFloor: data.bestFloor || '',
    },
    floors: (data.floors || []).map(floor => ({
      name: floor.name || cfg.label,
      starMode: !!floor.starMode,
      isFast: !!floor.isFast,
      rounds: floor.roundNum,
      score: toNum(floor.score),
      stars: toNum(floor.star),
      extraStars: toNum(floor.extraStar),
      nodes: floor.nodes || [],
    })),
  }
}