import plugin from '../../../lib/plugins/plugin.js'
import { config, patchUserConfig } from '../utils/pluginConfig.js'
import { guardModule } from '../utils/modules.js'
import { replyQuote, replySegments } from '../utils/replyHelper.js'
import { GUIDE_REPOS, chooseAuthors } from '../utils/strategyCatalog.js'
import { parseGuideCommand, commandGame, resolveGuideQuery } from '../utils/strategyNames.js'
import { strategyStore } from '../utils/strategyStore.js'
const ADMIN_PREFIX='(?:#?\\*|#)?(?:小火花|xhh)?'
const active=globalThis[Symbol.for('xhh-TL.strategy.requests')] ||= new Set()
export class strategy extends plugin {
  constructor(){
    const n=Number(config().strategy_priority)
    super({name:'小火花角色攻略',dsc:'原神/星铁角色攻略',event:'message',priority:Number.isFinite(n)?n:-110,rule:[
      {reg:new RegExp('^'+ADMIN_PREFIX+'(?:原神|星铁)?攻略来源$','i'),fnc:'sources'},
      {reg:new RegExp('^'+ADMIN_PREFIX+'设置(?:原神|星铁)?攻略来源\\s+[^\\r\\n]+$','i'),fnc:'select',permission:'master'},
      {reg:new RegExp('^'+ADMIN_PREFIX+'(?:原神|星铁)?攻略更新$','i'),fnc:'refresh',permission:'master'},
      {reg:/^(?:#?\*|#)?(?:小火花|xhh)?(?:原神|星铁)?[^\r\n]{1,60}(?:攻略|功略)$/i,fnc:'query'},
      {reg:/^#?(?:小火花|xhh)?(?:原神|星铁)?(?:攻略|功略)\s+[^\r\n]{1,60}$/i,fnc:'query'},
    ]})
  }
  async sources(e){
    const game=commandGame(e.original_msg||e.msg),data=(await strategyStore.catalog()).games[game]
    let selected,error
    try{selected=chooseAuthors(data,config()['strategy_'+game+'_authors'])}catch(err){selected=[];error=err.message}
    await replyQuote(e,[`${GUIDE_REPOS[game].label}攻略来源`,...data.authors.map((a,i)=>`${i+1}. ${a}${selected.includes(a)?' ✓':''}`),error||`当前：${selected.length===data.authors.length?'全部':selected.join('、')}`,
      `主人设置：#设置${GUIDE_REPOS[game].label}攻略来源 1,2；恢复全部：#设置${GUIDE_REPOS[game].label}攻略来源 全部`,
      `数据版本：${data.revision.slice(0,7)}；源中可能包含历史攻略，请以游戏内实际内容为准。`].join('\n'));return true
  }
  async select(e){
    if(!e.isMaster)return false
    const text=String(e.original_msg||e.msg),game=commandGame(text),input=text.replace(/^.*?攻略来源\s+/,'').trim()
    try{
      const data=(await strategyStore.catalog()).games[game],names=chooseAuthors(data,input)
      patchUserConfig({['strategy_'+game+'_authors']:names.length===data.authors.length?'':names.join(',')})
      await replyQuote(e,`${GUIDE_REPOS[game].label}攻略来源已保存：${names.length===data.authors.length?'全部':names.join('、')}`)
    }catch(error){await replyQuote(e,error.message==='攻略来源不在当前名单中，请先查看攻略来源列表'?error.message:'攻略来源设置失败，请检查输入后重试')}
    return true
  }
  async refresh(e){
    if(!e.isMaster)return false
    const text=String(e.original_msg||e.msg),games=/原神|星铁/.test(text)||/^#?\*/.test(text)?[commandGame(text)]:['gs','sr']
    const key='refresh:'+strategyStore.directory
    if(active.has(key)){await replyQuote(e,'攻略来源正在更新，请稍后查看');return true}
    active.add(key)
    try{
      await replyQuote(e,'正在更新攻略资源并检查现有作者的新帖，请稍候…')
      const result=await strategyStore.refresh(games,{pageLimit:config().strategy_update_pages||3})
      const report=result.authorRefresh,stats=report?.stats
      await replyQuote(e,['攻略更新完成',...games.map(g=>`${GUIDE_REPOS[g].label}：${result.games[g].roles.length}个角色条目，${result.games[g].authors.length}组来源`),
        ...(stats?[`已检查${stats.checked}位作者，本轮新增或更新${stats.changed||0}张攻略`,...(stats.skipped?[`有${stats.skipped}项暂无公开接口或图片格式无法确认，保留原数据`]:[]),...(stats.truncated?['本轮仅检查最近帖子；较早历史内容仍由资源仓提供']:[])]:[]),
        ...(report?.issues?.length?['部分来源未完成：',...report.issues]:[])].join('\n'))
    }catch(error){globalThis.logger?.error?.('[小火花攻略] 来源更新失败：'+(error.code||error.name));await replyQuote(e,'攻略更新未完成，已保留原有数据；请检查网络是否能访问资源仓和米游社后重试')}
    finally{active.delete(key)}return true
  }
  async query(e){
    const command=parseGuideCommand(e.original_msg||e.msg);if(!command)return false
    let game=command.game,data,matches
    try{
      const catalog=await strategyStore.catalog(),resolved=await resolveGuideQuery(catalog,command)
      game=resolved.game;matches=resolved.matches;data=catalog.games[game]
    }catch(error){globalThis.logger?.error?.('[小火花攻略] 目录读取失败：'+error.name);await replyQuote(e,'攻略目录暂时不可用，请稍后重试');return true}
    const key=String(e.self_id||'')+':'+String(e.user_id||'')+':'+game
    if(!matches.length){if(command.explicit){await replyQuote(e,'现有攻略来源未收录该角色，请检查角色全名；不会自动补入其他来源');return true}return false}
    if(matches.length>1){await replyQuote(e,['这个角色有多个形态，请指定元素或命途：',...matches.map(r=>`${game==='gs'?'#':'*'}${r.group} ${r.name}攻略`)].join('\n'));return true}
    if(active.has(key)){await replyQuote(e,'你的攻略查询正在处理，请稍候');return true}active.add(key)
    try{
      const role=matches[0],authors=chooseAuthors(data,config()['strategy_'+game+'_authors'])
      const records=role.records.filter(r=>authors.includes(r.author)).slice().sort((a,b)=>b.date.localeCompare(a.date)||authors.indexOf(a.author)-authors.indexOf(b.author))
      if(!records.length){await replyQuote(e,'现有攻略来源没有该角色的可用攻略；可发送 #'+GUIDE_REPOS[game].label+'攻略来源 查看当前筛选');return true}
      const segments=[];let failed=0
      for(const record of records){
        try{
          const file=await strategyStore.image(record.url,record.postUpdatedAt||'')
          const age=record.date&&Date.now()-Date.parse(record.date)>180*86400000?'\n提示：图片来源日期较早，部分内容可能已变化。':''
          segments.push([segment.image(file),`${GUIDE_REPOS[game].label} · ${role.name}（${role.group}）\n作者：${record.author}\n原帖：${record.article || '源仓未提供'}${record.date?'\n图片来源日期：'+record.date:''}${record.version?'\n适用版本：'+record.version:''}${record.note?'\n提示：'+record.note:''}${age}`])
        }catch(error){failed++;globalThis.logger?.warn?.('[小火花攻略] 图片未获取：'+error.name)}
      }
      if(!segments.length){await replyQuote(e,'攻略图片暂时无法获取，原帖仍可查看：\n'+records.map(r=>r.author+'：'+(r.article || '源仓未提供原帖链接')).join('\n'));return true}
      if(segments.length===1)await replyQuote(e,segments[0])
      else await replySegments(e,segments,async(event,items)=>{
        const channel=event.group||event.friend
        return channel.makeForwardMsg([{nickname:'小火花攻略',user_id:event.self_id,message:`${role.name}攻略 · ${items.length}张\n保留原作者与原帖链接`},...items.map(message=>({nickname:'攻略来源',user_id:event.self_id,message}))])
      })
      if(failed)await replyQuote(e,`${failed}张攻略图片暂未获取，已发送其余${segments.length}张；未更换为其他来源。`)
      return true
    }catch(error){globalThis.logger?.error?.('[小火花攻略] 查询失败：'+error.name);await replyQuote(e,'攻略查询或发送未完成，请稍后重试；可先查看攻略来源设置');return true}
    finally{active.delete(key)}
  }
}
guardModule(strategy,'strategy',['query','sources','select','refresh'])
export default strategy
