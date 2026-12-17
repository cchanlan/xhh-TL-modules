import {normalizeName,imageUrl,articleUrl,validateGuideCatalog} from './strategyCatalog.js'

// UID是来源作者的公开身份，不是用户Cookie；同名/改名均按UID核验。
export const GUIDE_AUTHOR_IDS=Object.freeze({
 '猫冬':'74019947','O丶Ha丶Yo':'255079205','Asgater':'79695828','HoYo青枫':'285802042','荧岁镇太辰':'176897769','卡玛sei亚':'201367735','关蝎':'82386584','祖安水稻公主':'159938966','地底Tv':'83147658','拓荒姬Offical':'286303638',
 '星穹中心':'368830308','紫喵Azunya':'75596302','清酒微殇':'380119074','让我摸个鱼吧Moyu':'352759746','小橙子阿':'73603011','祈鸢ya':'137101761','谢如赋':'299331411',
})
const GAME_IDS={gs:2,sr:6},LABEL={gs:'原神',sr:'星铁'}
const positive=/(?:一图流|图解|角色攻略|养成攻略|培养攻略|配装攻略|全方位养成|全面解析|角色攻略图鉴)/
const negative=/(?:材料全收集|突破材料|材料收集|原石统计|星琼统计|任务攻略|活动攻略|剧情解析|抽卡建议|版本前瞻汇总|全角色|全武器|卡池|UP角色|UP代理人|加点推荐|资源统计)/
const norm=s=>normalizeName(s).replace(/[「」『』【】《》“”\[\]！!：:|丨/&]/g,'')
export function postVersion(subject){return /(?:[vV]\s*|【|\[|^)(\d{1,2}\.\d{1,2})(?=[^\d]|$)/.exec(String(subject))?.[1]||''}
function operations(item){try{const ops=JSON.parse(item.post?.structured_content||'[]');return Array.isArray(ops)?ops:[]}catch{return []}}
function plain(item){return operations(item).map(x=>typeof x.insert==='string'?x.insert:'').join('')+' '+String(item.post?.content||'').replace(/<[^>]*>/g,' ')}
function dimensions(item){
 const out=new Map()
 for(const i of item.image_list||[])if(imageUrl(i?.url)&&Number(i.width)>0&&Number(i.height)>0)out.set(i.url,{url:i.url,width:Number(i.width),height:Number(i.height)})
 for(const op of operations(item))if(op.insert?.image&&imageUrl(op.insert.image)&&Number(op.attributes?.width)>0&&Number(op.attributes?.height)>0&&!out.has(op.insert.image))out.set(op.insert.image,{url:op.insert.image,width:Number(op.attributes.width),height:Number(op.attributes.height)})
 return [...out.values()]
}
export function guidePostRoles(item,game,data){
 const title=String(item.post?.subject||'')
 if(Number(item.post?.game_id)!==GAME_IDS[game]||!positive.test(title)||negative.test(title))return []
 const normalized=norm(title), matches=data.roles.filter(r=>r.name.length>=2&&normalized.includes(norm(r.name)))
 const names=[...new Set(matches.map(r=>r.name))].filter(name=>!matches.some(other=>other.name!==name&&norm(other.name).includes(norm(name))))
 if(names.length){
  const selected=[]
  for(const name of names){const options=matches.filter(r=>r.name===name);if(options.length===1)selected.push(options[0]);else {const typed=options.filter(r=>title.includes(r.group));if(typed.length===1)selected.push(typed[0])}}
  return selected
 }
 // 新角色只接受作者明确写在攻略标题内的名字；元素/命途未知时不猜。
 const candidates=[...title.matchAll(/[「『“]([^」』”]{2,20})[」』”]/g)].map(m=>m[1])
 const inline=/^(?:【[^】]+】|\[[^\]]+\])?\s*([^·•丨|\s]{2,20})[·•]\s*角色(?:攻略|养成|一图流攻略)/.exec(title)
 if(inline)candidates.push(inline[1])
 const aliasTitle=/(?:^|[-/]|】)\s*([\p{Script=Han}A-Za-z]{2,20})[·•]角色(?:攻略|养成|一图流攻略)/u.exec(title)
 if(aliasTitle)candidates.push(aliasTitle[1])
 const clean=[...new Set(candidates.filter(s=>/^[\p{Script=Han}A-Za-z·•]{2,20}$/u.test(s)&&!/(攻略|角色|版本|图解|原神|星铁|一图流|养成|元素|第.{1,3}期|集录|祈愿|天赋|推荐|素材|材料|配队)/.test(s)))]
 if(clean.length!==1)return []
 return [{id:'角色/'+clean[0],group:'角色',name:clean[0],records:[]}]
}
export function selectGuideImages(item,author,role,{multipleRoles=false}={}){
 const images=dimensions(item),ops=operations(item),selected=[];let text=''
 for(const op of ops){
  if(typeof op.insert==='string')text+=op.insert
  else if(op.insert?.image){
   const img=images.find(i=>i.url===op.insert.image),section=text.slice(-400)
   if(img&&img.width>=700&&img.height>=700){
    const specific=section.includes(role.name)
    if((author==='猫冬'&&/图鉴部分/.test(section))||(author==='荧岁镇太辰'&&/竖版/.test(section))||(/(?:长图版|完整长图|一图流版|养成总览)/.test(section)&&(!multipleRoles||specific)))selected.push(img)
    else if(multipleRoles&&specific&&/(一图流|配装|养成|培养|角色攻略)/.test(section)&&img.height/img.width>=1.3)selected.push(img)
   }
   text=''
  }
 }
 if(selected.length)return [...new Map(selected.map(i=>[i.url,i])).values()].slice(0,4)
 if(multipleRoles)return []
 const portraits=images.filter(i=>i.width>=900&&i.height>=1500&&i.height/i.width>=1.45&&i.height/i.width<=20)
 if(author==='Asgater'&&/一图流/.test(item.post.subject))return portraits.slice(0,1)
 if(author==='HoYo青枫'&&/图解/.test(item.post.subject)){
  const longest=portraits.slice().sort((a,b)=>b.height/b.width-a.height/a.width)
  if(longest[0]?.height/longest[0]?.width>=3)return longest.slice(0,1)
 }
 if(author==='荧岁镇太辰'&&/一图流/.test(item.post.subject))return portraits.slice(0,1)
 // 无法可靠区分封面/材料/多页正文时不猜；保留旧图并在更新统计中提示跳过。
 return portraits.length===1?portraits:[]
}
export function extractAuthorGuide(item,game,author,data){
 const uid=GUIDE_AUTHOR_IDS[author],post=item?.post
 if(!uid||String(item.user?.uid)!==uid||String(post?.uid)!==uid||!/^\d+$/.test(String(post?.post_id||'')))return []
 if (!Number.isFinite(Number(post.created_at)) || Number(post.created_at)<1) return []
 const roles=guidePostRoles(item,game,data),body=plain(item),version=postVersion(post.subject),preview=/(?:创作体验服|前瞻|测试服|体验服)/.test(post.subject)||/(?:本攻略|本帖|本贴|本贴根据|本帖根据)[\s\S]{0,80}(?:体验服|不代表最终)|不代表最终品质/.test(body)
 const records=[]
 for(const role of roles){
  const images=selectGuideImages(item,author,role,{multipleRoles:roles.length>1})
  for(const img of images){
   const date=/\/upload\/(\d{4}\/\d{2}\/\d{2})\//.exec(img.url)?.[1]?.replaceAll('/','-')||new Date(Number(post.created_at)*1000).toISOString().slice(0,10)
   const record={author,article:`https://www.miyoushe.com/${game==='gs'?'ys':'sr'}/article/${post.post_id}`,url:img.url,date,...(version?{version}:{}),...(preview?{note:'含体验服或前瞻资料，数值与效果请以正式服内容为准。'}:{}),postId:String(post.post_id),postUpdatedAt:Math.max(Number(post.updated_at)||0,Number(item.last_modify_time)||0,Number(post.created_at)||0),authorUid:uid,live:true}
   records.push({game,id:role.id,name:role.name,group:role.group,record})
  }
 }
 return records
}
const numberVersion=v=>/^\d+\.\d+$/.test(v||'')?v.split('.').map(Number):null
export function compareGuideRecord(a,b){
 const x=numberVersion(a.version),y=numberVersion(b.version)
 if(x&&y&&(x[0]!==y[0]||x[1]!==y[1]))return x[0]-y[0]||x[1]-y[1]
 if(x&&y&&a.article!==b.article){const ap=/体验服|前瞻/.test(a.note||''),bp=/体验服|前瞻/.test(b.note||'');if(ap!==bp)return ap?-1:1}
 return (Number(a.postUpdatedAt)||Date.parse(a.date)/1000||0)-(Number(b.postUpdatedAt)||Date.parse(b.date)/1000||0)
}
export function mergeAuthorGuides(catalog,entries){
 validateGuideCatalog(catalog);const result=structuredClone(catalog),groups=new Map()
 for(const entry of entries||[]){
  const data=result.games[entry?.game],r=entry?.record
  if(!data||!data.authors.includes(r?.author)||String(r.authorUid)!==GUIDE_AUTHOR_IDS[r.author]||!r.live||!imageUrl(r.url)||!articleUrl({articleUrl:r.article},entry.game)||!/^\d+$/.test(r.postId||'')||!Number.isSafeInteger(r.postUpdatedAt)||r.postUpdatedAt<1||!entry.name||typeof entry.name!=='string'||entry.name.length>80||entry.id!==`${entry.group}/${entry.name}`||!entry.group||/[/\\\r\n]/.test(entry.group))throw Error('作者攻略记录无效')
  const key=entry.game+':'+entry.id+':'+r.author
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(entry)
 }
 for(const items of groups.values()){
  items.sort((a,b)=>compareGuideRecord(b.record,a.record));const newest=items[0],data=result.games[newest.game]
  let role=data.roles.find(r=>r.id===newest.id)
  const byName=data.roles.filter(r=>r.name===newest.name)
  if(!role&&byName.length===1)role=byName[0]
  if(!role){role={id:newest.id,group:newest.group,name:newest.name,records:[]};data.roles.push(role)}
  const old=role.records.filter(r=>r.author===newest.record.author)
  if(old.some(r=>compareGuideRecord(r,newest.record)>0))continue
  role.records=role.records.filter(r=>r.author!==newest.record.author)
  const urls=new Set()
  for(const x of items.filter(x=>x.record.postId===newest.record.postId)){if(!urls.has(x.record.url)){urls.add(x.record.url);role.records.push(x.record)}}
 }
 return validateGuideCatalog(result)
}
export function createAuthorUpdater({fetcher,pace=450,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>Date.now(),pageLimit=3,detailLimit=8}={}){
 return async function refreshAuthorGuides(catalog,games){
  const start=now(),deadline=start+180000,issues=[],entries=[],authors=new Map(),stats={checked:0,failed:0,skipped:0,candidates:0,accepted:0,requests:0,truncated:0}
  for(const game of games)for(const author of catalog.games[game].authors){const uid=GUIDE_AUTHOR_IDS[author];if(!uid){issues.push(`${author}：仅支持资源仓更新`);stats.skipped++;continue}if(!authors.has(uid))authors.set(uid,{author,uid,games:[]});authors.get(uid).games.push(game)}
  let nextRequest=0,denied=0
  const request=async(endpoint,params)=>{
   if(now()>deadline||stats.requests>=160||denied>=3)throw Error('作者更新达到本轮安全上限')
   if(now()<nextRequest)await sleep(nextRequest-now());nextRequest=now()+pace;stats.requests++
   const url='https://bbs-api.miyoushe.com/'+endpoint+'?'+new URLSearchParams(params)
   const r=await fetcher(url,{redirect:'manual',size:8*1024*1024,headers:{'x-rpc-app_version':'2.119.2','x-rpc-client_type':'4',Referer:'https://www.miyoushe.com/'},signal:AbortSignal.timeout(15000)})
   if(!r.ok){r.body?.destroy?.();if([403,429].includes(r.status))denied++;throw Error('公开社区接口暂不可访问')}
   const res=await r.json();if(res.retcode!==0)throw Error('公开社区接口查询失败');return res.data
  }
  const previous=catalog.authorRefresh?.cursors||{},cursors={...previous}
  for(const profile of authors.values()){
   if(now()>deadline||stats.requests>=160||denied>=3){issues.push('剩余作者达到本轮请求上限，旧数据保留');stats.truncated++;break}
   const accepted=[];let page=0,offset='0',details=0,complete=false,newest=0,scanned=new Set()
   try{
    while(page<Math.max(1,Math.min(5,Number(pageLimit)||3))){
     const data=await request('post/wapi/userPost',{uid:profile.uid,page_size:'20',offset})
     if(!Array.isArray(data?.list))throw Error('作者帖子列表格式异常')
     page++;let allOlder=!!previous[profile.uid]
     for(const item of data.list){
      const p=item?.post;if(!p||String(item.user?.uid)!==profile.uid||String(p.uid)!==profile.uid||!/^\d+$/.test(String(p.post_id||'')))continue
      const stamp=Math.max(Number(p.updated_at)||0,Number(item.last_modify_time)||0,Number(p.created_at)||0);newest=Math.max(newest,stamp)
      if(stamp>=Number(previous[profile.uid]||0))allOlder=false
      if(scanned.has(String(p.post_id)))continue;scanned.add(String(p.post_id))
      const matched=profile.games.filter(g=>guidePostRoles(item,g,catalog.games[g]).length)
      if(!matched.length)continue;stats.candidates++
      let extracted=matched.flatMap(g=>extractAuthorGuide(item,g,profile.author,catalog.games[g]))
      // userPost通常已含完整structured_content与图片尺寸；缺字段才读取单帖，避免重复拉取。
      if(!extracted.length&&details<detailLimit){details++;const detail=await request('post/wapi/getPostFull',{post_id:String(p.post_id),read:'1'});if(detail?.post)extracted=matched.flatMap(g=>extractAuthorGuide(detail.post,g,profile.author,catalog.games[g]))}
      if(extracted.length)accepted.push(...extracted);else stats.skipped++
     }
     if(data.is_last||!data.list.length||allOlder){complete=true;break}
     const next=String(data.next_offset||'');if(!/^\d+$/.test(next)||next===offset)throw Error('作者帖子分页游标无效');offset=next
    }
    if(!complete)stats.truncated++
    entries.push(...accepted);stats.checked++;if(newest)cursors[profile.uid]=newest
   }catch(error){stats.failed++;issues.push(`${profile.author}：检查未完成，保留该作者旧数据`)}
  }
  stats.accepted=entries.length
  return {entries,report:{checkedAt:new Date(now()).toISOString(),games,stats,issues,cursors}}
 }
}
