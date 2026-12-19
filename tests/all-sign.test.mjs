import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const read=name=>fs.readFileSync(path.join(root,'modules/auto_sign/files',name),'utf8')
const strip=s=>s.replace(/^import .*$/gm,'').replace(/^export default .*$/gm,'').replace(/export (async )?function/g,'$1function').replace('export class','class')
const ck='account_id=11;cookie_token=fixture', role={game_biz:'hk4e_cn',game_uid:'1001',region:'cn_gf01'}
function harness(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'all-sign-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const replies=[],calls=[],reports=[],privateMessages=[],settings={};let current=true
 const user={qq:'owner',mysUsers:{11:{ck,uids:{gs:['1001']}}}}
 const ctx={signTargetLabel:()=> '开启计划的群',replyImage:async(e,image)=>e.reply(image),pushSignSummary:async info=>{if(info.current()&&(!info.image||info.supplement))replies.push(info.text)},signCookieFor:(u,id)=>{const a=u?.mysUsers?.[id];return a&&a.type!=='hoyolab'&&a.ck&&new RegExp('(?:account_id|ltuid)(?:_v2)?='+id+'(?:;|$)').test(a.ck)&&/cookie_token(?:_v2)?=/.test(a.ck)?a.ck:''},console,fs,path,process,AbortSignal,pluginDir:dir,config:()=>settings,logger:{error(){},warn(){},debug(){},mark(){}},setTimeout:fn=>{fn();return 0},plugin:class{constructor(o){Object.assign(this,o)}},Runtime:class{},guardModule(){},quoteEnabled:()=>false,moment:()=>({format:()=>''}),taskIsCurrent:()=>current,
 subscriptionRoute:e=>({bot:e.self_id,group:e.group_id,user:e.user_id,account:e.user_id,revision:'r'}),subscriptionMatches:(a,b)=>JSON.stringify(a)===JSON.stringify(b),canChangeSubscription:()=>true,ownsSubscription:()=>true,
 scheduledEvent:(qq,g,r)=>({user_id:r.user||qq,originalUserId:r.account||qq,group_id:g,self_id:r.bot}),deliveryGroup:()=>({group:{sendMsg:async m=>replies.push(m)}}),protocolId:id=>/^\d+$/.test(String(id))?Number(id):String(id),resolveDeliveryBot:()=>({pickFriend:id=>({sendMsg:async text=>{privateMessages.push({id,text});return {message_id:'private-test'}}})}),deliveryRejected:()=>false,
 createUser:async(q,e)=>{calls.push({q,e});return user},hasRuntimeBinding:()=>true,getServer:()=> 'cn_gf01',getSignAccounts:()=>[{uid:'1001',ltuid:'11',ck}],getHygSignAccounts:async()=>({accounts:[],errors:[]}),getAllSignOwners:async()=>['owner','duplicate'],discoverSignAccounts:async(u,{seen})=>{const games={gs:[],sr:[],zzz:[],hyg:[]};if(!seen.has('11'))games.gs.push({uid:'1001',region:'cn_gf01',ltuid:'11',ck});seen.add('11');return {games,errors:[]}},signOne:async(uid,c,g)=>{calls.push({sign:uid,g});return {uid,code:'ok',game:g}},GAME_LABEL:{gs:'原神',sr:'星铁',zzz:'绝区零',hyg:'星布谷地'},...extra}
 vm.createContext(ctx);vm.runInContext(strip(read('apps/autoSign.js'))+';globalThis.app=new autoSign();',ctx)
 ctx.app.buildReport=async agg=>{reports.push({agg});return 'image'}
 const e={user_id:'master',self_id:'bot',group_id:'group',isMaster:true,isGroup:true,reply:async m=>replies.push(m)}
 return {ctx,app:ctx.app,dir,e,replies,calls,reports,privateMessages,settings,stop:()=>{current=false},file:path.join(dir,'data/auto_sign.json')}
}
function helper(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'all-accounts-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const calls=[],ctx={signCookieFor:(u,id)=>{const a=u?.mysUsers?.[id];return a&&a.type!=='hoyolab'&&a.ck&&new RegExp('(?:account_id|ltuid)(?:_v2)?='+id+'(?:;|$)').test(a.ck)&&/cookie_token(?:_v2)?=/.test(a.ck)?a.ck:''},fs,path,process:{cwd:()=>dir},AbortSignal,getStokenDirs:()=>[],queryAll:async()=>[],findStokenEntry:()=>null,stokenToCookie:async()=>'',retrySignCookie:async r=>r,fetch:async(url,init)=>{calls.push({url,init});return {ok:true,json:async()=>({retcode:0,data:{list:[role]}})}},...extra}
 vm.createContext(ctx);vm.runInContext(strip(read('utils/allSignAccounts.js'))+';globalThis.api={getAllSignOwners,discoverSignAccounts};',ctx);return {...ctx.api,calls,dir,ctx}
}
test('非主人不能修改自动开关，私聊不能签到',async t=>{const h=harness(t);for(const fn of ['onAll','offAll'])await h.app[fn]({...h.e,isMaster:false});await h.app.signAll({...h.e,isGroup:false});assert.equal(fs.existsSync(h.file),false);assert.equal(h.calls.length,0)})
test('不同机器人分别保存目的地与关闭范围',async t=>{const h=harness(t);await h.app.onAll(h.e);await h.app.onAll({...h.e,self_id:'other',group_id:'other-group'});await h.app.offAll(h.e);assert.equal(JSON.parse(fs.readFileSync(h.file)).all.other.group,'other-group')})
test('重复手动请求明确忙碌，定时排队而不丢失',async t=>{const h=harness(t);let release;const first=h.app._withLock(()=>new Promise(r=>{release=r}),h.e);assert.equal(await h.app._withLock(()=>assert.fail(),h.e),false);let done=false;const queued=h.app._withLock(async()=>{done=true});assert.equal(done,false);release();await first;await queued;assert.equal(done,true);assert.match(h.replies.at(-1),/正在执行/)})
test('中途关闭阻止后续账号签到和汇总',async t=>{const h=harness(t);await h.app.onAll(h.e);h.ctx.discoverSignAccounts=async()=>{await h.app.offAll(h.e);return {games:{gs:[{uid:'1001',region:'cn_gf01',ltuid:'11',ck}],sr:[],zzz:[],hyg:[]},errors:[]}};await h.app.runAll('global');assert.equal(h.calls.filter(x=>x.sign).length,0);assert.equal(h.reports.length,0)})
test('全量读取失败不能静默冒充全部成功',async t=>{const h=harness(t,{discoverSignAccounts:async()=>({games:{gs:[],sr:[],zzz:[],hyg:[]},errors:['failed']})});await h.app.signAll(h.e);assert.match(h.replies.at(-1),/读取失败/)})
test('模块停用或旧任务失效不执行',async t=>{const h=harness(t);h.stop();await h.app.runAll();assert.equal(h.calls.length,0)})
test('从全部官方角色发现未登记游戏并去重',async t=>{const roles=[role,role,{game_biz:'nap_cn',game_uid:'2002',region:'prod_gf_cn'},{game_biz:'hyg_cn',game_uid:'3003',region:'prod_gf_cn'},{game_biz:'hkrpg_cn',game_uid:'4004',region:'prod_gf_cn'}];const h=helper(t,{fetch:async()=>({ok:true,json:async()=>({retcode:0,data:{list:roles}})})});const out=await h.discoverSignAccounts({mysUsers:{11:{ck,uids:{gs:['1001']}}}});for(const g of ['gs','sr','zzz','hyg'])assert.equal(out.games[g].length,1)})
test('同一CK跨用户只查询一次',async t=>{const h=helper(t),seen=new Set(),u={mysUsers:{11:{ck}}};await h.discoverSignAccounts(u,{seen});await h.discoverSignAccounts(u,{seen});assert.equal(h.calls.length,1)})
test('空存活账号不会从旧记录或他人CK补签到',async t=>{const h=helper(t);const out=await h.discoverSignAccounts({mysUsers:{}});assert.equal(h.calls.length,0);assert.equal(out.games.gs.length,0)})
test('凭据属主冲突拒绝请求、国际服不混入',async t=>{const h=helper(t);const out=await h.discoverSignAccounts({mysUsers:{22:{ck},33:{ck,type:'hoyolab'}}});assert.equal(h.calls.length,0);assert.equal(out.errors.length,1)})
test('接口错误与非法角色信息保留失败且不产生部分签到',async t=>{for(const list of [null,[role,{...role,game_uid:'bad'}]]){const h=helper(t,{fetch:async()=>({ok:true,json:async()=>({retcode:0,data:{list}})})});const out=await h.discoverSignAccounts({mysUsers:{11:{ck}}});assert.equal(out.errors.length,1);assert.equal(out.games.gs.length,0)}})
test('数据库与stoken目录合并属主，忽略目录及其他文件',async t=>{const h=helper(t,{queryAll:async()=>[{id:'u1'},{id:'u2'}]});fs.mkdirSync(path.join(h.dir,'data/db'),{recursive:true});fs.writeFileSync(path.join(h.dir,'data/db/data.db'),'');const d=path.join(h.dir,'tokens');fs.mkdirSync(d);fs.writeFileSync(path.join(d,'u2.yaml'),'');fs.writeFileSync(path.join(d,'u3.yaml'),'');fs.mkdirSync(path.join(d,'ignored.yaml'));h.ctx.getStokenDirs=()=>[d];assert.equal(JSON.stringify(await h.getAllSignOwners()),JSON.stringify(['u1','u2','u3']))})
test('发现接口确认 CK 已失效时标记对应属主 QQ',async t=>{
 const h=helper(t,{fetch:async()=>({ok:true,json:async()=>({retcode:-100,message:'login expired'})}),retrySignCookie:async r=>({...r,_xhhCkDeleted:true})})
 const result=await h.discoverSignAccounts({mysUsers:{11:{ck,uids:{gs:['1001']}}}},{qq:'123456789'})
 assert.equal(JSON.stringify(result.expiredQqs),JSON.stringify(['123456789']))
 assert.equal(result.errors.length,1)
})

test('数据库不可读明确失败，不把旧yaml当完整账号列表',async t=>{const h=helper(t,{queryAll:async()=>null});fs.mkdirSync(path.join(h.dir,'data/db'),{recursive:true});fs.writeFileSync(path.join(h.dir,'data/db/data.db'),'');await assert.rejects(h.getAllSignOwners,/无法读取/)})
test('旧个人订阅加载时清空且不自动开启全量',async t=>{const h=harness(t);fs.mkdirSync(path.dirname(h.file));fs.writeFileSync(h.file,JSON.stringify({gs:{q:{group:'old'}},sr:{s:{group:'old'}},zzz:{z:{group:'old'}},hyg:{h:{group:'old'}}}));await h.app.runAll();assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),{all:{}});assert.equal(h.calls.length,0)})
test('清理旧记录不删除新全量开关，重建仍可执行',async t=>{const h=harness(t);await h.app.onAll(h.e);const data=JSON.parse(fs.readFileSync(h.file));data.gs={q:{group:'old'}};fs.writeFileSync(h.file,JSON.stringify(data));vm.runInContext('globalThis.app=new autoSign();',h.ctx);await h.ctx.app.listSubs(h.e);assert.match(h.replies.at(-1),/已开启/);assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(h.file))),['all']);await h.ctx.app.offAll(h.e);await h.ctx.app.runAll();assert.equal(h.calls.length,0)})
test('只创建全量两点任务，并尊重自定义时间',t=>{const h=harness(t);assert.equal(h.app.task.cron,'0 2 * * *');assert.equal(Array.isArray(h.app.task),false);const custom=harness(t,{config:()=>({auto_sign_cron:'30 3 * * *'})});assert.equal(custom.app.task.cron,'30 3 * * *')})
test('全量跨用户重复CK及角色只签到一次，属主不会替换成主人',async t=>{const h=harness(t);await h.app.onAll(h.e);await h.app.runAll();assert.equal(h.calls.filter(x=>x.sign).length,1);assert.equal(h.reports.length,1);assert.ok(h.calls.filter(x=>x.q).every(x=>x.e.user_id!=='master'))})
test('移除旧个人自动订阅指令，保留所有个人手动别名',t=>{const h=harness(t);for(const game of ['原神','yuanshen','ys','星铁','崩铁','星穹铁道','xt','绝区零','zzz','星布谷地','星布','谷地','hyg','planet','崩坏3','崩坏三','崩三','bh3']){assert.ok(h.app.rule.some(r=>new RegExp(r.reg).test('#'+game+'签到')));assert.equal(h.app.rule.some(r=>new RegExp(r.reg).test('#'+game+'自动签到')),false)}for(const cmd of ['全部游戏签到','开启全部游戏签到','关闭全部游戏签到'])assert.ok(h.app.rule.some(r=>new RegExp(r.reg).test('#'+cmd)));for(const cmd of ['全部签到','开启自动签到','关闭自动签到','全部游戏签到额外','开启全部游戏签到额外'])assert.equal(h.app.rule.some(r=>new RegExp(r.reg).test('#'+cmd)),false)})

test('群友全部游戏签到仅读取自己，不能枚举bot或借用被@者',async t=>{const h=harness(t,{getAllSignOwners:()=>{throw new Error('禁止枚举全bot')}});const e={...h.e,isMaster:false,user_id:'member',at:'other',target_id:'other'};await h.app.signAll(e);assert.equal(new Set(h.calls.filter(x=>x.q).map(x=>x.q)).size,1);assert.equal(h.calls.find(x=>x.q).q,'member');assert.equal(h.calls.filter(x=>x.sign).length,1);assert.equal(fs.existsSync(h.file),false);assert.equal(h.app.rule.find(r=>r.fnc==='signAll').permission,undefined)})
test('主人手动全部游戏签到继续遍历bot全部属主',async t=>{const h=harness(t);await h.app.signAll(h.e);assert.equal([...new Set(h.calls.filter(x=>x.q).map(x=>x.q))].join(','),'owner,duplicate');assert.equal(h.calls.filter(x=>x.sign).length,1)})

test('没有完整CK的角色不发签到请求也不计失败',async t=>{const h=harness(t,{createUser:async()=>({mysUsers:{11:{ck:'',uids:{gs:['1001']}}}})});const result=await h.app.signUserGame(h.e,'owner','gs');assert.equal(result.length,0);assert.equal(h.calls.filter(x=>x.sign).length,0)})
test('全量角色发现不把无CK和stoken账号记作失败',async t=>{const h=helper(t,{stokenToCookie:async()=>assert.fail()});const r=await h.discoverSignAccounts({mysUsers:{11:{ck:'',uids:{gs:['1001']}},22:{ck:'account_id=22;stoken=root;',uids:{gs:['1002']}}}});assert.equal(h.calls.length,0);assert.equal(r.errors.length,0);assert.equal(r.games.gs.length,0)})


test('崩坏3个人入口按全部区服角色逐个签，回复区分同UID不同区服',async t=>{
 const accounts=[{uid:'610216408',ltuid:'11',ck,region:'android01',regionName:'安卓国服'},{uid:'610216408',ltuid:'11',ck,region:'pc01',regionName:'全平台（桌面）服'}]
 const h=harness(t,{getBh3SignAccounts:async()=>({accounts,errors:[]}),GAME_LABEL:{bh3:'崩坏3'}})
 const calls=[];h.ctx.signOne=async(uid,c,g,opts)=>{calls.push({uid,c,g,opts});return {uid,game:g,code:'already',msg:'今日已签到'}}
 await h.app.signBh3({...h.e,isMaster:false,user_id:'owner'})
 assert.equal(calls.length,2);assert.equal(calls[0].opts.region,'android01');assert.equal(calls[1].opts.region,'pc01');assert.equal(calls[0].c,ck)
 assert.match(h.replies.at(-1),/安卓国服/);assert.match(h.replies.at(-1),/全平台（桌面）服/)
})
test('崩坏3加入主人全量计划，重复角色不重签且不同区服不漏',async t=>{
 const h=harness(t,{discoverSignAccounts:async()=>({games:{bh3:[{uid:'1001',ltuid:'11',ck,region:'android01'},{uid:'1001',ltuid:'11',ck,region:'pc01'}]},errors:[]})})
 await h.app.onAll(h.e);await h.app.runAll()
 assert.equal(h.calls.filter(x=>x.sign&&x.g==='bh3').length,2);assert.equal(h.reports[0].agg.games.bh3.ok,2)
})
test('崩坏3入口仍拒绝私聊，没角色给创建角色提示而非误导重新绑UID',async t=>{
 const h=harness(t,{getBh3SignAccounts:async()=>({accounts:[],errors:[]}),GAME_LABEL:{bh3:'崩坏3'}})
 await h.app.signBh3({...h.e,isGroup:false});assert.equal(h.calls.length,0)
 await h.app.signBh3(h.e);assert.match(h.replies.at(-1),/创建角色/);assert.equal(h.calls.filter(x=>x.sign).length,0)
})


test('手动全部游戏签到仅回复发起会话，名单不触发主动推送',async t=>{
 const h=harness(t,{pushSignSummary:async()=>assert.fail('手动签到不能触发主动推送')})
 h.settings.auto_sign_push_targets=[{bot:'bot',groups:['elsewhere'],friends:['admin']}]
 await h.app.signAll({...h.e,isMaster:false,user_id:'member'})
 assert.equal(h.reports.length,1);assert.ok(h.replies.includes('image'))
})
test('全部游戏失效 QQ 只私发给计划发起人，不泄露到群汇总',async t=>{
 const pushes=[]
 const h=harness(t,{
  getAllSignOwners:async()=>['123456789'],
  discoverSignAccounts:async()=>({games:{gs:[{uid:'1001',region:'cn_gf01',ltuid:'11',ck}],sr:[],zzz:[],hyg:[],bh3:[]},errors:[],expiredQqs:['123456789']}),
  signOne:async(uid,c,g)=>({uid,code:'expired',game:g,msg:'已失效'}),
  pushSignSummary:async info=>pushes.push(info),
 })
 h.e.user_id='openid.owner.fixture'
 await h.app.onAll(h.e);await h.app.runAll()
 assert.equal(h.privateMessages.length,1)
 assert.equal(h.privateMessages[0].id,'openid.owner.fixture')
 assert.match(h.privateMessages[0].text,/QQ：123456789/)
 assert.doesNotMatch(pushes[0].text,/123456789/)
 assert.equal(pushes[0].image,'image')
})

test('主人私聊投递失败时也不把失效 QQ 回退发到群里',async t=>{
 const pushes=[]
 const h=harness(t,{
  getAllSignOwners:async()=>['123456789'],
  discoverSignAccounts:async()=>({games:{gs:[{uid:'1001',region:'cn_gf01',ltuid:'11',ck}],sr:[],zzz:[],hyg:[],bh3:[]},errors:[],expiredQqs:[]}),
  signOne:async(uid,c,g)=>({uid,code:'expired',game:g}),
  resolveDeliveryBot:()=>{throw new Error('private unavailable')},
  pushSignSummary:async info=>pushes.push(info),
 })
 await h.app.onAll(h.e);await h.app.runAll()
 assert.equal(h.privateMessages.length,0)
 assert.doesNotMatch(pushes[0].text,/123456789/)
 assert.match(pushes[0].text,/私聊发送未成功/)
})

test('定时签到每轮仅渲染一次，传递游戏独立名单键和原计划',async t=>{
 const pushes=[],h=harness(t,{pushSignSummary:async info=>pushes.push(info)})
 await h.app.onAll(h.e);await h.app.runAll()
 assert.equal(h.reports.length,1);assert.equal(pushes.length,1)
 assert.equal(pushes[0].key,'auto_sign_push_targets');assert.equal(pushes[0].route.bot,'bot');assert.equal(pushes[0].image,'image')
 await h.app.listSubs(h.e);assert.doesNotMatch(h.replies.at(-1),/undefined/)
})
