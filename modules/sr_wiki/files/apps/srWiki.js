import { isQQBot, qqbotCommandText } from '../utils/qqbotImage.js'
import { wikiPriority } from '../utils/wikiDispatch.js'
import { replyImage } from '../utils/replyHelper.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import plugin from '../../../lib/plugins/plugin.js'
import { config, getImageFormat, getRenderScaleValue } from '../utils/pluginConfig.js'
import { guardModule } from '../utils/modules.js'
import { renderTpl, imageFormatForEvent } from '../utils/render.js'
import { getWikiIndex, enrichWikiAssets, getWikiPage, refreshWikiIndex } from '../utils/srWikiClient.js'
import CharWiki from '../../miao-plugin/apps/wiki/CharWiki.js'
import { resolveWikiName, wikiCategory, miaoRoleWikiCommand, parseWikiCommand } from '../utils/srWikiNames.js'
import { normalizeWikiPage, paginateWiki } from '../utils/srWikiView.js'
import { cacheName, imageType, readCache, writeCache, withWikiCache } from '../utils/srWikiCache.js'

// 部分宿主不公开规则表，仍保留已知同名指令的保护。
const loader = await import('../../../lib/plugins/loader.js').then(m => m.default).catch(() => null)
// 模板更新后仅隔离旧成图，沿用已下载的词条和素材。
const templateHash = createHash('sha256').update(readFileSync(new URL('../resources/sr_wiki/sr_wiki.html', import.meta.url))).digest('hex')
const active = new Set()
let refreshing
export class srWiki extends plugin {
  constructor() {
    const priority = Number(config().sr_wiki_priority)
    super({ name: '小火花星铁图鉴', dsc: 'nanoka 星铁图鉴', event: 'message',
      priority: Number.isFinite(priority) ? priority : 9,
      rule: [
        { reg: /^(?:#?\*|#星铁)图鉴更新$/, fnc: 'refresh', permission: 'master' },
        { reg: /^(?:#?\*|#星铁)图鉴目录$/, fnc: 'catalog' },
        { reg: /^(?:#?\*|#星铁)[^\r\n]{1,120}$/, fnc: 'query' },
      ] })
  }
  async refresh(e) {
    if (!e.isMaster) return false
    if (refreshing) { await e.reply('图鉴目录正在更新，请稍后查看'); return true }
    await e.reply('正在更新星铁图鉴目录')
    refreshing = withWikiCache(refreshWikiIndex)
    try {
      const index = await refreshing
      await e.reply(`星铁图鉴目录已更新，共${index.entries.length}个词条`)
    } catch (error) {
      globalThis.logger?.error?.('[小火花星铁图鉴] 更新失败', error)
      await e.reply('图鉴目录更新失败，请稍后重试')
    } finally { refreshing = null }
    return true
  }
  async catalog(e) {
    try {
      const index = await withWikiCache(() => getWikiIndex())
      await e.reply(['星铁图鉴目录 · nanoka', '含未实装词条，测试数据可能调整', ...index.categories.map(row => `${row.name}：${row.count}`),
        '发送 *阿哈专武、*于夜色中、*量子套、*星轨专票 或 *星琼图鉴', '同名时发送 #星铁图鉴 分类 名称',
        '查看完整内容：#星铁图鉴 名称 详情', '查看指定章节：#星铁图鉴 名称 章节 章节名'].join('\n'))
    } catch (error) {
      globalThis.logger?.error?.('[小火花星铁图鉴] 目录失败', error)
      await e.reply('图鉴目录暂时不可用，请稍后重试')
    }
    return true
  }
  async query(e) {
    const text = qqbotCommandText(e)
    const original = qqbotCommandText(e, e.original_msg ?? e.msg)
    const miaoCommand = miaoRoleWikiCommand(text, original)
    if (miaoCommand) {
      const miaoEvent = Object.create(e)
      Object.defineProperties(miaoEvent, {
        msg: { configurable: true, writable: true, value: miaoCommand },
        original_msg: { configurable: true, writable: true, value: miaoCommand },
      })
      if (CharWiki.check(miaoEvent)) return await CharWiki.wiki(miaoEvent)
    }
    const priority = wikiPriority(loader, e, text, original)
    const command = parseWikiCommand(text, priority, original)
    if (isQQBot(e) && !command && priority?.length && !text.endsWith('帮助')) {
      const log = /(?:图鉴|专武)/.test(text) ? 'info' : 'debug'
      globalThis.logger?.[log]?.('[xhh-TL][图鉴让行] sr_wiki 匹配当前会话的 genshin 规则')
    }
    if (!command || e.wikiMode) return false
    return withWikiCache(() => this.lookup(e, command))
  }
  async lookup(e, command) {
    let index, matches
    try {
      index = await getWikiIndex(!command.reportMiss)
      // 部分物品全名自带图鉴后缀。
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
      globalThis.logger?.error?.('[小火花星铁图鉴] 名称查询失败', error)
      if (!command.reportMiss) return false
      await e.reply('图鉴暂时不可用，请稍后重试')
      return true
    }
    if (!matches.length) {
      if (isQQBot(e) && (command.explicit || command.query.endsWith('专武'))) {
        globalThis.logger?.info?.('[xhh-TL][分发] sr_wiki 本地索引未命中')
      }
      if (!command.reportMiss) return false
      await e.reply('未找到该图鉴，请发送 #星铁图鉴目录 查看分类')
      return true
    }
    if (matches.length > 1) {
      await e.reply(['找到同名图鉴，请带分类查询：', ...matches.map(row => `${row.name}（${wikiCategory(index, row)}）→ #星铁图鉴 ${row.id}`)].join('\n'))
      return true
    }
    if (isQQBot(e)) globalThis.logger?.info?.('[xhh-TL][分发] sr_wiki 已命中唯一词条')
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
      const page = await getWikiPage(entry, index)
      const view = normalizeWikiPage(page, { detail: command.detail, section: command.section, category: wikiCategory(index, entry) })
      if (command.section && !view.availableSections.includes(command.section)) {
        await e.reply(`可查看的章节：\n${view.availableSections.join('\n')}\n发送 #星铁图鉴 ${matches[0].name} 章节 章节名`)
        return true
      }
      const pages = paginateWiki(view)
      if (command.pageNumber > pages.length) { await e.reply(`该图鉴共${pages.length}页，请重新选择页码`); return true }
      const data = pages[command.pageNumber - 1]
      data.nextCommand = `#星铁图鉴 ${command.query}${command.section ? ' 章节 ' + command.section : command.detail ? ' 详情' : ''} 第${Math.min(command.pageNumber + 1, pages.length)}页`
      const complete = await enrichWikiAssets(data, index.updatedAt)
      const buffer = await renderTpl(e, { tpl: 'sr_wiki/sr_wiki', data, saveId: `srwiki-${entry.id}-${data.pageNumber}`, reply: false, rem: true })
      if (!buffer) throw new Error('Wiki render failed')
      if (cache && complete && pages.length === 1 && imageType(buffer)) await writeCache(cache, buffer)
      await replyImage(e, buffer)
      if (pages.length > 1) await e.reply(`第${command.pageNumber}/${pages.length}页${command.pageNumber < pages.length ? '，继续查看：' + data.nextCommand : ''}`)
    } catch (error) {
      globalThis.logger?.error?.('[小火花星铁图鉴] 查询出图失败', error)
      await e.reply('图鉴出图失败，请稍后重试')
    } finally { active.delete(key) }
    return true
  }
}
guardModule(srWiki, 'sr_wiki', ['query', 'catalog', 'refresh'])
