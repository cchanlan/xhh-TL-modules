import * as builtin from './srWikiAliases.js'

// 仅检查 genshin 已注册的消息规则。喵喵的武器规则也匹配所有“图鉴”后缀，不能用它判重。
function matchesGenshin(text, priority) {
  if (!Array.isArray(priority)) return false
  for (const entry of priority) {
    const app = entry?.plugin
    if (!Array.isArray(app?.rule)) continue
    const key = String(entry?.key || app.__key || '').replace(/\\/g, '/')
    if (!/^(?:\.?\/?plugins\/)?genshin(?:\/|$)/i.test(key)) continue
    if (app?.event && !/^message(?:\.|$)/.test(app.event)) continue
    for (const { reg } of app.rule) {
      if (reg instanceof RegExp) {
        // 不改变宿主规则的 lastIndex。
        const pattern = reg.global || reg.sticky ? new RegExp(reg) : reg
        if (pattern.test(text)) return true
      } else if (typeof reg === 'string' && reg) {
        try { if (new RegExp(reg).test(text)) return true } catch { /* 跳过未编译的无效规则 */ }
      }
    }
  }
  return false
}

const norm = name => String(name).normalize('NFKC').toLowerCase().replace(/[\s·•，,。!！?？「」『』《》“”]/g, '')
// 原版别名表尚缺的光锥、套装和常用简称。单独维护，便于对照更新。
const aliases = {
  '当第一声「阿哈」响起': '星神★阿哈专武,阿哈专武,第一声阿哈,阿哈响起',
  此身为剑: '镜流专武', 纵然山河万程: '丹恒•腾荒专武,山河万程',
  '在世界尽头相会吧！': '世界尽头相会,世界尽头', 雨天请勿排班: '艾莲专武,雨天排班', 闪亮如她: '耀嘉音专武,嘉音专武',
  神的瞬息欢愉: '瞬息欢愉,神的瞬息', 亚空异容所: '亚空,异容所',
  于夜色中: '希儿专武,夜色', 行于流逝的岸: '黄泉专武,流逝的岸', 比阳光更明亮的: '饮月专武',
  梦应归于何处: '流萤专武', 但战斗还未结束: '布洛妮娅专武', 只需等待: '卡芙卡专武',
  繁星璀璨的天才: '量子套,天才套', 野穗伴行的快枪手: '快枪手,快枪手套', 晨昏交界的翔鹰: '风套',
  激奏雷电的乐队: '雷套', 密林卧雪的猎人: '冰套', 熔岩锻铸的火匠: '火套', 出云显世与高天神国: '出云,出云套',
  星轨专票: '金票', 星轨通票: '银票',
}
const categories = { 光锥: ['lightcone'], 武器: ['lightcone'], 遗器: ['relic', 'planar'], 隧洞遗器: ['relic'], 位面饰品: ['planar'], 饰品: ['planar'], 物品: ['item'], 材料: ['item'], 背包: ['item'] }
export const wikiCategory = (index, entry) => index.categories.find(c => c.id === entry.category)?.name || '物品'
let lookup
async function buildLookup(index) {
  // 喵喵是可选别名来源。角色别名用于查专武和让出角色查询，不收录角色词条。
  const [cones, relics, chars] = await Promise.all(['weapon', 'artifact', 'character'].map(type =>
    import(`../../miao-plugin/resources/meta-sr/${type}/alias.js`).catch(() => ({}))))
  const exact = new Map(), alias = new Map(), roles = new Set(['穹', '星', '开拓者'])
  // 别名可以用于“角色名专武”，不能在只输入角色名时触发图鉴。
  const roleNames = new Map(), owners = new Map()
  const words = (...lists) => lists.filter(Boolean).flatMap(list => String(list).split(',')).map(x => x.trim()).filter(Boolean)
  for (const table of [builtin.roles, chars.alias, chars.abbr]) {
    for (const [name, values] of Object.entries(table || {})) {
      const id = norm(name)
      if (!roleNames.has(id)) roleNames.set(id, new Set())
      for (const term of [name, ...words(values)]) {
        const key = norm(term)
        if (!key) continue
        roles.add(key)
        roleNames.get(id).add(key)
        if (!owners.has(key)) owners.set(key, new Set())
        owners.get(key).add(id)
      }
    }
  }
  const add = (map, key, entry) => {
    const value = norm(key || '')
    if (!value) return
    if (!map.has(value)) map.set(value, new Set())
    map.get(value).add(entry)
  }
  for (const entry of index.entries) {
    const { name, kind } = entry
    add(exact, name, entry)
    for (const part of entry.parts || []) {
      for (const word of words(part, builtin.parts[part], relics.artiAbbr?.[part])) add(alias, word, entry)
    }
    const meta = kind === 'lightcone' ? cones : kind === 'relicset' ? relics : {}
    for (const word of words(aliases[name], builtin[kind]?.[name], meta.aliasCfg?.[name], meta.abbr?.[name], meta.artiSetAbbr?.[name])) {
      add(alias, word, entry)
      if (kind === 'relicset' && !word.endsWith('套')) add(alias, word + '套', entry)
      if (kind !== 'lightcone' || !word.endsWith('专武')) continue
      const owner = norm(word.slice(0, -2))
      const candidates = owners.get(owner)
      // 本名优先，只有唯一归属的简称才能反查其他称呼。
      const id = roleNames.has(owner) ? owner : candidates?.size === 1 ? [...candidates][0] : null
      for (const term of roleNames.get(id) || []) add(alias, term + '专武', entry)
    }
  }
  return { exact, alias, roles }
}
export async function resolveWikiName(index, name, category) {
  if (lookup?.index !== index) lookup = { index, data: buildLookup(index) }
  const { exact, alias, roles } = await lookup.data
  const key = norm(name)
  if (!key || (!category && roles.has(key))) return []
  const allowed = categories[category]
  return [...(exact.get(key) || alias.get(key) || [])].filter(e => !category || allowed?.includes?.(e.category))
}
export function miaoRoleWikiCommand(message, original) {
  for (const source of [original, message]) {
    const match = String(source || '').trim().match(/^(?:#?[*]|#星铁)(.+)图鉴$/)
    if (!match) continue
    const name = match[1].replace(/^星铁/, '').trim()
    if (name) return `#星铁${name}图鉴`
  }
  return ''
}

export function parseWikiCommand(message, priority, original) {
  const text = String(message || '').trim()
  const start = text.match(/^(?:#?\*|#星铁)/)
  if (!start || matchesGenshin(text, priority)) return null
  let query = text.slice(start[0].length).trim()
  // JiuLi 会把 *星轨专票 连续归一化成 #星铁专票。只还原能验证的前缀，保留其他插件的改写。
  const source = String(original || '').trim()
  const raw = source.match(/^(?:#?\*|#星铁)((?:星轨|星穹)(.+))$/)
  if (raw && text === '#星铁' + raw[2]) {
    if (matchesGenshin(source, priority)) return null
    query = raw[1]
  }
  if (/^图鉴(?:更新|目录|帮助)$/.test(query)) return null
  const prefix = query.match(/^图鉴\s*/)
  if (prefix) query = query.slice(prefix[0].length)
  const page = query.match(/\s+第([1-9]\d{0,3})页$/)
  if (page) query = query.slice(0, -page[0].length).trim()
  const suffix = query.match(/\s+(详情|全文|章节\s+(.+))$/)
  if (suffix) query = query.slice(0, -suffix[0].length).trim()
  const fullName = query.endsWith('图鉴') ? query : ''
  if (fullName) query = query.slice(0, -2).trim()
  const explicit = Boolean(prefix || fullName)
  if (!query || query.length > 120 || (!explicit && norm(query) === '星琼')) return null
  return { query, fullName, explicit, reportMiss: Boolean(prefix && /\s$/.test(prefix[0])),
    detail: Boolean(suffix), section: suffix?.[2]?.trim() || '', pageNumber: Number(page?.[1] || 1) }
}
