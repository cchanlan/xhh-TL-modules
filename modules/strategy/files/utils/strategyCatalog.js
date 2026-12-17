/** 只接收 fork 喵所用两套攻略数据；本文件为小火花独立的数据适配。 */
export const GUIDE_REPOS = Object.freeze({
  gs: { url: 'https://gitee.com/qsyhh_res/gs.git', branch: 'gs', label: '原神' },
  sr: { url: 'https://gitee.com/qsyhh_res/sr.git', branch: 'sr', label: '星铁' },
})
export const normalizeName = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s·•・_「」『』（）()]/g, '')
export function imageUrl(value) {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return ''
    if (['upload-bbs.miyoushe.com', 'upload-bbs.mihoyo.com'].includes(u.hostname) && u.pathname.startsWith('/upload/')) return u.href
    if (['gitee.com', 'raw.giteeusercontent.com'].includes(u.hostname) && u.pathname.startsWith('/qsyhh_res/image/raw/')) return u.href
  } catch {}
  return ''
}
export function articleUrl(row, game) {
  const id = String(row.article || '')
  if (row.articleUrl) {
    try { const u = new URL(row.articleUrl); if (u.protocol === 'https:' && !u.username && !u.password && !u.port && ['weibo.com','www.weibo.com','www.miyoushe.com','miyoushe.com'].includes(u.hostname)) return u.href } catch {}
    return ''
  }
  return /^\d+$/.test(id) ? `https://www.miyoushe.com/${game === 'gs' ? 'ys' : 'sr'}/article/${id}` : ''
}
export function buildGuideGame(game, files, revision) {
  if (!GUIDE_REPOS[game] || !/^[a-f0-9]{40}$/.test(revision)) throw new Error('攻略资源版本无效')
  const authors = files['author.json']?.strategy
  if (!Array.isArray(authors) || !authors.length || authors.some(x => typeof x !== 'string' || !x.trim() || x.length > 80) || new Set(authors).size !== authors.length) throw new Error('攻略来源名单无效')
  const byRole = new Map()
  for (const [file, data] of Object.entries(files)) {
    if (file === 'author.json') continue
    if (!/^[^/\\\r\n.]{1,50}\/[^/\\\r\n]{1,80}\.json$/.test(file) || file.includes('..')) throw new Error('攻略资源路径无效')
    if (!data || (data.strategy !== undefined && !Array.isArray(data.strategy))) throw new Error('攻略数据格式无效')
    const [group, rawName] = file.slice(0,-5).split('/'), name = rawName.replace(/_plus$/, '')
    const id = `${group}/${name}`
    if (!byRole.has(id)) byRole.set(id, { id, group, name, records: [] })
    const role = byRole.get(id)
    for (const row of data.strategy || []) {
      // 空地址是源仓“暂无攻略”的占位；不补入搜索所得的新作者。
      if (!row || !authors.includes(row.author) || !row.url) continue
      const rawUrl = /^\d+$/.test(String(row.article || '')) && String(row.url).startsWith(String(row.article) + 'https://') ? String(row.url).slice(String(row.article).length) : row.url
      const url = imageUrl(rawUrl), article = articleUrl(row, game)
      if (!url || (!article && (row.article || row.articleUrl))) throw new Error('攻略来源地址无效')
      if (role.records.some(r => r.url === url && r.author === row.author)) continue
      const date = /\/upload\/(\d{4}\/\d{2}\/\d{2})\//.exec(url)?.[1]?.replaceAll('/', '-') || ''
      role.records.push({ author: row.author, article, url, date })
    }
  }
  const roles = [...byRole.values()]
  if (!roles.length) throw new Error('攻略资源为空')
  return { revision, repository: GUIDE_REPOS[game].url, branch: game, authors: [...authors], roles }
}
export function validateGuideCatalog(value) {
  if (value?.schema !== 1 || !value.games) throw new Error('攻略目录格式无效')
  for (const game of ['gs','sr']) {
    const data = value.games[game]
    if (!data || data.repository !== GUIDE_REPOS[game].url || !/^[a-f0-9]{40}$/.test(data.revision) || !Array.isArray(data.authors) || !data.authors.length || !Array.isArray(data.roles) || !data.roles.length) throw new Error('攻略目录游戏信息无效')
    const ids = new Set()
    for (const role of data.roles) {
      if (!role.name || !role.group || role.id !== `${role.group}/${role.name}` || ids.has(role.id) || !Array.isArray(role.records)) throw new Error('攻略角色目录无效')
      ids.add(role.id)
      for (const r of role.records) if (!data.authors.includes(r.author) || !imageUrl(r.url) || (r.article && !articleUrl({ articleUrl:r.article }, game))) throw new Error('攻略目录来源无效')
    }
  }
  return value
}
export function chooseAuthors(data, input) {
  if (typeof input === 'string') input = input.trim()
  if (!input || (Array.isArray(input) && !input.length) || input === '全部') return [...data.authors]
  const tokens = Array.isArray(input) ? input : String(input).trim().split(/[，,\s]+/)
  if (!tokens.length) throw new Error('请填写攻略来源序号、名称或“全部”')
  const names = tokens.map(t => /^\d+$/.test(String(t)) ? data.authors[Number(t)-1] : data.authors.find(a => a.toLowerCase() === String(t).toLowerCase()))
  if (names.some(n => !n)) throw new Error('攻略来源不在当前名单中，请先查看攻略来源列表')
  return [...new Set(names)]
}


/** 将明确核实过的现有作者新图并入目录；不搜索或引入名单外作者。 */
export function applyGuideUpdates(value, updates) {
  validateGuideCatalog(value)
  if (!updates) return value
  if (updates.schema !== 1 || !updates.games || typeof updates.games !== 'object' || Array.isArray(updates.games)) throw new Error('攻略补充数据格式无效')
  const result = structuredClone(value)
  for (const [game, additions] of Object.entries(updates.games)) {
    if (!GUIDE_REPOS[game] || !Array.isArray(additions)) throw new Error('攻略补充游戏无效')
    const data = result.games[game]
    for (const item of additions) {
      if (!item?.name || typeof item.name !== 'string' || item.name.length > 80 || !item.group || !/^[^/\\\r\n.]{1,50}$/.test(item.group) || item.id !== `${item.group}/${item.name}` || !Array.isArray(item.records)) throw new Error('攻略补充角色无效')
      let role = data.roles.find(r => r.id === item.id)
      if (!role) { role = { id:item.id, group:item.group, name:item.name, records:[] }; data.roles.push(role) }
      for (const record of item.records) {
        if (!record || !data.authors.includes(record.author) || !imageUrl(record.url) || !record.article || !articleUrl({articleUrl:record.article},game) || !/^\d{4}-\d{2}-\d{2}$/.test(record.date || '') || (record.version && !/^\d+\.\d+$/.test(record.version)) || (record.note && (typeof record.note !== 'string' || record.note.length > 200))) throw new Error('攻略补充来源无效')
        // 原资源仓已有同帖或同作者更新图时优先上游，避免以后被本地快照降级。
        const existing = role.records.filter(r => r.author === record.author)
        if (existing.some(r => r.article === record.article || r.url === record.url || (r.date && r.date >= record.date))) continue
        role.records = role.records.filter(r => r.author !== record.author)
        role.records.push({ author:record.author, article:record.article, url:record.url, date:record.date, ...(record.version ? {version:record.version} : {}), ...(record.note ? {note:record.note} : {}) })
      }
    }
  }
  return validateGuideCatalog(result)
}
