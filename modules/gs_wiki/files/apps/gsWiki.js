import { isQQBot, qqbotCommandText } from '../utils/qqbotImage.js'
import { wikiPriority } from '../utils/wikiDispatch.js'
import { replyImage } from '../utils/replyHelper.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import plugin from '../../../lib/plugins/plugin.js'
import { config, getImageFormat, getRenderScaleValue } from '../utils/pluginConfig.js'
import { guardModule } from '../utils/modules.js'
import { renderTpl, imageFormatForEvent } from '../utils/render.js'
import { getWikiIndex, getWikiPage, refreshWikiIndex } from '../utils/gsWikiClient.js'
import { resolveWikiName, wikiCategory, parseWikiCommand } from '../utils/gsWikiNames.js'
import { normalizeWikiPage } from '../utils/gsWikiView.js'
import { enrichWikiAssets } from '../utils/gsWikiAssets.js'
import { cacheName, imageType, readCache, writeCache, withWikiCache } from '../utils/gsWikiCache.js'
import { paginateWiki } from '../utils/gsWikiPagination.js'

// 部分宿主不公开规则表，仍保留已知同名指令的保护。
const loader = await import('../../../lib/plugins/loader.js').then(m => m.default).catch(() => null)
// 模板更新后仅隔离旧成图，沿用已下载的词条和素材。
const templateHash = createHash('sha256').update(readFileSync(new URL('../resources/gs_wiki/gs_wiki.html', import.meta.url))).digest('hex')
const active = new Set()
let refreshing
export class gsWiki extends plugin {
  constructor() {
    const priority = Number(config().gs_wiki_priority)
    super({ name: '小火花原神图鉴', dsc: 'nanoka 原神图鉴', event: 'message',
      priority: Number.isFinite(priority) ? priority : 9,
      rule: [
        { reg: '^#(?:小火花|xhh)图鉴更新$', fnc: 'refresh', permission: 'master' },
        { reg: '^#(?:小火花|xhh|原神)图鉴目录$', fnc: 'catalog' },
        { reg: '^#[^\r\n]{1,120}$', fnc: 'query' },
      ] })
  }
  async refresh(e) {
    if (!e.isMaster) return false
    if (refreshing) { await e.reply('图鉴目录正在更新，请稍后查看'); return true }
    await e.reply('正在更新原神图鉴目录')
    refreshing = withWikiCache(refreshWikiIndex)
    try {
      const index = await refreshing
      await e.reply(`原神图鉴目录已更新，共${index.entries.length}个词条`)
    } catch (error) {
      globalThis.logger?.error?.('[小火花图鉴] 更新失败', error)
      await e.reply('图鉴目录更新失败，请稍后重试')
    } finally { refreshing = null }
    return true
  }
  async catalog(e) {
    try {
      const index = await withWikiCache(() => getWikiIndex())
      await e.reply(['原神图鉴目录 · nanoka', '含未实装词条，测试数据可能调整', ...index.categories.filter(row => row.id !== '25').map(row => `${row.name}：${row.count}`),
        '发送 #苍耀、#火神专武、#女皇专武、#绝缘套 查询',
        '新测试武器：#萍末专武、#钟离新专武（暂名，未实装）',
        '查物品请发 #原石图鉴、#尘歌壶图鉴、#精准计算图鉴', '同名时发送 #原神图鉴 分类 名称',
        '查看完整内容：#原神图鉴 名称 详情', '查看指定章节：#原神图鉴 名称 章节 章节名'].join('\n'))
    } catch (error) {
      globalThis.logger?.error?.('[小火花图鉴] 目录失败', error)
      await e.reply('图鉴目录暂时不可用，请稍后重试')
    }
    return true
  }
  async query(e) {
    const text = qqbotCommandText(e)
    if (isQQBot(e) && /^#+(?:原神版本|星铁版本|鸣潮兑换码?|原神图鉴|星铁图鉴)帮助$/.test(text.trim())) {
      const registered = loader?.priority?.some(item => item.plugin?.name === '[小火花]帮助' && item.plugin.rule?.some(r => r.fnc === 'quickHelp'))
      globalThis.logger?.warn?.(`[xhh-TL][分发] 官机子帮助进入图鉴，提前入口${registered ? '已注册，请检查板块开关、会话过滤和指令前缀' : '未检测到，请核对实际加载的核心'}`)
      return false
    }
    const priority = wikiPriority(loader, e, text)
    const command = parseWikiCommand(text, priority)
    if (isQQBot(e) && !command && priority?.length && !text.endsWith('帮助')) {
      const log = /(?:图鉴|专武)/.test(text) ? 'info' : 'debug'
      globalThis.logger?.[log]?.('[xhh-TL][图鉴让行] gs_wiki 匹配当前会话的 genshin 规则')
    }
    if (!command) return false
    return withWikiCache(() => this.lookup(e, command))
  }
  async lookup(e, command) {
    let index, matches
    try {
      index = await getWikiIndex(!command.reportMiss)
      // “莉奈娅的博物图鉴”等正式名称自带“图鉴”，优先查全名，再按指令后缀解析。
      for (const name of [command.fullName, command.query]) {
        if (!name) continue
        matches = command.explicit && /^(?:[a-z]+-)?\d+$/.test(name)
          ? index.entries.filter(row => row.id === name || row.gameId === name)
          : await resolveWikiName(index, name)
        if (!matches.length) {
          const parts = name.match(/^(\S+)\s+(.+)$/)
          if (parts) matches = await resolveWikiName(index, parts[2], parts[1])
        }
        if (matches.length) { command.query = name; break }
      }
    } catch (error) {
      globalThis.logger?.error?.('[小火花图鉴] 名称查询失败', error)
      if (!command.reportMiss) return false
      await e.reply('图鉴暂时不可用，请稍后重试')
      return true
    }
    if (matches.some(entry => entry.categories.includes('25'))) return false
    matches = matches.filter(entry => !entry.categories.includes('25'))
    if (!matches.length) {
      if (isQQBot(e) && (command.explicit || command.query.endsWith('专武'))) {
        globalThis.logger?.info?.('[xhh-TL][分发] gs_wiki 本地索引未命中')
      }
      if (!command.reportMiss) return false
      await e.reply('未找到该图鉴，请发送 #原神图鉴目录 查看分类')
      return true
    }
    if (matches.length > 1) {
      await e.reply(['找到同名图鉴，请带分类查询：', ...matches.map(row => `${row.name}（${wikiCategory(index, row)}）→ #原神图鉴 ${row.id}`)].join('\n'))
      return true
    }
    if (isQQBot(e)) globalThis.logger?.info?.('[xhh-TL][分发] gs_wiki 已命中唯一词条')
    const key = `${e.self_id || ''}:${e.group_id || e.user_id}:${matches[0].id}`
    if (active.has(key)) return true
    if (active.size >= 2) { await e.reply('图鉴正在出图，请稍后再试'); return true }
    active.add(key)
    try {
      index = await getWikiIndex()
      const entry = index.entries.find(row => row.id === matches[0].id)
      if (!entry) return false
      // 单页概览按词条复用（不同别名同图）。章节、全文及多页仍按请求生成翻页提示。
      const simple = !command.detail && command.pageNumber === 1
      const format = imageFormatForEvent(e, getImageFormat())
      const cache = simple && cacheName('page', [templateHash, index.updatedAt, entry.version, entry.id,
        getRenderScaleValue(config()), format], format)
      const saved = cache && await readCache(cache)
      if (saved) { await replyImage(e, saved); return true }
      const page = await getWikiPage(entry.id, index)
      const view = normalizeWikiPage(page, { detail: command.detail, section: command.section, category: wikiCategory(index, entry) })
      if (command.section && !view.availableSections.includes(command.section)) {
        await e.reply(`可查看的章节：\n${view.availableSections.join('\n')}\n发送 #原神图鉴 ${matches[0].name} 章节 章节名`)
        return true
      }
      const pages = paginateWiki(view)
      if (command.pageNumber > pages.length) { await e.reply(`该图鉴共${pages.length}页，请重新选择页码`); return true }
      const data = pages[command.pageNumber - 1]
      data.nextCommand = `#原神图鉴 ${command.query}${command.section ? ' 章节 ' + command.section : command.detail ? ' 详情' : ''} 第${Math.min(command.pageNumber + 1, pages.length)}页`
      const complete = await enrichWikiAssets(data, index.updatedAt)
      const buffer = await renderTpl(e, { tpl: 'gs_wiki/gs_wiki', data, saveId: `wiki-${page.id}-${data.pageNumber}`, reply: false, rem: true })
      if (!buffer) throw new Error('Wiki render failed')
      if (cache && complete && pages.length === 1 && imageType(buffer)) await writeCache(cache, buffer)
      await replyImage(e, buffer)
      if (pages.length > 1) await e.reply(`第${command.pageNumber}/${pages.length}页${command.pageNumber < pages.length ? '，继续查看：' + data.nextCommand : ''}`)
    } catch (error) {
      globalThis.logger?.error?.('[小火花图鉴] 查询出图失败', error)
      await e.reply('图鉴出图失败，请稍后重试')
    } finally { active.delete(key) }
    return true
  }
}
guardModule(gsWiki, 'gs_wiki', ['query', 'catalog', 'refresh'])
