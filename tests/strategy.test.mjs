import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'
import {buildGuideGame,validateGuideCatalog,chooseAuthors,imageUrl,articleUrl,applyGuideUpdates} from '../modules/strategy/files/utils/strategyCatalog.js'
import {parseGuideCommand,resolveGuideRole,resolveGuideQuery} from '../modules/strategy/files/utils/strategyNames.js'
import {createStrategyStore,parseGuideBlobs,strategyImageType} from '../modules/strategy/files/utils/strategyStore.js'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),base=path.join(root,'modules/strategy/files')
const snapshot=JSON.parse(fs.readFileSync(path.join(base,'resources/strategy/catalog.json'),'utf8'))
const sha='a'.repeat(40),url='https://upload-bbs.miyoushe.com/upload/2026/11/20/1/fixture.png'
const raw={author:'猫冬',article:'12345',url},files={'author.json':{strategy:['猫冬','Asgater']},'火/胡桃.json':{strategy:[raw]}}
const game=()=>buildGuideGame('gs',files,sha)
const fixture=()=>({schema:1,games:{gs:game(),sr:{...buildGuideGame('sr',files,sha)}}})
const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4])
const response=(b=png)=>({ok:true,status:200,headers:{get:()=>null},arrayBuffer:async()=>b})
function harness(t,extra={}){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'strategy-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const builtin=path.join(dir,'builtin.json');fs.writeFileSync(builtin,JSON.stringify(fixture()));return {dir,builtin,store:createStrategyStore({directory:path.join(dir,'data'),builtin,authorUpdater:false,...extra})}}
test('快照仅含两套指定源，当前全部作者、角色记录均有效',()=>{assert.equal(validateGuideCatalog(snapshot),snapshot);assert.deepEqual(Object.keys(snapshot.games),['gs','sr']);assert.equal(snapshot.games.gs.authors.length,11);assert.equal(snapshot.games.sr.authors.length,9);assert.equal(snapshot.games.gs.roles.length,129);assert.equal(snapshot.games.sr.roles.length,94)})
test('plus记录并入同角色且按作者与URL去重，不漏掉额外攻略',()=>{const result=buildGuideGame('gs',{...files,'火/胡桃_plus.json':{strategy:[raw,{...raw,author:'Asgater'}]}},sha);assert.equal(result.roles.length,1);assert.equal(result.roles[0].records.length,2)})
test('不接入名单外作者及空图片占位',()=>{const result=buildGuideGame('gs',{...files,'火/胡桃.json':{strategy:[{...raw,author:'其他作者'},{...raw,url:''}]}},sha);assert.equal(result.roles[0].records.length,0)})
test('兼容源中重复文章号URL前缀，不猜原帖链接',()=>{const result=buildGuideGame('gs',{...files,'火/胡桃.json':{strategy:[{...raw,url:raw.article+raw.url},{...raw,article:'',url:raw.url+'?v=2'}]}},sha);assert.equal(result.roles[0].records[0].url,url);assert.equal(result.roles[0].records[1].article,'')})
for(const value of ['http://upload-bbs.miyoushe.com/upload/x','https://127.0.0.1/a','https://upload-bbs.miyoushe.com.evil.test/upload/a','https://user:pass@upload-bbs.miyoushe.com/upload/a','file:///etc/passwd','https://gitee.com/other/image/raw/master/a.png'])test('拒绝不属于现有图片源的地址 '+value,()=>assert.equal(imageUrl(value),''))
test('原帖只接受可信的米游社/微博地址',()=>{assert.match(articleUrl(raw,'gs'),/\/ys\/article\/12345$/);assert.equal(articleUrl({...raw,articleUrl:'https://evil.test/a'},'gs'),'')})
test('源文件路径与内容异常拒绝更新',()=>{for(const bad of [{'../x.json':{}},{'火/胡桃.json':{strategy:{}}}])assert.throws(()=>buildGuideGame('gs',{...files,...bad},sha))})
test('来源支持全选、序号和名字去重，任何非法项整次拒绝',()=>{const d=game();assert.deepEqual(chooseAuthors(d,''),d.authors);assert.deepEqual(chooseAuthors(d,' 全部 '),d.authors);assert.deepEqual(chooseAuthors(d,'2,Asgater,1'),['Asgater','猫冬']);for(const bad of ['0','3','1,未知','1.5'])assert.throws(()=>chooseAuthors(d,bad))})
for(const [msg,g,q]of [['#胡桃攻略','gs','胡桃'],['胡桃功略','gs','胡桃'],['#原神胡桃攻略','gs','胡桃'],['#原神攻略 胡桃','gs','胡桃'],['#小火花攻略 胡桃','gs','胡桃'],['*流萤攻略','sr','流萤'],['#*流萤攻略','sr','流萤'],['#星铁流萤攻略','sr','流萤'],['#星铁攻略 流萤','sr','流萤'],['#xhh星铁流萤攻略','sr','流萤']])test('查询命令解析 '+msg,()=>{const p=parseGuideCommand(msg);assert.equal(p.game,g);assert.equal(p.query,q)})
for(const msg of ['#攻略来源','#攻略帮助','#攻略更新','#设置原神攻略来源 1','#胡桃图鉴'])test('管理和其它模块指令不误进攻略查询 '+msg,()=>assert.equal(parseGuideCommand(msg),null))
test('角色别名及多形态分别匹配，含分隔符的角色名归一化',async()=>{const gs=snapshot.games.gs,sr=snapshot.games.sr;assert.equal((await resolveGuideRole(gs,'gs','堂主'))[0].name,'胡桃');assert.equal((await resolveGuideRole(gs,'gs','火主'))[0].group,'火');assert.equal((await resolveGuideRole(sr,'sr','火主'))[0].group,'存护');assert.equal((await resolveGuideRole(sr,'sr','同谐 开拓者'))[0].group,'同谐');assert.ok((await resolveGuideRole(gs,'gs','旅行者')).length>1);assert.equal((await resolveGuideRole(sr,'sr','丹恒饮月'))[0].name,'丹恒•饮月')})
test('自动适配喵喵内置角色别名、Pro别名简称及星铁开拓者形态',async()=>{const miaoTables={gs:{alias:{},abbr:{}},sr:{alias:{'星神★阿哈':'星神阿哈,星神·阿哈,啊哈,阿哈,虚照,马老师','穹·同谐':'同谐主,同协主','刃Pro':'刃pro,牢刃pro'},abbr:{'星神★阿哈':'哈老师'}}},options={miaoTables,customAliasText:''};for(const alias of ['阿哈','虚照','马老师','哈老师'])assert.equal((await resolveGuideRole(snapshot.games.sr,'sr',alias,options))[0].name,'星神★阿哈');const trailblazer=await resolveGuideRole(snapshot.games.sr,'sr','同谐主',options);assert.equal(trailblazer[0].name,'开拓者');assert.equal(trailblazer[0].group,'同谐');assert.equal((await resolveGuideRole(snapshot.games.sr,'sr','牢刃pro',options))[0].name,'刃')})
test('喵喵自定义别名即时读取并覆盖内置映射',async()=>{const miaoTables={gs:{alias:{},abbr:{}},sr:{alias:{'星神★阿哈':'阿哈,虚照','黄泉':'黄泉'},abbr:{}}};const baseOptions={miaoTables,customAliasText:'黄泉：虚照'};assert.equal((await resolveGuideRole(snapshot.games.sr,'sr','虚照',baseOptions))[0].name,'黄泉');const updated=await resolveGuideRole(snapshot.games.sr,'sr','自定义阿哈',{...baseOptions,customAliasText:'星神★阿哈：自定义阿哈'});assert.equal(updated[0].name,'星神★阿哈')})
test('喵喵自定义别名文件每次查询读取，修改后无需重启攻略模块',async t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'miao-alias-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'config'));const file=path.join(root,'config/alias_sr.cfg'),miaoTables={sr:{alias:{'星神★阿哈':'阿哈','黄泉':'黄泉'},abbr:{}}};fs.writeFileSync(file,'星神★阿哈：临时别名\n');const options={miaoRoot:root,miaoTables};assert.equal((await resolveGuideRole(snapshot.games.sr,'sr','临时别名',options))[0].name,'星神★阿哈');fs.writeFileSync(file,'黄泉：临时别名\n');assert.equal((await resolveGuideRole(snapshot.games.sr,'sr','临时别名',options))[0].name,'黄泉')})
test('未指定游戏时按喵喵别名从原神回退到星铁，指定游戏则锁定',async()=>{const miaoTables={gs:{alias:{},abbr:{}},sr:{alias:{'星神★阿哈':'阿哈,虚照'},abbr:{}}},options={miaoTables,customAliasText:''},auto=await resolveGuideQuery(snapshot,parseGuideCommand('#阿哈攻略'),options),locked=await resolveGuideQuery(snapshot,parseGuideCommand('#原神阿哈攻略'),options);assert.equal(auto.game,'sr');assert.equal(auto.matches[0].name,'星神★阿哈');assert.equal(locked.game,'gs');assert.equal(locked.matches.length,0)})
test('默认本地读取快照，不联网、不依赖喵喵',async t=>{const h=harness(t,{git:()=>assert.fail(),fetcher:()=>assert.fail()});assert.equal((await h.store.catalog()).games.gs.roles[0].name,'胡桃')})
test('喵喵目录缺失或无效时回退独立常用别名',async()=>{const unavailable=path.join(os.tmpdir(),'missing-miao-'+process.pid);const matches=await resolveGuideRole(snapshot.games.gs,'gs','堂主',{miaoRoot:unavailable,customAliasText:''});assert.equal(matches[0].name,'胡桃')})
test('坏缓存回退内置目录，不自动删用户数据',async t=>{const h=harness(t);fs.mkdirSync(path.join(h.dir,'data'));fs.writeFileSync(path.join(h.dir,'data/catalog.json'),'bad');assert.equal((await h.store.catalog()).schema,1);assert.equal(fs.readFileSync(path.join(h.dir,'data/catalog.json'),'utf8'),'bad')})
test('图片魔数与限额检查，坏响应不能落盘',async t=>{const h=harness(t,{fetcher:async()=>response(Buffer.from('<html>not-image'))});await assert.rejects(h.store.image(url),/格式/);assert.equal(fs.existsSync(path.join(h.dir,'data/images')),false);assert.equal(strategyImageType(png),'png')})
test('大图片按Content-Length提前拒绝，不读取响应体',async t=>{const h=harness(t,{fetcher:async()=>({...response(),headers:{get:()=>String(25*1024*1024)},arrayBuffer:()=>assert.fail()})});await assert.rejects(h.store.image(url),/过大/)})
test('未知跳转地址在第二次网络请求前拒绝',async t=>{let calls=0;const h=harness(t,{fetcher:async()=>{calls++;return {ok:false,status:302,headers:{get:()=> 'http://127.0.0.1/private'}}}});await assert.rejects(h.store.image(url),/跳转地址/);assert.equal(calls,1)})
test('并发同图只下载一次，持久缓存跨实例复用',async t=>{let calls=0;const h=harness(t,{fetcher:async()=>{calls++;return response()}});const out=await Promise.all([h.store.image(url),h.store.image(url)]);assert.equal(calls,1);assert.equal(out[0],out[1]);const fresh=createStrategyStore({directory:h.store.directory,builtin:h.builtin,fetcher:()=>assert.fail()});assert.equal(await fresh.image(url),out[0])})
test('下载失败不残留半个缓存文件',async t=>{const h=harness(t,{fetcher:async()=>{throw Error('timeout')}});await assert.rejects(h.store.image(url));assert.equal(fs.existsSync(path.join(h.dir,'data/images')),false)})
function batch(rows){return Buffer.concat(Object.entries(rows).flatMap(([name,value])=>{const b=Buffer.from(JSON.stringify(value));return [Buffer.from(sha+' blob '+b.length+'\n'),b,Buffer.from('\n')]}))}
test('Git对象批量解析按长度而非换行拆正文',()=>{assert.deepEqual(parseGuideBlobs(batch(files),Object.keys(files)),files);assert.throws(()=>parseGuideBlobs(Buffer.from('bad\n'),['a']))})
test('更新只抓指定资源仓数据，并原子保存快照',async t=>{const calls=[];const h=harness(t,{git:async(args,opt)=>{calls.push({args,opt});if(args.includes('rev-parse'))return Buffer.from(sha+'\n');if(args.includes('ls-tree'))return Buffer.from(Object.keys(files).join('\0')+'\0');if(args.includes('cat-file'))return batch(files);return Buffer.alloc(0)}});await h.store.refresh(['gs']);assert.equal((await h.store.catalog()).games.gs.revision,sha);const fetch=calls.find(x=>x.args.includes('fetch'));assert.ok(fetch.args.includes('https://gitee.com/qsyhh_res/gs.git'));assert.equal(fs.existsSync(path.join(h.dir,'data/catalog.json')),true)})
test('部分资源仓失败保留该游戏并保存成功游戏',async t=>{const h=harness(t,{git:async args=>{if(args.includes('sr.git'))throw Error('offline');if(args.includes('rev-parse'))return Buffer.from(sha+'\n');if(args.includes('ls-tree'))return Buffer.from(Object.keys(files).join('\0')+'\0');if(args.includes('cat-file'))return batch(files);if(args.some(s=>s.endsWith('sr.git')))throw Error('offline');return Buffer.alloc(0)}});const out=await h.store.refresh();assert.match(out.authorRefresh.issues.join(' '),/星铁/);assert.equal(out.games.sr.repository,fixture().games.sr.repository);assert.equal(fs.existsSync(path.join(h.dir,'data/catalog.json')),true)})
function app(t,extra={}){
 const messages=[],writes=[],downloads=[];let guarded
 const roles={...game(),roles:[{id:'火/胡桃',group:'火',name:'胡桃',records:[{author:'猫冬',article:'https://www.miyoushe.com/ys/article/1',url,date:''},{author:'Asgater',article:'https://www.miyoushe.com/ys/article/2',url:url+'?v=2',date:''}]}]}
 const ctx={console,config:()=>({}),patchUserConfig:v=>writes.push(v),plugin:class{constructor(o){Object.assign(this,o)}},guardModule:(c,id,names)=>{guarded=names},GUIDE_REPOS:{gs:{label:'原神'},sr:{label:'星铁'}},chooseAuthors,parseGuideCommand,commandGame:m=>m.includes('星铁')||m.startsWith('*')?'sr':'gs',resolveGuideRole,resolveGuideQuery:(catalog,command)=>resolveGuideQuery(catalog,command,extra.miaoOptions||{}),segment:{image:f=>({type:'image',file:f})},replyQuote:async(e,m)=>messages.push(m),replySegments:async(e,segments,make)=>{if(e.group?.makeForwardMsg)messages.push(await make(e,segments));else for(const m of segments)messages.push(m)},strategyStore:{directory:'test'+Math.random(),catalog:async()=>({games:{gs:roles,sr:roles}}),image:async u=>{downloads.push(u);return 'fixture.png'},refresh:async()=>assert.fail()},...extra}
 const source=fs.readFileSync(path.join(base,'apps/strategy.js'),'utf8').replace(/^import .*$/gm,'').replace('export class','class').replace(/^export default .*$/gm,'')
 vm.createContext(ctx);vm.runInContext(source+';globalThis.app=new strategy()',ctx)
 return {app:ctx.app,ctx,messages,writes,downloads,guarded,e:{user_id:'fixture',self_id:'bot',isMaster:false,msg:'#胡桃攻略'}}
}
test('未识别普通查询放行其他插件，显式入口说明未收录',async t=>{const h=app(t);assert.equal(await h.app.query({...h.e,msg:'#未知攻略'}),false);await h.app.query({...h.e,msg:'#小火花攻略 未知'});assert.match(h.messages[0],/未收录/)})
test('QQBot OpenID样式身份可按喵喵别名查询并保留被动回复上下文',async t=>{const sent=[],downloads=[],miaoOptions={miaoTables:{gs:{alias:{},abbr:{}},sr:{alias:{'星神★阿哈':'阿哈,虚照'},abbr:{}}},customAliasText:''};const h=app(t,{miaoOptions,strategyStore:{directory:'qqbot-guide-fixture',catalog:async()=>({games:snapshot.games}),image:async u=>{downloads.push(u);return 'fixture.png'},refresh:async()=>assert.fail()},replySegments:async(event,segments)=>sent.push({event,segments})});const group={},event={...h.e,user_id:'qqbot:openid:fixture',self_id:'qqbot-app-id',original_msg:'#阿哈攻略',msg:'#阿哈攻略',group};assert.equal(await h.app.query(event),true);assert.equal(downloads.length,6);assert.equal(sent.length,1);assert.equal(sent[0].segments.length,6);assert.equal(sent[0].event.user_id,event.user_id);assert.equal(sent[0].event.self_id,event.self_id);assert.equal(sent[0].event.group,group);assert.match(sent[0].segments[0][1],/星铁/)})
test('无转发协议逐条发送且保留全部作者与原帖，不截掉第二来源',async t=>{const h=app(t);await h.app.query(h.e);assert.equal(h.downloads.length,2);assert.equal(h.messages.length,2);assert.match(h.messages[1][1],/Asgater/);assert.match(h.messages[0][1],/原帖/);assert.deepEqual(h.writes,[])})
test('合并转发节点数量与实发图片相同，不遗漏来源',async t=>{const h=app(t);await h.app.query({...h.e,group:{makeForwardMsg:async n=>n}});assert.equal(h.messages[0].length,3)})
test('普通用户不能设置或更新来源',async t=>{const h=app(t);assert.equal(await h.app.select(h.e),false);assert.equal(await h.app.refresh(h.e),false);assert.equal(h.writes.length,0)})
test('主人来源筛选写入插件配置，坏输入不部分保存',async t=>{const h=app(t);await h.app.select({...h.e,isMaster:true,msg:'#设置原神攻略来源 2'});assert.equal(h.writes[0].strategy_gs_authors,'Asgater');await h.app.select({...h.e,isMaster:true,msg:'#设置原神攻略来源 1,未知'});assert.equal(h.writes.length,1)})
test('所有新入口均受模块开关保护，帮助不被查询规则吃掉',t=>{const h=app(t);assert.deepEqual([...h.guarded].sort(),['query','refresh','select','sources']);for(const r of h.app.rule)assert.equal(r.reg.test('#攻略帮助'),false)})

test('允许Gitee现有图片库的官方CDN跳转，不放行其它库',()=>{assert.ok(imageUrl('https://raw.giteeusercontent.com/qsyhh_res/image/raw/master/gs/fixture.jpg?signature=fixture'));assert.equal(imageUrl('https://raw.giteeusercontent.com/other/image/raw/master/a.png'),'')})


const supplement=JSON.parse(fs.readFileSync(path.join(base,'resources/strategy/updates.json'),'utf8'))
test('7.3女皇/达妮卡各四位现有作者，版本与体验服提示保留',async()=>{
 const merged=applyGuideUpdates(snapshot,supplement)
 for(const [name,key]of [['安娜丝塔夏','冰神'],['达妮卡','女仆长']]){
  const role=merged.games.gs.roles.find(r=>r.name===name);assert.equal(role.records.length,4)
  assert.equal((await resolveGuideRole(merged.games.gs,'gs',key))[0].name,name)
  for(const record of role.records){assert.equal(record.version,'7.3');assert.ok(snapshot.games.gs.authors.includes(record.author));assert.match(record.article,/miyoushe/)}
  assert.match(role.records.find(r=>r.author==='猫冬').note,/创作体验服/)
 }
 assert.equal((await resolveGuideRole(merged.games.gs,'gs','女皇'))[0].name,'安娜丝塔夏')
 assert.equal((await resolveGuideRole(merged.games.gs,'gs','Danica'))[0].name,'达妮卡')
 assert.equal(merged.games.gs.authors.length,snapshot.games.gs.authors.length)
 assert.equal(snapshot.games.gs.roles.some(r=>r.name==='安娜丝塔夏'),false)
 assert.deepEqual(applyGuideUpdates(merged,supplement),merged)
})
test('补充数据只能用现有来源，非法作者或地址不修改原目录',()=>{
 for(const field of [{author:'陌生作者'},{url:'https://evil.test/guide.png'},{article:'https://evil.test/post'},{version:'invalid'}]){
  const bad=structuredClone(supplement);Object.assign(bad.games.gs[0].records[0],field)
  assert.throws(()=>applyGuideUpdates(snapshot,bad))
 }
 assert.equal(snapshot.games.gs.roles.length,129)
})
test('上游同作者已更新时不被7.3内置补充覆盖降级',()=>{
 const fresh=structuredClone(snapshot),row=structuredClone(supplement.games.gs[0]);row.records=[{...row.records[0],article:'https://www.miyoushe.com/ys/article/99999999',date:'2027-01-01'}]
 fresh.games.gs.roles.push(row)
 const merged=applyGuideUpdates(fresh,supplement),current=merged.games.gs.roles.find(r=>r.name==='安娜丝塔夏').records.find(r=>r.author===row.records[0].author)
 assert.match(current.article,/99999999/)
})
test('旧磁盘目录与正常攻略更新之后都保留7.3补充',async t=>{
 const h=harness(t,{git:async(args)=>{if(args.includes('rev-parse'))return Buffer.from(sha+'\n');if(args.includes('ls-tree'))return Buffer.from(Object.keys(files).join('\0')+'\0');if(args.includes('cat-file'))return batch(files);return Buffer.alloc(0)}})
 const record={...raw,article:'https://www.miyoushe.com/ys/article/12345',date:'2026-12-17',version:'7.3'}
 fs.writeFileSync(path.join(h.dir,'updates.json'),JSON.stringify({schema:1,games:{gs:[{id:'冰/安娜丝塔夏',group:'冰',name:'安娜丝塔夏',records:[record]}]}}))
 fs.mkdirSync(h.store.directory);fs.writeFileSync(path.join(h.store.directory,'catalog.json'),JSON.stringify(fixture()))
 assert.equal((await h.store.catalog()).games.gs.roles.find(r=>r.name==='安娜丝塔夏').records.length,1)
 const updated=await h.store.refresh(['gs']);assert.equal(updated.games.gs.roles.find(r=>r.name==='安娜丝塔夏').records.length,1)
 assert.equal((await h.store.catalog()).games.gs.roles.find(r=>r.name==='安娜丝塔夏').records.length,1)
})
test('来源列表与合并转发说明不出现资源仓标识',async t=>{
 const h=app(t);await h.app.sources({...h.e,msg:'#原神攻略来源'})
 assert.doesNotMatch(h.messages.join('\n'),/qsyhh|fork/i)
 await h.app.query({...h.e,group:{makeForwardMsg:async n=>n}})
 assert.doesNotMatch(JSON.stringify(h.messages),/qsyhh_res/)
})
