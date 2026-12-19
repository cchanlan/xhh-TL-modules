import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const read=file=>fs.readFileSync(path.join(root,'modules/bbs_coin/files',file),'utf8')
const strip=s=>s.replace(/^import[\s\S]*?from [^\n]+\n/gm,'').replace(/^export default .*$/gm,'').replace(/^export \{.*$/gm,'').replace(/export (async )?function/g,'$1function').replace('export class','class')
function harness(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'all-coin-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const replies=[],calls=[],reports=[],privateMessages=[],settings={},user={mysUsers:{11:{ck:'account_id=11;cookie_token=test-only'}}};let current=true
 const ctx={signTargetLabel:()=> '开启计划的群',replyImage:async(e,image)=>e.reply(image),pushSignSummary:async info=>{if(info.current()&&(!info.image||info.supplement))replies.push(info.text)},signCookieFor:(u,id)=>{const a=u?.mysUsers?.[id];return a&&a.type!=='hoyolab'&&a.ck&&new RegExp('(?:account_id|ltuid)(?:_v2)?='+id+'(?:;|$)').test(a.ck)&&/cookie_token(?:_v2)?=/.test(a.ck)?a.ck:''},checkSignCookie:async(u,id)=>({ok:true,cookie:u.mysUsers[id].ck}),retrySignCookie:async r=>r,fs,path,process,console,setTimeout:fn=>{fn();return 0},pluginDir:dir,plugin:class{constructor(o){Object.assign(this,o)}},Runtime:class{},guardModule(){},moment:()=>({format:()=>''}),config:()=>settings,quoteEnabled:()=>false,logger:{error(){},warn(){},debug(){},mark(){}},taskIsCurrent:()=>current,
 subscriptionRoute:e=>({bot:e.self_id,group:e.group_id,user:e.user_id,account:e.user_id,revision:'r'}),subscriptionMatches:(a,b)=>JSON.stringify(a)===JSON.stringify(b),protocolId:id=>/^\d+$/.test(String(id))?Number(id):String(id),resolveDeliveryBot:()=>({pickFriend:id=>({sendMsg:async text=>{privateMessages.push({id,text});return {message_id:'private-test'}}})}),deliveryRejected:()=>false,scheduledEvent:(qq,g,r)=>({user_id:r.user||qq,originalUserId:r.account||qq,group_id:g,self_id:r.bot}),deliveryGroup:()=>({group:{sendMsg:async s=>replies.push(s)}}),
 FORUMS:{gs:{name:'原神'},sr:{name:'星铁'},zzz:{name:'绝区零'}},listBbsOwners:async()=>['owner','duplicate'],createUser:async()=>user,getAliveMysIds:async()=>({hasRow:false,ids:new Set()}),listBbsAccounts:async(q,e)=>[{stuid:'11',cookie:'stoken='+q,alts:[]}],runCoinTask:async(a,{e})=>{calls.push({a,e});return {code:'done',stuid:a.stuid,gained:50,after:100,rows:[],pending:false}},queryCoin:async()=>({ok:true,total:100,todayTotal:50,canGet:0}),...extra}
 vm.createContext(ctx);vm.runInContext(strip(read('apps/autoBbsCoin.js'))+';globalThis.app=new autoBbsCoin();',ctx)
 ctx.app.buildReport=async agg=>{reports.push({agg});return 'image'}
 const e={user_id:'master',group_id:'group',self_id:'bot',isGroup:true,isMaster:true,reply:async s=>replies.push(s)}
 return {ctx,app:ctx.app,dir,e,replies,calls,reports,privateMessages,settings,file:path.join(dir,'data/bbs_coin.json'),stop:()=>{current=false}}
}
test('米游币只有准确新开关指令、旧个人开关全部移除',t=>{const h=harness(t);for(const [cmd,fn] of [['开启全部米游币签到','on'],['关闭全部米游币签到','off']]){const rule=h.app.rule.find(r=>new RegExp(r.reg).test('#'+cmd));assert.equal(rule.fnc,fn);assert.equal(rule.permission,'master')}for(const cmd of ['开启自动米游币','关闭自动米游币','自动米游币','自动米游币开启','自动米游币关闭'])assert.equal(h.app.rule.some(r=>new RegExp(r.reg).test('#'+cmd)),false)})
test('仅群内主人可修改全量计划，普通用户无需订阅',async t=>{const h=harness(t);for(const e of [{...h.e,isMaster:false},{...h.e,isGroup:false}]){await h.app.on(e);await h.app.off(e)}assert.equal(fs.existsSync(h.file),false);await h.app.on(h.e);assert.equal(JSON.parse(fs.readFileSync(h.file)).all.bot.group,'group');assert.equal(h.calls.length,0)})
test('清理旧个人订阅，不自动开启全量；全量开关重载保留',async t=>{const h=harness(t);fs.mkdirSync(path.dirname(h.file));fs.writeFileSync(h.file,JSON.stringify({old:{group:'old'}}));await h.app.runAll();assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),{all:{}});assert.equal(h.calls.length,0);await h.app.on(h.e);vm.runInContext('globalThis.app=new autoBbsCoin();',h.ctx);await h.ctx.app.listSubs(h.e);assert.match(h.replies.at(-1),/已开启/);await h.ctx.app.off(h.e);assert.deepEqual(JSON.parse(fs.readFileSync(h.file)),{all:{}})})
test('默认两点，已有自定义时间可用；多机器人单独关闭',async t=>{const h=harness(t);assert.equal(h.app.task.cron,'0 2 * * *');const c=harness(t,{config:()=>({bbs_coin_cron:'30 3 * * *'})});assert.equal(c.app.task.cron,'30 3 * * *');await h.app.on(h.e);await h.app.on({...h.e,self_id:'other'});await h.app.off(h.e);assert.equal(Object.keys(JSON.parse(fs.readFileSync(h.file)).all).join(), 'other')})
test('全量遍历未订阅用户，重复米游社账号合并候选仅执行一次',async t=>{const h=harness(t);await h.app.on(h.e);await h.app.runAll();assert.equal(h.calls.length,1);assert.equal(h.calls[0].a.alts.length,1);assert.equal(h.calls[0].e.user_id,'owner');assert.equal(h.reports[0].agg.alreadyAcc,1);assert.equal(h.reports[0].agg.gained,50)})
test('已无存活绑定的属主不再读取旧 stoken YAML',async t=>{
 const read=[]
 const h=harness(t,{
  listBbsOwners:async()=>['unbound','live'],
  getAliveMysIds:async qq=>qq==='unbound'?{hasRow:true,ids:new Set()}:{hasRow:true,ids:new Set(['11'])},
  createUser:async qq=>{read.push(qq);return {mysUsers:qq==='live'?{11:{ck:'account_id=11;cookie_token=test-only'}}:{}}},
  listBbsAccounts:async()=>[{stuid:'11',cookie:'stoken=live',alts:[]}],
 })
 await h.app.on(h.e);await h.app.runAll()
 assert.equal(read.includes('unbound'),false)
 assert.ok(read.length>=1)
 assert.equal(h.calls.length,1)
})

test('普通CK缺社区凭据按账号去重计失败，不能当作成功',async t=>{const h=harness(t,{listBbsAccounts:async()=>[]});await h.app.on(h.e);await h.app.runAll();assert.equal(h.calls.length,0);assert.equal(h.reports[0].agg.missing,1);assert.equal(h.reports[0].agg.failed,1);assert.equal(h.reports[0].agg.alreadyAcc,0)})
test('其他属主提供同账号有效凭据时不重复算缺失',async t=>{const h=harness(t,{listBbsAccounts:async q=>q==='owner'?[]:[{stuid:'11',cookie:'stoken=live',alts:[]}]});await h.app.on(h.e);await h.app.runAll();assert.equal(h.calls.length,1);assert.equal(h.reports[0].agg.missing,0)})
test('已解绑空账号不能复活旧记录，读取异常单独计数',async t=>{const h=harness(t,{createUser:async q=>{if(q==='duplicate')throw new Error('read');return {mysUsers:{}}},listBbsAccounts:async()=>[]});await h.app.on(h.e);await h.app.runAll();assert.equal(h.calls.length,0);assert.equal(h.reports[0].agg.readErrors,1);assert.equal(h.reports[0].agg.missing,0)})
test('中途关闭或模块失效停止后续请求及群回报',async t=>{const h=harness(t);await h.app.on(h.e);h.ctx.listBbsAccounts=async()=>{await h.app.off(h.e);return [{stuid:'11',cookie:'fixture',alts:[]}]};await h.app.runAll();assert.equal(h.calls.length,0);assert.equal(h.reports.length,0)})
test('与游戏共用互斥队列：定时等待、手动拒绝重入、完成释放',async t=>{const h=harness(t);let release;const gameSource=fs.readFileSync(path.join(root,'modules/auto_sign/files/apps/autoSign.js'),'utf8');vm.runInContext('(function(){'+strip(gameSource)+';globalThis.gameApp=new autoSign();})()',h.ctx);const first=h.ctx.gameApp._withLock(()=>new Promise(r=>{release=r}),h.e);assert.equal(vm.runInContext('running.has(pluginDir)',h.ctx),true);await h.app.runNow(h.e);assert.match(h.replies.at(-1),/正在执行/);let ran=false;const next=h.app._withLock(async()=>{ran=true});assert.equal(ran,false);release();await first;await next;assert.equal(ran,true)})
test('群友手动签到只处理本人且不创建自动计划，余额仍查本人',async t=>{
 const h=harness(t),friend={...h.e,user_id:'friend',isMaster:false}
 const seen=[];h.ctx.createUser=async qq=>{seen.push(qq);return {mysUsers:{11:{ck:'account_id=11;cookie_token=test-only'}}}}
 await h.app.runNow(friend);await h.app.balance(friend)
 assert.deepEqual(seen,['friend','friend']);assert.equal(h.calls.length,1);assert.equal(h.calls[0].a.ownerQq,undefined)
 assert.equal(fs.existsSync(h.file),false);assert.match(h.replies.at(-1),/米游币余额/)
})
test('机器人主人手动签到读取 bot 全部账号，只回发起人且不推送白名单',async t=>{
 const h=harness(t),pushes=[]
 h.ctx.pushSignSummary=async info=>pushes.push(info)
 h.ctx.listBbsAccounts=async(q,e)=>[{stuid:q==='owner'?'11':'22',cookie:'stoken='+q,alts:[]}]
 h.ctx.createUser=async qq=>({mysUsers:{[qq==='owner'?'11':'22']:{ck:'account_id='+(qq==='owner'?'11':'22')+';cookie_token=test-only'}}})
 await h.app.runNow(h.e)
 assert.equal(h.calls.length,2);assert.deepEqual(h.calls.map(x=>x.e.user_id),['owner','duplicate'])
 assert.equal(pushes.length,0);assert.equal(h.reports.length,1);assert.ok(h.replies.includes('image'))
 assert.equal(fs.existsSync(h.file),false)
})
test('汇总渲染失败发送文字，包含缺凭据和读取错误',async t=>{const h=harness(t,{listBbsAccounts:async()=>[]});h.app.buildReport=async()=>false;await h.app.on(h.e);await h.app.runAll();assert.match(h.replies.at(-1),/失败 1.*缺少登录凭据 1/)})
function ownerHarness(t,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coin-owners-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const ctx={fs,path,process:{cwd:()=>dir},console,pluginDir:dir,config:()=>({}),DEFAULT_GSUID_DB_CANDIDATES:[],resolveConfiguredPaths:()=>[],getStokenDirs:()=>[],withReadonlyDb:async()=>[],...extra};vm.createContext(ctx);vm.runInContext(strip(read('utils/bbsCoinClient.js'))+';globalThis.list=listBbsOwners;',ctx);return {dir,ctx}
}
test('属主遍历覆盖绑定库、stoken目录和GsData并去重',async t=>{const h=ownerHarness(t);const db=path.join(h.dir,'data/db/data.db'),tokens=path.join(h.dir,'tokens'),gs=path.join(h.dir,'GsData.db');fs.mkdirSync(path.dirname(db),{recursive:true});fs.writeFileSync(db,'');fs.writeFileSync(gs,'');fs.mkdirSync(tokens);fs.writeFileSync(path.join(tokens,'u2.yaml'),'');fs.writeFileSync(path.join(tokens,'u3.yaml'),'');h.ctx.getStokenDirs=()=>[tokens];h.ctx.resolveConfiguredPaths=()=>[gs];h.ctx.withReadonlyDb=async f=>f===db?[{id:'u1'},{id:'u2'}]:[{user_id:'u4'}];assert.equal(JSON.stringify(await h.ctx.list()),JSON.stringify(['u1','u2','u3','u4']))})
test('属主库不可读必须报错，不能当成全部成功',async t=>{const h=ownerHarness(t,{withReadonlyDb:async()=>null});const db=path.join(h.dir,'data/db/data.db');fs.mkdirSync(path.dirname(db),{recursive:true});fs.writeFileSync(db,'');await assert.rejects(h.ctx.list,/无法读取/)})

test('只有stoken没有CK的账号不参与米游币任务且不计失败',async t=>{const h=harness(t,{createUser:async()=>({mysUsers:{11:{ck:'',stoken:'root'}}})});await h.app.on(h.e);await h.app.runAll();assert.equal(h.calls.length,0);assert.equal(h.reports[0].agg.failed,0);assert.equal(h.reports[0].agg.missing,0);assert.equal(h.reports[0].agg.participants.size,0)})
test('个人米游币签到同样跳过没有CK的账号',async t=>{const h=harness(t,{createUser:async()=>({mysUsers:{11:{ck:''}}})});await h.app.runNow({...h.e,isMaster:false});assert.equal(h.calls.length,0);assert.match(h.replies.at(-1),/没有可用/)})
test('米游币CK校验确认已清理后不发社区签到',async t=>{const h=harness(t,{checkSignCookie:async()=>({ok:false,res:{_xhhCkDeleted:true}})});await h.app.runNow({...h.e,isMaster:false});assert.equal(h.calls.length,0);assert.match(h.replies.at(-1),/已移除 CK/)})
test('社区权限不足不进入失效CK清理',async t=>{const h=harness(t,{runCoinTask:async()=>({code:'expired',authState:'scope',msg:'当前 stoken 不支持米游币',stuid:'11',rows:[]}),retrySignCookie:async()=>assert.fail()});await h.app.runNow({...h.e,isMaster:false});assert.match(h.replies.at(-1),/不支持米游币/)})

test('轮到账号时CK已移除仅跳过该账号，继续处理后续账号',async t=>{const h=harness(t,{listBbsOwners:async()=>['owner'],createUser:async()=>({mysUsers:{11:{ck:'account_id=11;cookie_token=a;'},22:{ck:'account_id=22;cookie_token=b;'}}}),listBbsAccounts:async()=>[{stuid:'11',cookie:'stoken=a',alts:[]},{stuid:'22',cookie:'stoken=b',alts:[]}]});const done=[];h.app.runAccounts=async accounts=>{done.push(accounts[0].stuid);return accounts[0].stuid==='11'?[]:[{code:'done',stuid:'22',gained:50,after:100,rows:[]}]};await h.app.on(h.e);await h.app.runAll();assert.equal(done.join(','),'11,22');assert.equal(h.reports.length,1);assert.equal(h.reports[0].agg.alreadyAcc,1)})


test('定时清理失效 stoken 后私聊给主人，群摘要不含凭据信息',async t=>{
 const pushes=[]
 const h=harness(t,{runCoinTask:async a=>({code:'expired',stuid:a.stuid,cleanedStokens:2,msg:'已清理',rows:[]}),pushSignSummary:async info=>pushes.push(info)})
 h.e.user_id='openid.owner.test'
 await h.app.on(h.e);await h.app.runAll()
 assert.equal(h.privateMessages.length,1)
 assert.equal(h.privateMessages[0].id,'openid.owner.test')
 assert.match(h.privateMessages[0].text,/清理 2 份确认失效的 stoken/)
 assert.doesNotMatch(pushes[0].text,/stoken=v2_|cookie_token=/)
 assert.equal(pushes[0].image,'image')
})

test('失效 stoken 清理结果随签到汇总回给主人',async t=>{
 const h=harness(t,{runCoinTask:async a=>({code:'expired',stuid:a.stuid,cleanedStokens:2,msg:'已清理',rows:[]})})
 h.app.buildReport=async agg=>{h.reports.push({agg});return false}
 await h.app.on(h.e);await h.app.runAll()
 assert.equal(h.reports[0].agg.cleanedStokens,2)
 assert.match(h.replies.at(-1),/已清理失效 stoken 2 份/)
})

test('定时米游币每轮仅渲染一次，使用独立名单键',async t=>{
 const pushes=[],h=harness(t,{pushSignSummary:async info=>pushes.push(info)})
 await h.app.on(h.e);await h.app.runAll()
 assert.equal(h.reports.length,1);assert.equal(pushes.length,1)
 assert.equal(pushes[0].key,'bbs_coin_push_targets');assert.equal(pushes[0].route.bot,'bot');assert.equal(pushes[0].image,'image')
 await h.app.listSubs(h.e);assert.doesNotMatch(h.replies.at(-1),/undefined/)
})
