const paths = { Warrior: '毁灭', Rogue: '巡猎', Mage: '智识', Shaman: '同谐', Warlock: '虚无', Knight: '存护', Priest: '丰饶', Memory: '记忆', Elation: '欢愉' }
const types = { Mission: '任务物品', Book: '阅读物', Food: '消耗品', Formula: '配方', TracePath: '行迹材料', ComposeMaterial: '合成材料', Material: '材料', CommonMonsterDrop: '培养材料', AvatarRank: '角色晋阶材料', Gift: '礼包', WeeklyMonsterDrop: '历战余响材料', FindChest: '探索道具', RelicExp: '遗器经验', Virtual: '货币', AvatarExp: '角色经验', EquipmentExp: '光锥经验' }
const rarities = { Normal: 1, NotNormal: 2, Rare: 3, VeryRare: 4, SuperRare: 5 }
const slots = ['头部', '手部', '躯干', '脚部', '位面球', '连结绳']
const clean = text => String(text ?? '').replace(/<\/?(?:color|unbreak|i|s|align|b)(?:=[^>]*)?>/gi, '')
  .replace(/\{F#([^}]+)\}\{M#[^}]+\}/g, '$1').replace(/\{RUBY_[BE]#[^}]*\}/g, '')
  .replace(/\\n/g, '\n').replace(/\n{2,}/g, '\n').replace(/\{NICKNAME\}/g, '开拓者').replace(/\{(?:TEXTJOIN|TextID)#[^}]+\}/g, '…').trim()
const parameter = /#(\d+)\[(?:i|f\d+)\](%?)/g
function formatValue(value, pct) {
  if (!Number.isFinite(value)) return '—'
  // 部分 [i] 在中间叠影仍有小数，如 7.5 点能量。仅消除浮点误差。
  return Number((value * (pct ? 100 : 1)).toFixed(6)) + pct
}
function effect(desc, params) {
  return clean(desc).replace(parameter, (_, n, pct) => formatValue(params?.[Number(n) - 1], pct))
}

// 按参数序号标明同一技能里的不同触发条件，表格顺序仍跟随正文。
const statNames = {
  20010: { 1: '生命回复' }, 20017: { 1: '生命回复' }, 20018: { 1: '附加伤害倍率' },
  21014: { 2: '抵抗转治疗', 3: '治疗量上限' }, 21016: { 3: '持续伤害倍率' },
  21023: { 1: '已损生命回复' }, 21028: { 2: '生命回复' }, 21029: { 1: '附加伤害倍率' },
  21030: { 2: '防御转伤害' }, 21033: { 2: '攻击转治疗' }, 21035: { 2: '生命回复' },
  21039: { 3: '每档增伤', 4: '增伤上限' }, 21061: { 3: '目标易伤' },
  22005: { 2: '每层攻击力' }, 22006: { 2: '全体增伤', 3: '强化普攻增伤' },
  23001: { 3: '普攻战技增伤', 4: '终结技暴伤' }, 23002: { 2: '攻击转治疗' },
  23006: { 1: '游丝伤害倍率' }, 23010: { 2: '战技终结技增伤', 3: '追加攻击增伤' },
  23011: { 3: '已损生命回复' }, 23013: { 3: '治疗转伤害' }, 23017: { 2: '生命回复' },
  23021: { 2: '队友暴击伤害', 5: '队友暴击率' }, 23024: { 2: '泡影目标增伤', 3: '终结技额外增伤' },
  23029: { 3: '卸甲易伤', 6: '穷寇额外易伤' }, 23032: { 4: '额外易伤' },
  23038: { 4: '全体暴击伤害' }, 23039: { 2: '生命消耗', 6: '受治疗量' },
  23042: { 2: '生命消耗', 6: '附加伤害倍率' }, 23043: { 3: '茫然减防', 6: '失窃减防' },
  23045: { 6: '终结技加攻', 2: '额外攻击力' }, 23046: { 3: '入场攻击力', 4: '每层攻击力' },
  23051: { 5: '全体回复倍率', 6: '额外回复倍率' }, 23052: { 4: '双效果提升' },
  23055: { 5: '防御转治疗' }, 23059: { 4: '受到的暴击伤害', 5: '额外暴击伤害' },
  23062: { 3: '每点能量增伤', 6: '增伤上限' }, 23065: { 2: '获得笑点' },
  23066: { 3: '无视防御', 4: '额外无视防御' }, 24002: { 2: '护盾倍率' },
}
function statName(id, n, prefix, suffix) {
  const label = statNames[id]?.[n]
  if (label) return label
  if (/^点能量/.test(suffix)) return '能量恢复'
  if (/^点【笑点】/.test(suffix)) return '获得笑点'
  if (/^的(?:基础|固定)概率/.test(suffix)) return suffix.slice(1, 5)
  if (/无视(?:敌方)?目标$/.test(prefix)) return '无视防御'
  if (prefix.endsWith('每点能量提高')) return '每点能量增伤'
  if (prefix.endsWith('战技和终结技伤害提高')) return '战技终结技增伤'
  if (prefix.endsWith('追加攻击造成的伤害提高')) return '追加攻击增伤'
  if (prefix.endsWith('行动提前')) return '行动提前'
  if (prefix.endsWith('防御力降低')) return '降低防御'
  if (prefix.endsWith('伤害降低')) return '受到伤害降低'
  if (prefix.endsWith('受到的伤害提高')) return '目标易伤'
  const stat = prefix.match(/(基础速度|速度|攻击力|防御力|能量恢复效率|生命上限|暴击率|暴击伤害|效果抵抗|效果命中|击破特攻|欢愉度|治疗量|护盾量|全属性抗性|持续伤害|击破伤害|欢愉伤害|终结技伤害|普攻伤害|战技伤害|助战技伤害|追加攻击伤害|伤害|效果)(额外)?提高$/)
  return stat ? (stat[2] || '') + stat[1] : `效果 ${n}`
}
function refinementRows(id, skill) {
  const text = clean(skill.desc), result = [], seen = new Set()
  for (const match of text.matchAll(parameter)) {
    const [, n, pct] = match
    if (seen.has(n)) continue
    seen.add(n)
    const values = [1, 2, 3, 4, 5].map(level => formatValue(skill.level[level]?.param_list?.[n - 1], pct))
    if (new Set(values).size === 1) continue
    const name = statName(id, n, text.slice(0, match.index), text.slice(match.index + match[0].length))
    result.push({ name, values })
  }
  return result
}
const stats = row => ['base_hp', 'base_attack', 'base_defence'].map(key => Math.floor(row[key] + (row.max_level - 1) * row[key + '_add'] + 1e-6))
export function normalizeWikiPage({ entry, data, index }, { detail, section, category }) {
  const view = { title: entry.name, category, kind: entry.kind, id: entry.gameId, preview: entry.version !== index.live,
    version: entry.version, detail, sections: [], stars: '', tag: '', image: '', parts: [], stats: [], summary: [] }
  const add = (title, text, extra) => {
    if (text || extra) view.sections.push({ title, text: clean(text), ...extra })
  }
  if (entry.kind === 'lightcone') {
    view.tag = paths[data.base_type] || '光锥'
    view.rank = Number(data.rarity.slice(-1))
    view.image = `lightconemaxfigures/${entry.gameId}.webp`
    const skill = data.refinements, rows = data.stats, last = rows.at(-1)
    if (!detail) view.refinements = refinementRows(entry.gameId, skill)
    view.level = last.max_level
    view.stats = stats(last).map((value, i) => ({ name: ['生命值', '攻击力', '防御力'][i], value }))
    view.summary.push({ title: skill.name, label: '叠影 Ⅰ', text: effect(skill.desc, skill.level[1].param_list) })
    // 每种晋阶材料只解析一次。当前数据的材料图标以物品 ID 命名。
    const totals = new Map(), steps = []
    for (const row of rows) {
      const costs = []
      for (const { item_id, item_num } of row.promotion_cost_list) {
        const id = String(item_id)
        if (!totals.has(id)) {
          const entry = index.entries.find(e => e.id === 'item-' + id)
          totals.set(id, { id, name: entry?.name || `物品 ${id}`, image: `itemfigures/${id}.webp`, count: 0 })
        }
        const material = totals.get(id)
        material.count += item_num
        costs.push({ ...material, count: item_num.toLocaleString('en-US') })
      }
      if (costs.length) steps.push({ level: row.max_level, costs })
    }
    if (!detail) {
      const materials = Array.from(totals.values(), mat => ({ ...mat, count: mat.count.toLocaleString('en-US') }))
      view.credits = materials.find(mat => mat.id === '2')
      view.materials = materials.filter(mat => mat.id !== '2').sort((a, b) => Number(a.id) - Number(b.id))
    }
    add('等级属性', '', { headers: ['等级', '生命值', '攻击力', '防御力'], rows: rows.map(row => [row.max_level, ...stats(row)]) })
    add('叠影效果', '', { lines: Object.entries(skill.level).map(([n, level]) => `叠影 ${n}　${effect(skill.desc, level.param_list)}`) })
    add('晋阶材料', '', { steps })
    add('光锥故事', data.desc)
  } else if (entry.kind === 'relicset') {
    for (const [n, bonus] of Object.entries(data.require_num)) {
      const text = effect(bonus.desc, bonus.param_list)
      view.summary.push({ title: n + '件套', text })
    }
    add('套装效果', view.summary.map(row => `${row.title}　${row.text}`).join('\n'))
    for (const [id, part] of Object.entries(data.parts)) {
      const slot = Number(id.slice(-1))
      view.parts.push({ name: part.name, slot: slots[slot - 1], image: `relicfigures/IconRelic_${entry.gameId}_${slot}.webp` })
      add(part.name, [part.desc, part.story].filter(Boolean).join('\n'))
    }
  } else {
    view.rank = rarities[data.rarity]
    view.tag = types[data.item_sub_type] || ''
    const filename = data.item_figure_icon_path?.split('/').pop()?.replace(/\.png$/, '.webp')
    view.image = filename ? 'itemfigures/' + filename : ''
    add('用途', data.item_desc)
    add('物品描述', data.item_bg_desc)
    add('获取途径', [...new Set(data.item_comefrom?.map(i => i.desc).filter(Boolean))].join('　·　'))
    if (!view.sections.length) add('物品描述', '暂无详细说明')
  }
  view.stars = '★'.repeat(view.rank || 0)
  view.availableSections = view.sections.map(s => s.title)
  if (section) view.sections = view.sections.filter(s => s.title === section)
  if (!detail && entry.kind !== 'item') view.sections = []
  if (detail) { view.image = ''; view.parts = [] }
  return view
}

// 以段落为界切分长故事。概览和单页详情不显示页数。
export function paginateWiki(view) {
  const pages = []
  let sections = [], cost = 0
  const flush = () => { pages.push({ ...view, sections }); sections = []; cost = 0 }
  for (const s of view.sections) {
    const segments = s.lines || s.text?.split('\n') || ['']
    for (const line of segments) {
      const size = s.steps ? s.steps.length * 2 + 2 : s.rows ? s.rows.length * 2 + 2 : Math.ceil(line.length / 32) + 1
      if (cost && cost + size > 39) flush()
      if (sections.at(-1)?.title === s.title) sections.at(-1).text += '\n' + line
      else { sections.push({ ...s, text: line }); cost += 2 }
      cost += size
    }
  }
  if (sections.length || !pages.length) flush()
  return pages.map((page, i) => ({ ...page, pageNumber: i + 1, pageTotal: pages.length }))
}
