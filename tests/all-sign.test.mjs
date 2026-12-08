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
 const replies=[],calls=[],reports=[],settings={};let current=true
 const user={qq:'owner',mysUsers:{11:{ck,uids:{gs:['1001']}}}}
 const ctx={console,fs,path,process,AbortSignal,pluginDir:dir,config:()=>settings,logger:{error(){},warn(){},debug(){},mark(){}},setTimeout:fn=>{fn();return 0},plugin:class{constructor(o){Object.assign(this,o)}},Runtime:class{},guardModule(){},quoteEnabled:()=>false,moment:()=>({format:()=>''}),taskIsCurrent:()=>current,
 subscriptionRoute:e=>({bot:e.self_id,group:e.group_id,user:e.user_id,account:e.user_id,revision:'r'}),subscriptionMatches:(a,b)=>JSON.stringify(a)===JSON.stringify(b),canChangeSubscription:()=>true,ownsSubscription:()=>true,
 scheduledEvent:(qq,g,r)=>({user_id:r.user||qq,originalUserId:r.account||qq,group_id:g,self_id:r.bot}),deliveryGroup:()=>({group:{sendMsg:async m=>replies.push(m)}}),
 createUser:async(q,e)=>{calls.push({q,e});return user},hasRuntimeBinding:()=>true,getServer:()=> 'cn_gf01',getSignAccounts:()=>[{uid:'1001',ltuid:'11',ck}],getHygSignAccounts:async()=>({accounts:[],errors:[]}),getAllSignOwners:async()=>['owner','duplicate'],discoverSignAccounts:async(u,{seen})=>{const games={gs:[],sr:[],zzz:[],hyg:[]};if(!seen.has('11'))games.gs.push({uid:'1001',region:'cn_gf01',ltuid:'11',ck});seen.add('11');return {games,errors:[]}},signOne:async(uid,c,g)=>{calls.push({sign:uid,g});return {uid,code:'ok',game:g}},GAME_LABEL:{gs:'原神',sr:'星铁',zzz:'绝区零',hyg:'星布谷地'},...extra}
 vm.createContext(ctx);vm.runInContext(strip(read('apps/autoSign.js'))+';globalThis.app=new autoSign();',ctx)
 ctx.app.reportGroup=async(g,agg)=>{reports.push({g,agg});return true}
 const e={user_id:'master',self_id:'bot',group_id:'group',isMaster:true,isGroup:true,reply:async m=>replies.push(m)}
 return {ctx,app:ctx.app,dir,e,replies,calls,reports,settings,stop:()=>{current=false},file:path.join(dir,'data/auto_sign.json')}
}
function helper(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'all-accounts-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const calls=[],ctx={fs,path,process:{cwd:()=>dir},AbortSignal,getStokenDirs:()=>[],queryAll:async()=>[],findStokenEntry:()=>null,stokenToCookie:async()=>'',retryBoundCookie:async r=>r,fetch:async(url,init)=>{calls.push({url,init});return {ok:true,json:async()=>({retcode:0,data:{list:[role]}})}},...extra}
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
test('数据库不可读明确失败，不把旧yaml当完整账号列表',async t=>{const h=helper(t,{queryAll:async()=>null});fs.mkdirSync(path.join(h.dir,'data/db'),{recursive:true});fs.writeFileSync(path.join(h.dir,'data/db/data.db'),'');await assert.rejects(h.getAllSignOwners,/无法读取/)})
test('旧个人订阅加载时清空且不自动开启全量',async t=>{const h=harness(t);fs.mkdirSync(path.dirname(h.file));fs.writeFileSync(h.file,JSON.stringify({gs:{q:{group:'old'}},sr:{s:{group:'old'}},zzz:{z:{group:'old'}},hyg:{h:{group:'old'}}}));await h.app.runAll();assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),{all:{}});assert.equal(h.calls.length,0)})
test('清理旧记录不删除新全量开关，重建仍可执行',async t=>{const h=harness(t);await h.app.onAll(h.e);const data=JSON.parse(fs.readFileSync(h.file));data.gs={q:{group:'old'}};fs.writeFileSync(h.file,JSON.stringify(data));vm.runInContext('globalThis.app=new autoSign();',h.ctx);await h.ctx.app.listSubs(h.e);assert.match(h.replies.at(-1),/已开启/);assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(h.file))),['all']);await h.ctx.app.offAll(h.e);await h.ctx.app.runAll();assert.equal(h.calls.length,0)})
test('只创建全量两点任务，并尊重自定义时间',t=>{const h=harness(t);assert.equal(h.app.task.cron,'0 2 * * *');assert.equal(Array.isArray(h.app.task),false);const custom=harness(t,{config:()=>({auto_sign_cron:'30 3 * * *'})});assert.equal(custom.app.task.cron,'30 3 * * *')})
test('全量跨用户重复CK及角色只签到一次，属主不会替换成主人',async t=>{const h=harness(t);await h.app.onAll(h.e);await h.app.runAll();assert.equal(h.calls.filter(x=>x.sign).length,1);assert.equal(h.reports.length,1);assert.ok(h.calls.filter(x=>x.q).every(x=>x.e.user_id!=='master'))})
test('移除旧个人自动订阅指令，保留所有个人手动别名',t=>{const h=harness(t);for(const game of ['原神','yuanshen','ys','星铁','崩铁','星穹铁道','xt','绝区零','zzz','星布谷地','星布','谷地','hyg','planet']){assert.ok(h.app.rule.some(r=>new RegExp(r.reg).test('#'+game+'签到')));assert.equal(h.app.rule.some(r=>new RegExp(r.reg).test('#'+game+'自动签到')),false)}for(const cmd of ['全部签到','开启自动签到','关闭自动签到'])assert.ok(h.app.rule.some(r=>new RegExp(r.reg).test('#'+cmd)))})

test('群友全部签到仅读取自己，不能枚举bot或借用被@者',async t=>{const h=harness(t,{getAllSignOwners:()=>{throw new Error('禁止枚举全bot')}});const e={...h.e,isMaster:false,user_id:'member',at:'other',target_id:'other'};await h.app.signAll(e);assert.equal(h.calls.filter(x=>x.q).length,1);assert.equal(h.calls.find(x=>x.q).q,'member');assert.equal(h.calls.filter(x=>x.sign).length,1);assert.equal(fs.existsSync(h.file),false);assert.equal(h.app.rule.find(r=>r.fnc==='signAll').permission,undefined)})
test('主人手动全部签到继续遍历bot全部属主',async t=>{const h=harness(t);await h.app.signAll(h.e);assert.equal(h.calls.filter(x=>x.q).map(x=>x.q).join(','),'owner,duplicate');assert.equal(h.calls.filter(x=>x.sign).length,1)})
