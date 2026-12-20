import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { normalizeName } from './strategyCatalog.js'
const aliases = {
  gs: { 安娜丝塔夏:['女皇','冰之女皇','冰神','冰皇','Anastasya'], 达妮卡:['女仆长','Danica'], 胡桃:['堂主'], 雷电将军:['雷神','雷电影','影'], 纳西妲:['草神','小草神'], 钟离:['帝君','岩神'], 温迪:['风神'], 芙宁娜:['芙芙','水神'], 玛薇卡:['火神'], 那维莱特:['水龙王','那维'], 阿蕾奇诺:['仆人'], 枫原万叶:['万叶'], 神里绫华:['绫华','神里'], 神里绫人:['绫人'], 达达利亚:['公子'], 流浪者:['散兵'], 诺艾尔:['女仆'], 珊瑚宫心海:['心海'], 八重神子:['八重','神子'], 旅行者:['荧','空','爷','主角'] },
  sr: { 流萤:['流莹','萨姆'], 黄泉:['雷电忘川守芽衣'], 布洛妮娅:['鸭鸭','大鸭鸭'], 银狼:['小鸭鸭'], 罗刹:['罗莎'], 丹恒:['丹恒老师'], '丹恒•饮月':['饮月','龙丹'], '丹恒•腾荒':['腾荒'], 三月七:['三月'], '三月七·巡猎':['巡猎三月七','巡猎三月'], 开拓者:['星','穹','主角'], '阮•梅':['阮梅'], '托帕&账账':['托帕'], '砂金•戏浪':['戏浪砂金'] },
}
const special = { gs: {风主:['旅行者','风'],岩主:['旅行者','岩'],雷主:['旅行者','雷'],草主:['旅行者','草'],水主:['旅行者','水'],火主:['旅行者','火'],冰主:['旅行者','冰']}, sr:{物主:['开拓者','毁灭'],火主:['开拓者','存护'],同谐主:['开拓者','同谐'],记忆主:['开拓者','记忆'],欢愉主:['开拓者','欢愉']} }
const miaoAliasImports = new Map()
// Resolve beside the installed xhh-TL plugin. This stays portable across Windows/Linux.
const defaultMiaoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../miao-plugin')

function validMiaoRoot(root) {
  let resolved
  try { resolved = path.resolve(root) } catch { return '' }
  try {
    const stat = fs.lstatSync(resolved)
    return stat.isDirectory() && !stat.isSymbolicLink() ? resolved : ''
  } catch { return '' }
}

export async function loadMiaoCharacterAliases(game, { miaoRoot = defaultMiaoRoot } = {}) {
  if (!['gs', 'sr'].includes(game)) return { alias: {}, abbr: {} }
  const root = validMiaoRoot(miaoRoot)
  if (!root) return { alias: {}, abbr: {} }
  const file = path.join(root, 'resources', `meta-${game}`, 'character', 'alias.js')
  let stat
  try { stat = fs.lstatSync(file) } catch { return { alias: {}, abbr: {} } }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) return { alias: {}, abbr: {} }
  const key = path.resolve(file)
  if (!miaoAliasImports.has(key)) {
    const task = import(pathToFileURL(file).href).then(mod => ({
      alias: mod.alias && typeof mod.alias === 'object' ? mod.alias : {},
      abbr: mod.abbr && typeof mod.abbr === 'object' ? mod.abbr : {},
    })).catch(() => ({ alias: {}, abbr: {} }))
    miaoAliasImports.set(key, task)
  }
  return miaoAliasImports.get(key)
}

export function parseMiaoAliasConfig(content) {
  const entries = []
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = /^([^：:]+)[：:](.*)$/.exec(line.trim())
    if (!match) continue
    const name = match[1].trim()
    const aliases = match[2].split(/[,，]/).map(value => value.trim()).filter(Boolean)
    if (name && aliases.length) entries.push({ name, aliases })
  }
  return entries
}

function readMiaoCustomAliases(game, miaoRoot) {
  const root = validMiaoRoot(miaoRoot)
  if (!root) return ''
  try {
    const file = path.join(root, 'config', `alias_${game}.cfg`)
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) return ''
    return fs.readFileSync(file, 'utf8')
  } catch { return '' }
}

function aliasWords(value) {
  const values = Array.isArray(value) ? value : [value]
  return values.flatMap(item => String(item ?? '').split(',')).map(item => item.trim()).filter(Boolean)
}

function buildMiaoAliasIndex(tables, customText) {
  const index = new Map()
  for (const table of [tables?.alias, tables?.abbr]) {
    for (const [name, values] of Object.entries(table || {})) {
      const target = String(name)
      if (normalizeName(target)) index.set(normalizeName(target), target)
      for (const alias of aliasWords(values)) {
        if (normalizeName(alias)) index.set(normalizeName(alias), target)
      }
    }
  }
  for (const entry of parseMiaoAliasConfig(customText)) {
    const target = index.get(normalizeName(entry.name)) || entry.name
    for (const alias of entry.aliases) {
      if (normalizeName(alias)) index.set(normalizeName(alias), target)
    }
  }
  return index
}

function resolveMiaoTarget(data, game, target) {
  const key = normalizeName(target)
  const exact = data.roles.filter(role => normalizeName(role.name) === key || normalizeName(role.id) === key)
  if (exact.length) return exact
  // The guide repository merges Miao Pro/+ guide folders into the base character.
  const baseName = String(target).replace(/Pro$/i, '')
  if (baseName !== String(target)) {
    const base = data.roles.filter(role => normalizeName(role.name) === normalizeName(baseName))
    if (base.length) return base
  }
  // Miao uses path-qualified names such as 穹·同谐; the guide source stores these
  // as group=同谐/name=开拓者. Bridge only that well-defined protagonist form.
  if (game === 'sr') {
    const parts = String(target).split(/[·•・]/).map(value => value.trim()).filter(Boolean)
    if (parts.length > 1 && ['穹', '星', '开拓者'].includes(normalizeName(parts[0]))) {
      const group = normalizeName(parts.at(-1))
      const variants = data.roles.filter(role => normalizeName(role.group) === group && ['开拓者', '旅行者'].includes(normalizeName(role.name)))
      if (variants.length) return variants
    }
  }
  return []
}

export function parseGuideCommand(message) {
  let text=String(message || '').normalize('NFKC').trim()
  const star=/^#?\*/.test(text)
  text=text.replace(/^(?:#?\*|#)/,'').replace(/^(?:小火花|xhh)/i,'').trim()
  let game=star?'sr':'gs', explicit=star || /^(?:原神|星铁)/.test(text) || /^(?:#)?(?:小火花|xhh)/i.test(String(message).trim())
  let gameExplicit=star
  if (/^星铁/.test(text)) { game='sr';gameExplicit=true;text=text.slice(2) } else if (/^原神/.test(text)) { text=text.slice(2);gameExplicit=true }
  let query
  const prefix=/^(?:攻略|功略)\s+(.+)$/.exec(text), suffix=/^(.+?)(?:攻略|功略)$/.exec(text)
  if(prefix){query=prefix[1];explicit=true}else if(suffix)query=suffix[1]
  if (!query || query.length>60 || /[\r\n]/.test(query) || /^(?:设置|更新|来源|帮助|资源)/.test(query)) return null
  return { game, query:query.trim(), explicit, gameExplicit }
}
export function commandGame(message) { return /^#?\*/.test(String(message).trim()) || /星铁/.test(message) ? 'sr' : 'gs' }
export async function resolveGuideRole(data, game, input, options = {}) {
  const value=String(input).trim(), key=normalizeName(value)
  const parts=value.match(/^(\S+)\s+(.+)$/)
  if(parts){const a=data.roles.filter(r=>(normalizeName(r.group)===normalizeName(parts[1])&&normalizeName(r.name)===normalizeName(parts[2]))||(normalizeName(r.name)===normalizeName(parts[1])&&normalizeName(r.group)===normalizeName(parts[2])));if(a.length)return a}
  const canonical=data.roles.filter(r=>normalizeName(r.name)===key || normalizeName(r.id)===key)
  if(canonical.length)return canonical
  const tables=options.miaoTables?.[game] || await loadMiaoCharacterAliases(game,{miaoRoot:options.miaoRoot})
  const customText=Object.hasOwn(options,'customAliasText')?options.customAliasText:readMiaoCustomAliases(game,options.miaoRoot||defaultMiaoRoot)
  const miaoIndex=buildMiaoAliasIndex(tables,customText)
  if(miaoIndex.has(key))return resolveMiaoTarget(data,game,miaoIndex.get(key))
  const point=special[game]?.[value]
  if(point)return data.roles.filter(r=>r.name===point[0]&&r.group===point[1])
  const names=Object.entries(aliases[game]||{}).filter(([,list])=>list.some(a=>normalizeName(a)===key)).map(([name])=>normalizeName(name))
  return data.roles.filter(r=>names.includes(normalizeName(r.name)))
}
export async function resolveGuideQuery(catalog, command, options = {}) {
  const preferred=command.game==='sr'?'sr':'gs'
  const games=command.gameExplicit?[preferred]:[preferred,preferred==='gs'?'sr':'gs']
  for(const game of games){
    const data=catalog?.games?.[game]
    if(!data)continue
    const matches=await resolveGuideRole(data,game,command.query,options)
    if(matches.length)return {game,matches}
  }
  return {game:preferred,matches:[]}
}
