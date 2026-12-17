import { normalizeName } from './strategyCatalog.js'
const aliases = {
  gs: { 安娜丝塔夏:['女皇','冰之女皇','冰神','冰皇','Anastasya'], 达妮卡:['女仆长','Danica'], 胡桃:['堂主'], 雷电将军:['雷神','雷电影','影'], 纳西妲:['草神','小草神'], 钟离:['帝君','岩神'], 温迪:['风神'], 芙宁娜:['芙芙','水神'], 玛薇卡:['火神'], 那维莱特:['水龙王','那维'], 阿蕾奇诺:['仆人'], 枫原万叶:['万叶'], 神里绫华:['绫华','神里'], 神里绫人:['绫人'], 达达利亚:['公子'], 流浪者:['散兵'], 诺艾尔:['女仆'], 珊瑚宫心海:['心海'], 八重神子:['八重','神子'], 旅行者:['荧','空','爷','主角'] },
  sr: { 流萤:['流莹','萨姆'], 黄泉:['雷电忘川守芽衣'], 布洛妮娅:['鸭鸭','大鸭鸭'], 银狼:['小鸭鸭'], 罗刹:['罗莎'], 丹恒:['丹恒老师'], '丹恒•饮月':['饮月','龙丹'], '丹恒•腾荒':['腾荒'], 三月七:['三月'], '三月七·巡猎':['巡猎三月七','巡猎三月'], 开拓者:['星','穹','主角'], '阮•梅':['阮梅'], '托帕&账账':['托帕'], '砂金•戏浪':['戏浪砂金'] },
}
const special = { gs: {风主:['旅行者','风'],岩主:['旅行者','岩'],雷主:['旅行者','雷'],草主:['旅行者','草'],水主:['旅行者','水'],火主:['旅行者','火'],冰主:['旅行者','冰']}, sr:{物主:['开拓者','毁灭'],火主:['开拓者','存护'],同谐主:['开拓者','同谐'],记忆主:['开拓者','记忆'],欢愉主:['开拓者','欢愉']} }
export function parseGuideCommand(message) {
  let text=String(message || '').normalize('NFKC').trim()
  const star=/^#?\*/.test(text)
  text=text.replace(/^(?:#?\*|#)/,'').replace(/^(?:小火花|xhh)/i,'').trim()
  let game=star?'sr':'gs', explicit=star || /^(?:原神|星铁)/.test(text) || /^(?:#)?(?:小火花|xhh)/i.test(String(message).trim())
  if (/^星铁/.test(text)) { game='sr';text=text.slice(2) } else if (/^原神/.test(text)) text=text.slice(2)
  let query
  const prefix=/^(?:攻略|功略)\s+(.+)$/.exec(text), suffix=/^(.+?)(?:攻略|功略)$/.exec(text)
  if(prefix){query=prefix[1];explicit=true}else if(suffix)query=suffix[1]
  if (!query || query.length>60 || /[\r\n]/.test(query) || /^(?:设置|更新|来源|帮助|资源)/.test(query)) return null
  return { game, query:query.trim(), explicit }
}
export function commandGame(message) { return /^#?\*/.test(String(message).trim()) || /星铁/.test(message) ? 'sr' : 'gs' }
export function resolveGuideRole(data, game, input) {
  const value=String(input).trim(), key=normalizeName(value)
  const parts=value.match(/^(\S+)\s+(.+)$/)
  if(parts){const a=data.roles.filter(r=>(normalizeName(r.group)===normalizeName(parts[1])&&normalizeName(r.name)===normalizeName(parts[2]))||(normalizeName(r.name)===normalizeName(parts[1])&&normalizeName(r.group)===normalizeName(parts[2])));if(a.length)return a}
  const point=special[game]?.[value]
  if(point)return data.roles.filter(r=>r.name===point[0]&&r.group===point[1])
  const canonical=data.roles.filter(r=>normalizeName(r.name)===key || normalizeName(r.id)===key)
  if(canonical.length)return canonical
  const names=Object.entries(aliases[game]||{}).filter(([,list])=>list.some(a=>normalizeName(a)===key)).map(([name])=>normalizeName(name))
  return data.roles.filter(r=>names.includes(normalizeName(r.name)))
}
