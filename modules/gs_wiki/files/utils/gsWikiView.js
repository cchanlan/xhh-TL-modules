import { wikiImage } from './gsWikiClient.js'

const TYPES = { WEAPON_SWORD_ONE_HAND: '单手剑', WEAPON_CLAYMORE: '双手剑', WEAPON_POLE: '长柄武器', WEAPON_BOW: '弓', WEAPON_CATALYST: '法器' }
const PROPS = { atk: '基础攻击力', fight_prop_base_attack: '基础攻击力', fight_prop_attack_percent: '攻击力', fight_prop_hp_percent: '生命值', fight_prop_defense_percent: '防御力', fight_prop_critical: '暴击率', fight_prop_critical_hurt: '暴击伤害', fight_prop_charge_efficiency: '元素充能效率', fight_prop_element_mastery: '元素精通', fight_prop_physical_add_hurt: '物理伤害加成' }
const SLOTS = { equip_bracer: '生之花', equip_necklace: '死之羽', equip_shoes: '时之沙', equip_ring: '空之杯', equip_dress: '理之冠' }
const WEEKDAYS = { 1: '周一四日', 2: '周二五日', 3: '周三六日' }
const array = value => Array.isArray(value) ? value : []
export function wikiText(value) {
  if (Array.isArray(value)) return value.map(wikiText).filter(Boolean).join(' / ')
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value)
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\{LAYOUT_[A-Z]+#([^}]*)\}/g, '$1')
    .replace(/\{RUBY#[^}]*\}/g, '')
    .replace(/&(?:nbsp|amp|lt|gt|quot);/g, s => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' })[s])
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
function highlightSegments(text) {
  const str = String(text || '')
  if (!str) return []
  const re = /(\d+(?:\.\d+)?%?(?:\/\d+(?:\.\d+)?%?)+|\d+(?:\.\d+)?%|\d+(?:\.\d+)?(?=秒|层|点|次|枚|个|米))/g
  const out = []
  let last = 0
  for (const m of str.matchAll(re)) {
    if (m.index > last) out.push({ t: str.slice(last, m.index), hi: false })
    out.push({ t: m[0], hi: true })
    last = m.index + m[0].length
  }
  if (last < str.length) out.push({ t: str.slice(last), hi: false })
  return out
}
function formatMora(n) {
  const num = Number(n)
  return Number.isFinite(num) && num > 0 ? num.toLocaleString('en-US') : ''
}
function commonPrefix(list) {
  if (list.length < 2) return ''
  let pre = list[0]
  for (const s of list.slice(1)) {
    let i = 0
    while (i < pre.length && i < s.length && pre[i] === s[i]) i++
    pre = pre.slice(0, i)
  }
  return pre.replace(/[的·\s]+$/, '')
}
function commonSuffix(list) {
  if (list.length < 2) return ''
  const rev = s => [...s].reverse().join('')
  return rev(commonPrefix(list.map(rev))).replace(/^[的·\s]+/, '')
}
function seriesTitle(names) {
  const pre = commonPrefix(names)
  if (pre.length >= 2) return pre + '系列'
  const suf = commonSuffix(names)
  if (suf.length >= 2) return suf + '系列'
  return names[names.length - 1] || ''
}
function textSection(title, text) { const value = wikiText(text); return value ? { title, blocks: [{ type: 'text', text: value }] } : null }
function material(id, count, items, fallback = {}, artifacts = {}) {
  const item = items[String(id)] || {}
  let name = wikiText(item.name || fallback.name)
  if (!name && typeof fallback.icon === 'string') {
    const m = fallback.icon.match(/^UI_RelicIcon_(\d+)_/)
    if (m && artifacts[m[1]]) name = artifacts[m[1]]
  }
  return { name: name || String(id), url: wikiImage(item.icon || fallback.icon), amount: count == null ? '' : String(count) }
}
function weaponStats(data, level, stage) {
  return Object.entries(data.stats_modifier || {}).flatMap(([prop, curve]) => {
    if (!PROPS[prop] || !Number.isFinite(curve.base) || !Number.isFinite(curve.levels?.[level])) return []
    const value = curve.base * curve.levels[level] + Number(data.ascension?.[stage]?.[prop === 'atk' ? 'fight_prop_base_attack' : prop] || 0)
    const integer = ['atk', 'fight_prop_base_attack', 'fight_prop_element_mastery'].includes(prop)
    return [{ label: PROPS[prop], value: integer ? String(Math.round(value)) : (value * 100).toFixed(1) + '%' }]
  })
}
function mergeRefinements(refinements) {
  const rows = Object.entries(refinements || {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([rank, row]) => ({ rank, name: wikiText(row.name), desc: wikiText(row.desc) }))
  if (!rows.length) return { rows, merged: '' }
  const tokens = rows.map(row => row.desc.split(/(\d+(?:\.\d+)?%?)/g))
  if (tokens.every(row => row.length === tokens[0].length && row.every((part, i) => i % 2 || part === tokens[0][i]))) {
    return { rows, merged: tokens[0].map((part, i) => i % 2 && tokens.some(row => row[i] !== part) ? tokens.map(row => row[i]).join('/') : part).join('') }
  }
  return { rows, merged: rows.map(row => '精炼' + row.rank + '阶：' + row.desc).join('\n') }
}
function buildMaterialGroups(rawMaterials, items) {
  const buckets = new Map()
  for (const row of Object.values(rawMaterials || {})) {
    for (const [gi, item] of array(row.mats).entries()) {
      if (!buckets.has(gi)) buckets.set(gi, new Map())
      const map = buckets.get(gi)
      const prev = map.get(item.id)
      const meta = items[String(item.id)] || {}
      map.set(item.id, {
        id: Number(item.id),
        rank: Number(meta.rank || 0),
        name: wikiText(meta.name || item.name) || String(item.id),
        url: wikiImage(meta.icon || item.icon),
        week: meta.week || 0,
        jumps: array(meta.jump_descs).map(wikiText).filter(s => s && !s.includes('占位') && !s.includes('星尘') && !s.includes('礼包')),
        count: (prev?.count || 0) + Number(item.count || 0)
      })
    }
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([gi, map]) => {
    const list = [...map.values()].sort((a, b) => a.rank - b.rank || a.id - b.id)
    const top = list[list.length - 1] || {}
    const weekNum = list.find(x => x.week)?.week || 0
    const weekday = WEEKDAYS[weekNum] || ''
    const dropSrc = list.flatMap(x => x.jumps)[0] || (gi === 0 ? '武器突破秘境' : '世界探索获取')
    return {
      title: seriesTitle(list.map(x => x.name)),
      icon: top.url || '',
      weekday,
      source: dropSrc,
      counts: list.map(x => x.count).join('/'),
      tierIcons: list.map(x => ({ url: x.url, name: x.name, count: x.count }))
    }
  })
}
function weapon(page, view) {
  const { data, items } = page
  const curve = data.stats_modifier?.atk || Object.values(data.stats_modifier || {})[0]
  const curveLimit = Math.max(1, ...Object.keys(curve?.levels || {}).map(Number).filter(Number.isFinite))
  const playableLimit = Math.max(1, ...Object.keys(data.xp_requirements || {}).map(Number).filter(Number.isFinite))
  const level = Math.min(curveLimit, playableLimit > 1 ? playableLimit : 90)
  const stage = Math.max(0, ...Object.keys(data.ascension || {}).map(Number).filter(Number.isFinite))
  const refinements = mergeRefinements(data.refinement)
  const counts = new Map(), stages = []
  let mora = 0
  for (const [step, row] of Object.entries(data.materials || {})) {
    const mats = array(row.mats).map(item => material(item.id, item.count, items, item))
    for (const [group, item] of array(row.mats).entries()) { const old = counts.get(item.id); counts.set(item.id, { ...item, group, count: (old?.count || 0) + Number(item.count || 0) }) }
    mora += Number(row.cost || 0)
    if (row.cost) mats.push(material(202, row.cost, items, { name: '摩拉' }))
    if (mats.length) stages.push({ title: '突破阶段 ' + step, blocks: [{ type: 'materials', items: mats }] })
  }
  const materials = [...counts.values()].sort((a, b) => a.group - b.group || a.id - b.id).map(item => material(item.id, item.count, items, item))
  if (mora) materials.push(material(202, mora, items, { name: '摩拉' }))
  const stats = weaponStats(data, level, stage)
  view.stars = Number(data.rarity || page.entry.raw.rank) || 0
  const type = TYPES[data.weapon_type || page.entry.raw.type] || '武器'
  const effects = refinements.merged ? [refinements.merged] : []
  const gachaArt = wikiImage(String(data.icon || '').replace('EquipIcon', 'Gacha_EquipIcon').replace(/_\{0\}/g, ''))
  const levels = [1, 20, 40, 50, 60, 70, 80, 90].filter(n => n <= level)
  const growth = []
  for (const lv of levels) {
    const idx = [20, 40, 50, 60, 70, 80].indexOf(lv)
    const before = lv === 1 ? 0 : idx >= 0 ? idx : stage
    const values = weaponStats(data, lv, before)
    if (values.length) growth.push([lv + '级', ...values.map(row => row.value)])
    if (idx >= 0 && idx + 1 <= stage) growth.push([lv + '级突破', ...weaponStats(data, lv, idx + 1).map(row => row.value)])
  }
  const briefLevels = [1, 40, 60, 70, 80, 90].filter(n => n <= level)
  const growthBrief = briefLevels.map(lv => {
    const idx = [20, 40, 50, 60, 70, 80].indexOf(lv)
    const st = lv === 1 ? 0 : (idx >= 0 ? Math.min(idx + 1, stage) : stage)
    const vals = weaponStats(data, lv, lv === level ? stage : st)
    return { level: lv + '级', values: vals.map(v => v.value) }
  }).filter(r => r.values.length)
  view.weaponOverview = {
    art: gachaArt || view.hero,
    artIsIcon: !gachaArt || gachaArt === view.hero,
    artLabel: '',
    type,
    level: page.entry.skin ? '武器外观' : level + '级',
    stats,
    effectName: refinements.rows[0]?.name || '',
    effects,
    effectSegments: effects.map(highlightSegments),
    refinementLabel: refinements.rows.length > 1 ? '精炼 1 / 2 / 3 / 4 / 5 阶' : '',
    notes: [],
    recommendations: [],
    materials: materials.filter(item => item.name !== '摩拉'),
    materialGroups: buildMaterialGroups(data.materials, items),
    growthHeaders: ['等级', ...stats.map(s => s.label)],
    growthBrief,
    mora: formatMora(mora),
    extraSections: []
  }
  view.sections.push(textSection('武器描述', data.desc || page.entry.raw.desc))
  if (refinements.rows.length) view.sections.push({ title: '武器效果', blocks: refinements.rows.map(row => ({ type: 'text', text: '精炼' + row.rank + '阶 · ' + row.name + '\n' + row.desc })) })
  if (growth.length) view.sections.push({ title: '成长数值', blocks: [{ type: 'table', headers: ['等级', ...stats.map(row => row.label)], rows: growth }] })
  if (materials.length) view.sections.push({ title: '突破材料合计', blocks: [{ type: 'materials', items: materials }] })
  view.sections.push(...stages)
}
function artifact(page, view) {
  const { data } = page
  const effects = array(data.affix).map((row, i) => {
    const text = wikiText(row.desc)
    return { label: (data.need?.[i] || (i + 1) * 2) + '件套', text, segments: highlightSegments(text) }
  })
  const pieces = Object.entries(SLOTS).flatMap(([key, slot]) => {
    const part = data.parts?.[key]
    return part ? [{ slot, name: wikiText(part.name), url: wikiImage(part.icon), desc: wikiText(part.desc) === '安柏专用' ? '' : wikiText(part.desc) }] : []
  })
  const ranks = array(data.rank).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  view.stars = Math.max(0, ...ranks)
  view.artifactOverview = { ranks, rarity: ranks.map(n => n + '星').join(' / '), effects, pieces, recommendations: [] }
  if (effects.length) view.sections.push({ title: '套装效果', blocks: effects.map(row => ({ type: 'text', text: row.label + '\n' + row.text })) })
  for (const part of pieces) view.sections.push({ title: part.slot + ' · ' + part.name, blocks: [{ type: 'image', url: part.url, caption: part.name }, ...(part.desc ? [{ type: 'text', text: part.desc }] : [])] })
}
const ELEMENTS = { GCG_ELEMENT_VOID: '物理伤害', GCG_ELEMENT_CRYO: '冰元素伤害', GCG_ELEMENT_HYDRO: '水元素伤害', GCG_ELEMENT_PYRO: '火元素伤害', GCG_ELEMENT_ELECTRO: '雷元素伤害', GCG_ELEMENT_ANEMO: '风元素伤害', GCG_ELEMENT_GEO: '岩元素伤害', GCG_ELEMENT_DENDRO: '草元素伤害' }
function cardText(row, references = {}) {
  const text = String(row.desc || '').replace(/\$\[([^\]]+)\]/g, (whole, key) => {
    const value = references[key] ?? row.child?.[key.toLowerCase().replace(/_+/g, '_')]
    if (value == null) return whole
    if (typeof value === 'object') return value.name || whole
    return ELEMENTS[value] || String(value)
  })
  return /\$\[[^\]]+\]/.test(text) ? '' : wikiText(text)
}
function generic(page, view) {
  const { data, items, artifacts, entry, references } = page
  const types = { Character: '角色牌', Action: '行动牌', O: '室外摆设套装', I: '室内摆设套装' }
  const fields = [['type', '类型'], ['type2', '分类'], ['title', '称号'], ['effect', '效果'], ['special', '特色'], ['description', '说明'], ['story', '背景'], ['hp', '生命值'], ['comfort', '洞天仙力'], ['load', '负荷']]
  const rows = fields.map(([key, label]) => ({ label, value: wikiText(types[data[key]] || data[key]) })).filter(row => row.value)
  if (data.recipe?.exp) rows.push({ label: '信任经验', value: String(data.recipe.exp) })
  if (data.recipe?.time) rows.push({ label: '制作时间', value: (data.recipe.time / 3600).toFixed(1).replace(/\.0$/, '') + '小时' })
  if (rows.length) view.sections.push({ title: '基础资料', blocks: [{ type: 'fields', rows }] })
  view.sections.push(textSection('介绍', entry.kind === 'gcg' ? cardText(data, references) : data.desc || data.Desc))
  const sources = [...array(data.source_list), ...array(data.jump_descs), ...(typeof data.source === 'string' ? [data.source] : array(data.source))].map(row => wikiText(typeof row === 'string' ? row : row.desc || row.name)).filter(Boolean)
  if (sources.length) view.sections.push(textSection('获取途径', sources.join('\n')))
  const seenDrops = new Set()
  const drops = []
  for (const row of array(data.reward)) {
    const m = material(row.id, null, items, row, artifacts)
    const key = m.name + '|' + m.url
    if (!seenDrops.has(key)) { seenDrops.add(key); drops.push(m) }
  }
  if (drops.length) view.sections.push({ title: '掉落物品', blocks: [{ type: 'materials', items: drops }] })
  for (const [title, source] of [['制作材料', data.recipe?.items || data.recipe], ['包含摆设', data.units]]) {
    const list = Array.isArray(source) ? source : source && typeof source === 'object' ? Object.entries(source).filter(([id]) => /^\d+$/.test(id)).map(([id, value]) => typeof value === 'number' ? { id, count: value } : { id, ...value }) : []
    const mats = list.filter(row => /^\d+$/.test(String(row.id))).map(row => material(row.id, row.count || row.num, items, row, artifacts))
    if (mats.length) view.sections.push({ title, blocks: [{ type: 'materials', items: mats }] })
  }
  const skillData = data.skills || data.skill || data.talent
  const skills = skillData?.name ? [skillData] : skillData
  if (skills && typeof skills === 'object') for (const row of Object.values(skills)) {
    if (row && typeof row === 'object') view.sections.push(textSection(wikiText(row.name || row.Name) || '技能', entry.kind === 'gcg' ? cardText(row, references) : row.desc || row.Desc || row.description))
  }
  if (entry.kind === 'gcg' && view.detail) {
    const children = new Map()
    const visit = row => { for (const child of Object.values(row.child || {})) if (child && typeof child === 'object' && child.name && !children.has(child.name)) { children.set(child.name, child); visit(child) } }
    visit(data)
    for (const row of Object.values(skills || {})) visit(row)
    for (const row of children.values()) view.sections.push(textSection(wikiText(row.name), cardText(row, references)))
  }
  view.stars = Number(data.rank || data.rarity || entry.raw.rank) || 0
}
export function normalizeWikiPage(page, { detail = false, section = '', category = '' } = {}) {
  if (page?.source !== 'nanoka' || !page.entry || !page.data) throw new Error('Expected nanoka page')
  const { entry, data } = page
  const view = { name: wikiText(entry.name), description: wikiText(data.desc), category,
    hero: wikiImage(data.icon) || entry.icon, stars: 0, kind: entry.kind,
    layout: !detail && !section && ['weapon', 'artifact'].includes(entry.kind) ? entry.kind : 'document',
    detail: detail || Boolean(section), weaponOverview: null, artifactOverview: null, sections: [], availableSections: [],
    unreleased: entry.unreleased }
  if (entry.kind === 'weapon') weapon(page, view)
  else if (entry.kind === 'artifact') artifact(page, view)
  else generic(page, view)
  view.sections = view.sections.filter(Boolean)
  view.availableSections = view.sections.map(row => row.title)
  if (section) view.sections = view.sections.filter(row => row.title === section)
  if (!view.sections.length && !section) view.sections.push({ title: '资料', blocks: [{ type: 'text', text: '该词条暂未提供更多详细资料。' }] })
  return view
}
