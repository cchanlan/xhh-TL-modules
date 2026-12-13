import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const plugins = fileURLToPath(new URL('../../', import.meta.url))
const norm = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '')
const categoryAliases = { 怪物: '敌人', 材料: '背包', 家具: '洞天', 圣遗物套装: '圣遗物', 卡牌: '七圣召唤' }
const characters = {
  安娜丝塔夏: ['女皇', '冰之女皇', '冰神', '冰皇', '蜜雪冰皇', 'Anastasya'], 达妮卡: ['女仆长', 'Danica'],
  纳西妲: ['草神', '小草神'], 雷电将军: ['雷神', '雷电影', '影'], 钟离: ['岩神', '帝君'], 温迪: ['风神'],
  芙宁娜: ['水神', '芙芙'], 玛薇卡: ['火神'], 那维莱特: ['水龙王', '那维'], 枫原万叶: ['万叶'],
  神里绫华: ['绫华', '神里'], 神里绫人: ['绫人'], 珊瑚宫心海: ['心海'], 阿蕾奇诺: ['仆人'],
  达达利亚: ['公子'], 流浪者: ['散兵'], 胡桃: ['堂主'], 琴: ['琴团长'], 诺艾尔: ['女仆'],
  甘雨: ['椰羊'], 白术: ['白医生'], 八重神子: ['八重', '神子'], 久岐忍: ['阿忍', '久歧忍'],
  闲云: ['留云借风真君'], 茜特菈莉: ['奶奶'], 梦见月瑞希: ['瑞希'], 爱可菲: ['爱可非'],
  丝柯克: ['丝师傅'], 空: ['男主'], 荧: ['女主']
}
const artifacts = {
  肇史之遗: ['肇史'], 遥天奉翠华引: ['遥天', '翠华', '奉翠华引'],
  炽烈的炎之魔女: ['魔女'], 翠绿之影: ['风套', '翠绿'], 绝缘之旗印: ['绝缘'], 逐影猎人: ['逐影', '猎人'],
  黄金剧团: ['剧团', '黄金'], 深林的记忆: ['草套', '深林'], 饰金之梦: ['饰金'], 千岩牢固: ['千岩'],
  昔日宗室之仪: ['宗室'], 流浪大地的乐团: ['乐团'], 角斗士的终幕礼: ['角斗士', '角斗'],
  冰风迷途的勇士: ['冰套'], 沉沦之心: ['水套', '沉沦'], 如雷的盛怒: ['如雷'], 平息鸣雷的尊者: ['平雷'],
  被怜爱的少女: ['少女', '奶套'], 追忆之注连: ['追忆'], 海染砗磲: ['海染'], 华馆梦醒形骸记: ['华馆'],
  烬城勇者绘卷: ['绘卷', '烬城'], 黑曜秘典: ['黑曜'], 悠古的磐岩: ['磐岩', '岩套'],
  苍白之火: ['苍白'], 染血的骑士道: ['染血'], 逆飞的流星: ['逆飞'], 渡过烈火的贤人: ['渡火'],
  辰砂往生录: ['辰砂'], 来歆余响: ['余响'], 沙上楼阁史话: ['楼阁', '沙套'], 乐园遗落之花: ['乐园'],
  水仙之梦: ['水仙'], 花海甘露之光: ['花海'], 昔时之歌: ['昔时'], 回声之林夜话: ['夜话'],
  谐律异想断章: ['谐律'], 未竟的遐思: ['遐思'], 长夜之誓: ['长夜'], 深廊终曲: ['深廊'],
  穹境示现之夜: ['穹境'], 纺月的夜歌: ['纺月'], 晨星与月的晓歌: ['晓歌'], 风起之日: ['风起'],
  天之美赐: ['天赐'], 影中沉凝的幻灭: ['幻灭'], 血红之证: ['血红'], 炉火融炼之心: ['炉火']
}
const officialArtifactAliases = Object.freeze({
  "炽烈的炎之魔女": "魔女",
  "昔日宗室之仪": "宗室",
  "翠绿之影": "风套,翠绿",
  "千岩牢固": "千岩",
  "流浪大地的乐团": "乐团,流浪",
  "绝缘之旗印": "绝缘",
  "被怜爱的少女": "奶套",
  "沉沦之心": "水套,沉沦套",
  "角斗士的终幕礼": "角斗,角斗士",
  "冰风迷途的勇士": "冰套",
  "逆飞的流星": "逆飞,流星",
  "苍白之火": "苍白",
  "华馆梦醒形骸记": "华馆",
  "战狂": "战狂",
  "悠古的磐岩": "岩套,磐岩",
  "渡过烈火的贤人": "渡火,度火",
  "游医": "游医",
  "教官": "教官",
  "冒险家": "冒险",
  "追忆之注连": "追忆,注连",
  "海染砗磲": "海染,海染车磲",
  "如雷的盛怒": "如雷",
  "染血的骑士道": "染血,骑士,骑士道",
  "平息鸣雷的尊者": "平雷",
  "流放者": "流放",
  "学士": "学士",
  "行者之心": "行者",
  "幸运儿": "幸运",
  "勇士之心": "勇士",
  "守护之心": "守护",
  "武人": "武人",
  "赌徒": "赌徒",
  "奇迹": "奇迹",
  "辰砂往生录": "晨砂往生录,辰沙往生录,辰砂,晨砂,辰沙",
  "来歆余响": "余响",
  "深林的记忆": "草套,深林",
  "饰金之梦": "饰金",
  "沙上楼阁史话": "沙套,楼阁",
  "乐园遗落之花": "乐园",
  "水仙之梦": "水仙",
  "花海甘露之光": "花海,甘露,甘露花海,花海甘露,甘露花海之光",
  "逐影猎人": "逐影,猎人",
  "黄金剧团": "黄金,剧团",
  "昔时之歌": "昔时",
  "回声之林夜话": "回声,回声夜话,夜话",
  "谐律异想断章": "谐律,断章,生命之契套",
  "未竟的遐思": "遐思,燃烧套",
  "烬城勇者绘卷": "烬城,勇者,绘卷",
  "黑曜秘典": "秘典,黑曜",
  "长夜之誓": "长夜,下落套",
  "深廊终曲": "深廊,终曲",
  "穹境示现之夜": "穹境",
  "纺月的夜歌": "纺月,夜歌",
  "晨星与月的晓歌": "晨星,晓歌",
  "风起之日": "风起,魔导套",
  "天之美赐": "美赐,天之套,美赐套,天之美次,天赐,天赐套",
  "影中沉凝的幻灭": "幻灭套,幻灭,影中沉凝,影中套,沉凝套,星超导套",
  "血红之证": "血红,血红之征,血红套,血红之正,星扩散套",
  "炉火融炼之心": "炉火,炉火套,融炼之心,融炼套,融炼",
  "肇史之遗": "肇史",
  "遥天奉翠华引": "遥天,华引"
})
const officialWeaponSignatureAliases = Object.freeze({
  "波乱月白经津": [
    "神里绫人专武"
  ],
  "苍古自由之誓": [
    "万叶专武"
  ],
  "雾切之回光": [
    "神里绫华专武"
  ],
  "辰砂之纺锤": [
    "阿贝多专武"
  ],
  "圣显之钥": [
    "妮露专武"
  ],
  "裁叶萃光": [
    "艾尔海森专武"
  ],
  "静水流涌之辉": [
    "芙宁娜专武"
  ],
  "有乐御簾切": [
    "千织专武"
  ],
  "赦罪": [
    "克洛琳德专武"
  ],
  "岩峰巡歌": [
    "希诺宁专武"
  ],
  "苍耀": [
    "丝柯克专武"
  ],
  "黑蚀": [
    "杜林专武"
  ],
  "朏魄含光": [
    "兹白专武"
  ],
  "白湖冬羽": [
    "奥黛塔专武"
  ],
  "星锋剑": [
    "空专武",
    "荧专武",
    "旅行者专武"
  ],
  "蝶变": [
    "薇斯纳专武"
  ],
  "狼的末路": [
    "迪卢克专武"
  ],
  "赤角石溃杵": [
    "荒泷一斗专武"
  ],
  "松籁响起之时": [
    "优菈专武"
  ],
  "苇海信标": [
    "迪希雅专武"
  ],
  "裁断": [
    "娜维娅专武"
  ],
  "山王长牙": [
    "基尼奇专武"
  ],
  "焚曜千阳": [
    "玛薇卡专武"
  ],
  "狼的武功歌": [
    "法尔伽专武"
  ],
  "超越之匙": [
    "木偶专武",
    "桑多涅专武"
  ],
  "春潮": [
    "达妮卡专武"
  ],
  "护摩之杖": [
    "胡桃专武"
  ],
  "赤沙之杖": [
    "赛诺专武"
  ],
  "和璞鸢": [
    "魈专武"
  ],
  "贯虹之槊": [
    "钟离专武"
  ],
  "薙草之稻光": [
    "雷电将军专武"
  ],
  "息灾": [
    "申鹤专武"
  ],
  "赤月之形": [
    "阿蕾奇诺专武"
  ],
  "柔灯挽歌": [
    "艾梅莉埃专武"
  ],
  "香韵奏者": [
    "爱可菲专武"
  ],
  "支离轮光": [
    "伊涅芙专武"
  ],
  "血染荒城": [
    "菲林斯专武"
  ],
  "灾悔": [
    "洛恩专武",
    "落恩专武"
  ],
  "四风原典": [
    "可莉专武"
  ],
  "神乐之真意": [
    "八重神子专武"
  ],
  "不灭月华": [
    "珊瑚宫心海专武"
  ],
  "千夜浮梦": [
    "纳西妲专武"
  ],
  "图莱杜拉的回忆": [
    "流浪者专武"
  ],
  "碧落之珑": [
    "白术专武"
  ],
  "万世流涌大典": [
    "那维莱特专武"
  ],
  "金流监督": [
    "莱欧斯利专武"
  ],
  "鹤鸣余音": [
    "闲云专武"
  ],
  "冲浪时光": [
    "玛拉妮专武"
  ],
  "祭星者之望": [
    "茜特菈莉专武"
  ],
  "寝正月初晴": [
    "梦见月瑞希专武"
  ],
  "溢彩心念": [
    "瓦雷莎专武"
  ],
  "纺夜天镜": [
    "菈乌玛专武"
  ],
  "真语秘匣": [
    "奈芙尔专武"
  ],
  "帷间夜曲": [
    "哥伦比娅专武",
    "少女专武"
  ],
  "尘光七谕": [
    "尼可专武",
    "妮可专武"
  ],
  "漩流颂歌": [
    "沃雅妮莎专武"
  ],
  "秘星典谕": [
    "米提亚专武"
  ],
  "阿莫斯之弓": [
    "甘雨专武"
  ],
  "冬极白星": [
    "达达利亚专武"
  ],
  "若水": [
    "夜兰专武"
  ],
  "终末嗟叹之诗": [
    "温迪专武"
  ],
  "飞雷之弦振": [
    "宵宫专武"
  ],
  "猎人之径": [
    "提纳里专武"
  ],
  "最初的大魔术": [
    "林尼专武"
  ],
  "白雨心弦": [
    "希格雯专武"
  ],
  "星鹫赤羽": [
    "恰斯卡专武"
  ],
  "黎明破晓之史": [
    "温迪新专武"
  ],
  "霜结的誓金枝": [
    "莉奈娅专武"
  ],
  "银昼": [
    "安娜丝塔夏专武"
  ]
})

const signatureWeapons = {
  玛薇卡: '焚曜千阳', 纳西妲: '千夜浮梦', 雷电将军: '薙草之稻光', 芙宁娜: '静水流涌之辉',
  丝柯克: '苍耀', 那维莱特: '万世流涌大典', 胡桃: '护摩之杖', 阿蕾奇诺: '赤月之形',
}
let lastIndex, resolverPromise

async function buildResolver(index) {
  const entries = [...index.entries, ...(index.characters || [])]
  const canonical = new Map(), aliases = new Map(), signatures = new Map()
  const add = (map, name, entry) => {
    const key = norm(name)
    if (!key) return
    if (!map.has(key)) map.set(key, new Map())
    map.get(key).set(entry.id, entry)
  }
  for (const entry of entries) {
    add(canonical, entry.name, entry)
    for (const alias of String(entry.aliases || '').split(/[,，、;；|\n]/)) add(aliases, alias, entry)
  }
  const addGroup = (group, category) => {
    for (const [name, values] of Object.entries(group || {})) {
      const matches = [...(canonical.get(norm(name))?.values() || [])].filter(entry => entry.categories.includes(category))
      for (const entry of matches) {
        const list = Array.isArray(values) ? values : String(values).split(/[,，、]/)
        for (const alias of list) {
          add(aliases, alias, entry)
          if (category === '218' && alias && !String(alias).endsWith('套')) add(aliases, `${alias}套`, entry)
        }
      }
    }
  }
  addGroup(characters, '25')
  addGroup(artifacts, '218')
  addGroup(officialArtifactAliases, '218')
  addGroup(officialWeaponSignatureAliases, '5')
  for (const entry of entries.filter(entry => entry.categories.includes('218'))) add(aliases, `${entry.name}套`, entry)
  for (const [file, category, exports] of [
    ['character/alias.js', '25', ['alias']], ['artifact/alias.js', '218', ['setAlias', 'setAbbr']], ['weapon/alias.js', '5', ['alias', 'abbr']]
  ]) {
    const target = path.join(plugins, 'miao-plugin', 'resources', 'meta-gs', file)
    try {
      await fs.access(target)
      const data = await import(pathToFileURL(target).href)
      for (const key of exports) addGroup(data[key], category)
    } catch (error) { if (error.code !== 'ENOENT') globalThis.logger?.warn?.('[小火花图鉴] 可选别名读取失败', error.message) }
  }
  for (const [role, weapon] of Object.entries(signatureWeapons)) {
    for (const entry of entries.filter(row => row.categories.includes('5') && norm(row.name) === norm(weapon))) add(signatures, role, entry)
  }
  for (const [alias, entries] of aliases) {
    if (!alias.endsWith('专武')) continue
    const roleName = alias.slice(0, -2)
    const roles = [...(canonical.get(roleName)?.values() || []), ...(aliases.get(roleName)?.values() || [])].filter(row => row.categories.includes('25'))
    for (const role of roles) for (const entry of entries.values()) if (entry.categories.includes('5')) add(signatures, role.name, entry)
  }
  return { canonical, aliases, signatures }
}

export async function resolveWikiName(index, name, category = '') {
  if (lastIndex !== index) { lastIndex = index; resolverPromise = buildResolver(index) }
  const { canonical, aliases, signatures } = await resolverPromise
  const categoryName = categoryAliases[category] || category
  const categoryId = index.categories.find(row => norm(row.name) === norm(categoryName))?.id
  if (category && !categoryId) return []
  const filter = rows => rows.filter(row => !categoryId || row.categories.includes(categoryId))
  const exact = filter([...(canonical.get(norm(name))?.values() || [])])
  if (exact.length) return exact
  const direct = filter([...(aliases.get(norm(name))?.values() || [])])
  if (direct.length) return direct
  const key = norm(name)
  if (!key.endsWith('专武') || categoryId && categoryId !== '5') return []
  const roleName = key.slice(0, -2)
  const roles = [...(canonical.get(roleName)?.values() || []), ...(aliases.get(roleName)?.values() || [])].filter(row => row.categories.includes('25'))
  const matches = new Map()
  for (const role of roles) for (const entry of signatures.get(norm(role.name))?.values() || []) matches.set(entry.id, entry)
  return [...matches.values()]
}

export function wikiCategory(index, entry) {
  return entry.categories.map(id => index.categories.find(row => row.id === id)?.name).filter(Boolean).join(' / ')
}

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

export function parseWikiCommand(message, priority) {
  const text = String(message || '').trim()
  if (!text.startsWith('#') || /^#(?:原神|小火花|xhh)图鉴(?:帮助|目录|更新)$/.test(text)) return null
  // accept 已认领角色时保留改写后的指令，不再从 original_msg 抢回同名物品。
  if (/^#(?:角色详情\d*|喵喵角色WIKI|喵喵角色卡片)$/.test(text)) return null
  if (matchesGenshin(text, priority)) return null
  let query = text.slice(1).trim(), explicit = false
  const prefix = query.match(/^(?:小火花|xhh)图鉴\s*/i) || query.match(/^原神图鉴\s*/)
  if (prefix) { explicit = true; query = query.slice(prefix[0].length) }
  if (!query || query.length > 120) return null
  let pageNumber = 1
  const pageSuffix = query.match(/\s+第([1-9]\d{0,3})页$/)
  if (pageSuffix) { pageNumber = Number(pageSuffix[1]); query = query.slice(0, -pageSuffix[0].length).trim() }
  let detail = false, section = ''
  const suffix = query.match(/\s+(详情|全文|章节\s+.+)$/)
  if (suffix) {
    query = query.slice(0, -suffix[0].length).trim()
    detail = true
    if (suffix[1].startsWith('章节')) section = suffix[1].slice(2).trim()
  }
  const fullName = query.endsWith('图鉴') ? query : ''
  if (fullName) { explicit = true; query = query.slice(0, -2).trim() }
  // 兼容没有公开规则表的宿主，也覆盖图鉴会忽略空格的名称写法。
  if (!query || (!explicit && /^(?:原石|尘歌壶|精准计算)$/.test(norm(query)))) return null
  // @ 机器人时宿主也可能补 #。单凭末尾“图鉴”不能认定用户在发指令。
  const reportMiss = Boolean(prefix && /\s$/.test(prefix[0]) && !/[，。！？,!?]/.test(query))
  return { query, fullName, explicit, reportMiss, detail, section, pageNumber }
}
