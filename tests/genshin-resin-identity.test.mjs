import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const read = name => fs.readFileSync(new URL('../'+name, import.meta.url), 'utf8')
const source = read('modules/shared_stamina/files/utils/staminaService.js')
const push = read('modules/resin_push/files/apps/resinPush.js')
const part = (s,k) => String(s||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(k+'='))?.slice(k.length+1)||''
function noteHarness({cached='',exchanged='cookie_token=web;account_id=own;',resultUid}={}) {
 const requests=[], cache=new Map(cached?[['xhh:transformer_ck:own',cached]]:[]),exchanges=[]
 class Api {
  constructor(uid,cookie) {this.uid=uid;this.cookie=cookie;this.device='device'}
  async getData(type,data){requests.push({uid:this.uid,cookie:this.cookie,type,data});return {retcode:0,data:{...(resultUid?{uid:resultUid}:{}),current_resin:this.uid.startsWith('1')?45:187,expeditions:[]}}}
 }
 const ctx={LiteMysApi:Api,cookiePart:part,redis:{get:async k=>cache.get(k)},redisSetEx:async(k,v)=>cache.set(k,v),stokenToCookie:async e=>{exchanges.push(e);return exchanged},NOTE_CAPTCHA_RC:[1034,10035,10041],config:()=>({}),logger:{debug(){}}}
 vm.createContext(ctx);vm.runInContext('class Service {'+source.slice(source.indexOf('  async noteViaCookie('))+';globalThis.Service=Service',ctx)
 return {service:new ctx.Service(),requests,cache,exchanges}
}
test('纯stoken先换同账号网页CK，响应按官服/B服UID独立，不共享体力缓存',async()=>{
 const h=noteHarness(),changed=[]
 for(const uid of ['100000001','500000001']){
  const res=await h.service.noteViaCookie({},'gs','stuid=own;stoken=v2_dummy;mid=m;',uid,'u',ck=>changed.push(ck))
  assert.equal(res.retcode,0);assert.equal(res.data.current_resin,uid.startsWith('1')?45:187)
 }
 assert.equal(h.exchanges.length,1);assert.deepEqual(h.requests.map(x=>x.uid),['100000001','500000001']);assert.ok(h.requests.every(x=>x.cookie.includes('cookie_token=web')));assert.equal(changed.length,2)
})
test('错属主或内部账号ID冲突的换票缓存必须丢弃，不能借用其它账号',async()=>{
 for(const cached of ['cookie_token=foreign;account_id=other;','cookie_token=foreign;account_id=own;ltuid=other;']){
  const h=noteHarness({cached});assert.equal((await h.service.noteViaCookie({},'gs','stuid=own;stoken=s;','100000001','u')).retcode,0);assert.equal(h.exchanges.length,1);assert.ok(!h.requests[0].cookie.includes('foreign'))
 }
})
test('换票失败、错属主或只返回stoken时停止，不拿widget伪造角色体力',async()=>{
 for(const exchanged of ['', 'cookie_token=foreign;account_id=other;', 'stuid=own;stoken=still;']){
  const h=noteHarness({exchanged});assert.equal(await h.service.noteViaCookie({},'gs','stuid=own;stoken=s;','500000001','u'),false);assert.equal(h.requests.length,0)
 }
})
test('完整网页CK不多换票；接口显式返回错误UID时拒绝',async()=>{
 const h=noteHarness();assert.equal((await h.service.noteViaCookie({},'gs','cookie_token=web;account_id=own;','100000001','u')).retcode,0);assert.equal(h.exchanges.length,0)
 const wrong=noteHarness({resultUid:'100000002'});assert.equal(await wrong.service.noteViaCookie({},'gs','cookie_token=web;account_id=own;','100000001','u'),false)
})
function pushHarness({game='gs',single=true,failUid='',values={}}={}) {
 const main='100000001',bili='500000001',sent=[],queries=[],errors=[]
 const route={group:'g',revision:'r',threshold:130,armed:true}
 let state={[game]:single?{u:{...route,uid:main}}:{},[game+'_all']:{u:{...route,uids:{[main]:{armed:true},[bili]:{armed:true}}}}}
 const ctx={config:()=>({}),isModuleEnabled:()=>true,taskIsCurrent:()=>true,loadSubs:()=>structuredClone(state),saveSubs:s=>{state=structuredClone(s)},getRenderScaleStyle:()=>1,TL:class{},GAMES:[game],GAME_META:{[game]:{label:game,getCur:i=>i.current_resin}},ALL_KEY:g=>g+'_all',isWavesTlEnabled:()=>true,subscriptionMatches:()=>true,scheduleTimers(){},logger:{error:e=>errors.push(e),debug(){}}}
 const a=push.indexOf('  async checkAll()'),b=push.indexOf('\n  async queryItem(',a)
 vm.createContext(ctx);vm.runInContext('class Push {'+push.slice(a,b)+'};globalThis.Push=Push',ctx)
 const app=new ctx.Push()
 app.queryItem=async(_tl,_game,{uid})=>{const selected=uid||main;queries.push(selected);return {uid:selected,_ownerSid:'one-mys-account',current_resin:values[selected]??180}}
 app.pushOne=async(_tl,_qq,_game,_sub,item)=>{sent.push(item.uid);return item.uid!==failUid}
 return {app,sent,queries,errors,state:()=>state}
}
test('同米游社账号官服+B服均达阈值各发一次；主号与全推送的同UID仍去重',async()=>{
 const h=pushHarness();await h.app.checkAll();assert.deepEqual(h.sent,['100000001','500000001']);assert.deepEqual(h.errors,[]);assert.equal(h.state().gs_all.u.uids['500000001'].armed,false)
})
test('没有主号订阅时，全推送中同米游社账号的两个UID也都提醒',async()=>{
 const h=pushHarness({single:false});await h.app.checkAll();assert.deepEqual(h.sent,['100000001','500000001']);assert.deepEqual(h.errors,[])
})
test('官服未达阈值不影响B服提醒；发送失败的B服保持武装',async()=>{
 const h=pushHarness({values:{'100000001':45},failUid:'500000001'});await h.app.checkAll();assert.deepEqual(h.sent,['500000001']);assert.equal(h.state().gs.u.armed,true);assert.equal(h.state().gs_all.u.uids['500000001'].armed,true);assert.deepEqual(h.errors,[])
})
test('非原神仍保留原来的账号级去重',async()=>{
 const h=pushHarness({game:'sr'});await h.app.checkAll();assert.deepEqual(h.sent,['100000001']);assert.deepEqual(h.errors,[])
})
test('推送补查明细始终携带已监控UID，主UID随后切换也不串号',()=>{
 assert.match(push,/tl\.note\(fakeE, game, true, null, forceUid \|\| item\?\.uid \|\| null\)/)
})