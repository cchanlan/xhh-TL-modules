import test from 'node:test'
import http from 'node:http'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {ShopStore,ShopError,csrfFor} from '../modules/coin_shop/files/utils/coinShopStore.js'
import {ShopService} from '../modules/coin_shop/files/utils/coinShopService.js'
import {ShopClient,shopGood,exchangeOutcome} from '../modules/coin_shop/files/utils/coinShopClient.js'
import {selectShopAccounts} from '../modules/coin_shop/files/utils/coinShopBinding.js'
import {deliverPrivate,privateSender} from '../modules/coin_shop/files/utils/coinShopDelivery.js'
import {shopHandler,eliaShopHandler} from '../modules/coin_shop/files/utils/coinShopWeb.js'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const identity={owner:'owner-a',user:'1001',bot:'2001'}
const account={id:'3001',ck:'secret-not-for-browser',fingerprint:'f-a',uids:[{game:'gs',uid:'4001'}],label:'米游社3001'}
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xhh-shop-test-'));t.after(()=>fs.rmSync(dir,{recursive:true}));let now=1800000000000
 const store=new ShopStore(path.join(dir,'state.json'),()=>now),goods={id:'12345',name:'测试商品',image:'',price:1800,type:2,gameBiz:'hk4e_cn',game:'hk4e',stock:10,unlimited:false,start:now-10000,end:now+86400000,nextTime:now+3600000,nextStock:10,limit:1,exchanged:0,status:'online',description:'规则'}
 let calls=0,live=structuredClone(account);const notify=[]
 const accounts={list:async()=>live?[live]:[],get:async(owner,id)=>{if(owner!==identity.owner||id!==account.id||!live)throw new ShopError('绑定失效','binding');return structuredClone(live)},device:async()=>({id:'device',fp:'fingerprint'})}
 const client={time:()=>now,points:async()=>10000,detail:async()=>structuredClone(goods),roles:async()=>[{uid:'4001',region:'cn_gf01',gameBiz:'hk4e_cn',nickname:'测试角色'}],addresses:async()=>[{id:'88',label:'陈** · 1234',fingerprint:'address-88'}],exchange:async()=>{calls++;return {retcode:0}},list:async()=>({goods:[goods]})}
 const service=new ShopService({store,accounts,client,enabled:()=>true,notify:async p=>notify.push(p.id),clock:()=>now});service.tick=async()=>{}
 return {store,goods,client,accounts,service,notify,calls:()=>calls,setLive:v=>{live=v},setNow:v=>{now=v},now:()=>now,input:{requestId:crypto.randomUUID(),accountId:account.id,goodsId:goods.id,price:1800,type:2,mode:'now',confirm:true,role:{uid:'4001',region:'cn_gf01'}}}
}
test('一次性链接只保存散列，登录后不可复用，会话跨实例恢复',t=>{const x=setup(t),ticket=x.store.issue(identity);assert.ok(!fs.readFileSync(x.store.file,'utf8').includes(ticket));const session=x.store.login(ticket);assert.throws(()=>x.store.login(ticket));assert.equal(new ShopStore(x.store.file,()=>x.now()).session(session.token).owner,identity.owner);x.store.logout(session.token);assert.throws(()=>x.store.session(session.token))})
test('过期链接与过期会话拒绝，新链接撤销旧链接',t=>{const x=setup(t),first=x.store.issue(identity);x.store.issue(identity);assert.throws(()=>x.store.login(first));const ticket=x.store.issue(identity);x.setNow(x.now()+600001);assert.throws(()=>x.store.login(ticket));const session=x.store.login(x.store.issue(identity));x.setNow(x.now()+8*3600000+1);assert.throws(()=>x.store.session(session.token))})
test('损坏记录失败关闭，不能静默重置并重复兑换',t=>{const x=setup(t);fs.writeFileSync(x.store.file,'{broken');assert.throws(()=>x.store.load(),/读取失败/)})
test('越权账号或角色不能创建兑换',async t=>{const x=setup(t);await assert.rejects(x.service.create(identity,{...x.input,accountId:'9999'}));await assert.rejects(x.service.create(identity,{...x.input,role:{uid:'9999',region:'cn_gf01'}}));assert.equal(x.calls(),0);assert.equal(x.store.plans(identity.owner).length,0)})
test('未确认扣币、前端伪造价格、余额不足均零提交',async t=>{const x=setup(t);await assert.rejects(x.service.create(identity,{...x.input,confirm:false}));await assert.rejects(x.service.create(identity,{...x.input,price:1}));x.client.points=async()=>1;await assert.rejects(x.service.create(identity,x.input));assert.equal(x.calls(),0)})
test('商品未开放不能立即兑，可按官方时间预约',async t=>{const x=setup(t);x.goods.stock=0;await assert.rejects(x.service.create(identity,x.input));const p=await x.service.create(identity,{...x.input,mode:'next'});assert.equal(p.at,x.goods.nextTime);assert.equal(p.status,'queued');assert.equal(x.calls(),0)})
test('商品限购、下架、结束均禁止立即兑换',async t=>{for(const [key,value]of[['exchanged',1],['status','offline'],['end',1]]){const x=setup(t);x.goods[key]=value;await assert.rejects(x.service.create(identity,x.input));assert.equal(x.calls(),0)}})
test('同账号同商品并发预约只有一条成功',async t=>{const x=setup(t);const r=await Promise.allSettled([x.service.create(identity,x.input),x.service.create(identity,{...x.input,requestId:crypto.randomUUID()})]);assert.equal(r.filter(i=>i.status==='fulfilled').length,1);assert.equal(x.store.plans(identity.owner).length,1)})
test('取消或其他用户操作不会触发兑换',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);assert.throws(()=>x.service.cancel({owner:'other'},p.id));x.service.cancel(identity,p.id);await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'cancelled')})
test('创建后解除绑定或角色变动，在执行前停止',async t=>{for(const replacement of[null,{...account,fingerprint:'changed'}]){const x=setup(t),p=await x.service.create(identity,x.input);x.setLive(replacement);await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')}})
test('执行前价格变动，停止且不按新价扣币',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.goods.price=1900;await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')})
test('成功只提交一次并持久记录结果与通知状态',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);await x.service.run(p.id);await x.service.run(p.id);assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.notify.length,1)})
test('提交超时进入待确认，禁止自动重试及重复预约',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let calls=0;x.client.exchange=async()=>{calls++;throw new ShopError('未知结果','unknown')};await x.service.run(p.id);assert.equal(calls,1);assert.equal(x.store.plan(p.id).status,'unknown');await assert.rejects(x.service.create(identity,{...x.input,requestId:crypto.randomUUID()}));assert.throws(()=>x.service.acknowledge({owner:'other'},p.id));x.service.acknowledge(identity,p.id);assert.equal(x.store.plan(p.id).status,'acknowledged')})
test('提交中的取消不伪造未兑换，真实成功仍保留',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.client.exchange=async()=>{x.service.cancel(identity,p.id);return {retcode:0}};await x.service.run(p.id);assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.store.plan(p.id).attempts,1)})
test('风控和限流停止，不调用识别或重发',async t=>{for(const code of[1028,1034,429]){const x=setup(t),p=await x.service.create(identity,x.input);let n=0;x.client.exchange=async()=>{n++;return {retcode:code}};await x.service.run(p.id);assert.equal(n,1);assert.ok(['verification','limited'].includes(x.store.plan(p.id).status))}})
test('明确未开放允许有界重试，不超过次数',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let n=0;x.client.exchange=async()=>{n++;return {retcode:123,message:'尚未开始'}};x.service.sleep=async()=>{};await x.service.run(p.id);assert.equal(n,10);assert.equal(x.store.plan(p.id).status,'failed')})
test('重启后的提交中记录转待确认，准备中恢复排队',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.store.update(p.id,v=>v.status='submitting');x.store.recover();assert.equal(x.store.plan(p.id).status,'unknown');x.store.update(p.id,v=>v.status='preparing');x.store.recover();assert.equal(x.store.plan(p.id).status,'queued')})
test('错过开放超过30秒不补抢',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.setNow(x.now()+31000);await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'missed')})
test('官方调整下一批开放时间会同步，尚不发兑换请求',async t=>{const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'});x.setNow(p.at-10000);x.goods.nextTime=p.at+3600000;await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).at,x.goods.nextTime);assert.equal(x.store.plan(p.id).status,'queued')})
test('实物商品只允许选择本人官方地址',async t=>{const x=setup(t);x.goods.type=1;x.goods.gameBiz='';await assert.rejects(x.service.create(identity,{...x.input,addressId:'99'}));const p=await x.service.create(identity,{...x.input,addressId:'88'});assert.equal(p.addressLabel,'陈** · 1234')})
test('官方商品说明转纯文本，非法价格拒绝',()=>{const good=shopGood({goods_id:'123',price:1,goods_detail:'<script>bad()</script><p>说明</p>'});assert.equal(good.description,'说明');assert.throws(()=>shopGood({goods_id:'123',price:-1}))})
test('官方POST网络错误标记未知，绝不自动二次POST',async()=>{let calls=0;const c=new ShopClient({request:async()=>{calls++;throw new Error('timeout')}});await assert.rejects(c.exchange(account,{goodsId:'123',type:1,addressId:'88'},{id:'d',fp:'f'}),e=>e.code==='unknown');assert.equal(calls,1)})
test('API不会因非JSON频率限制误判成功',async()=>{const c=new ShopClient({request:async()=>({ok:false,status:429,json:async()=>{throw new Error('not json')}})});assert.equal((await c.exchange(account,{goodsId:'123',type:1,addressId:'88'},{id:'d',fp:'f'})).retcode,429)})
function req(method,url,{body={},headers={}}={}){return {method,path:url,query:{},body,headers:{host:'shop.test',...headers},socket:{remoteAddress:'127.0.0.1'}}}
function res(){return {headers:{},statusCode:200,headersSent:false,setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},json(x){this.body=x;this.headersSent=true},end(x){this.body=x;this.headersSent=true}}}
test('商城接口鉴权、CSRF和跨站请求均隔离',async t=>{const x=setup(t),h=shopHandler({service:x.service,store:x.store,assets:path.join(root,'modules/coin_shop/files/resources/coin_shop')});let r=res();await h(req('GET','/api/me'),r);assert.equal(r.statusCode,401);const token=x.store.login(x.store.issue(identity)).token;const cookie='xhh_shop_session='+token;r=res();await h(req('POST','/api/logout',{headers:{cookie,origin:'https://evil.test','content-type':'application/json','x-shop-csrf':csrfFor(token)}}),r);assert.equal(r.body.ok,false);assert.equal(x.store.session(token).owner,identity.owner);r=res();await h(req('POST','/api/logout',{headers:{cookie,origin:'https://shop.test','content-type':'application/json','x-shop-csrf':'bad'}}),r);assert.equal(r.body.ok,false);r=res();await h(req('POST','/api/logout',{headers:{cookie,origin:'https://shop.test','content-type':'application/json','x-shop-csrf':csrfFor(token)}}),r);assert.equal(r.body.ok,true);assert.throws(()=>x.store.session(token))})
test('网页数据不返回CK、会话原令牌或其他用户计划',async t=>{const x=setup(t),token=x.store.login(x.store.issue(identity)).token;const h=shopHandler({service:x.service,store:x.store,assets:root}),r=res();await h(req('GET','/api/me',{headers:{cookie:'xhh_shop_session='+token}}),r);const text=JSON.stringify(r.body);assert.ok(!text.includes(account.ck));assert.ok(!text.includes(token));assert.equal(r.body.data.accounts[0].id,account.id)})

test('账号筛选只收有UID且CK属主一致的当前绑定，冲突凭据不借用',()=>{const user={mysUsers:{'1':{ck:'ltuid=1; cookie_token=good',uids:{gs:['100']}},'2':{ck:'ltuid=1; cookie_token=wrong',uids:{gs:['200']}},'3':{ck:'ltuid=3; cookie_token=x',uids:{}},'4':{ck:'ltuid=4; ltoken=x',uids:{gs:['400']}},'5':{ck:'ltuid=5; account_id=6; cookie_token=x',uids:{gs:['500']}},'7':{ck:'ltuid_v2=7; cookie_token_v2=x',uids:{sr:['700']}}}};assert.deepEqual(selectShopAccounts(user).map(a=>a.id),['1','7'])})

test('缺失或空retcode不能误记兑换成功',async()=>{for(const retcode of[undefined,null,'',false]){const c=new ShopClient({request:async()=>({ok:true,status:200,json:async()=>({retcode,data:{}})})});await assert.rejects(c.exchange(account,{goodsId:'123',type:1,addressId:'88'},{id:'d',fp:'f'}),e=>e.code==='unknown')}})

test('审计：查询商品期间解绑，最后提交前必须重新读取属主',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let n=0;const detail=x.client.detail;x.client.detail=async(...a)=>{const good=await detail(...a);if(++n===2)x.setLive(null);return good};await x.service.run(p.id);assert.equal(x.calls(),0)})
test('审计：最后一次查询跨过截止时间，不允许再发POST',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let n=0;const detail=x.client.detail;x.client.detail=async(...a)=>{if(++n===2)x.setNow(x.now()+21000);return detail(...a)};await x.service.run(p.id);assert.equal(x.calls(),0)})
test('审计：同名Cookie属主字段冲突不能只认第一个',()=>{const u={mysUsers:{'1':{ck:'ltuid=1; ltuid=2; cookie_token=value',uids:{gs:['100']}}}};assert.deepEqual(selectShopAccounts(u),[])})
test('审计：开售时下一批字段滚动但当前有货，不能跳过本次预约',async t=>{const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'});x.setNow(p.at);x.goods.nextTime=p.at+3600000;await x.service.run(p.id);assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded')})
test('审计：提前检查完成后释放并发位，不占着等待到点',async t=>{const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'});x.setNow(p.at-10000);let waits=0;x.service.sleep=async()=>{waits++;x.setNow(p.at)};await x.service.run(p.id);assert.equal(waits,0);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'ready')})
test('审计：账户通知永远不返回不能锁住兑换执行',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.service.notify=()=>new Promise(()=>{});const ended=await Promise.race([x.service.run(p.id).then(()=>true),new Promise(r=>setTimeout(()=>r(false),100))]);assert.equal(ended,true)})
test('审计：重启后的已取消待执行记录不能永久占用预约',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.store.update(p.id,v=>{v.status='ready';v.cancelRequested=true});x.store.recover();assert.equal(x.store.plan(p.id).status,'cancelled')})

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn,ms=3000){const start=Date.now();while(!fn()){if(Date.now()-start>ms)throw Error('condition timed out');await delay(10)}}
test('审计：真实定时器提前检查并在开放后自动执行，无需用户再次访问',async t=>{
 const x=setup(t),wall=Date.now(),base=x.now();x.client.time=()=>base+Date.now()-wall;x.goods.nextTime=base+1400
 const p=await x.service.create(identity,{...x.input,mode:'next'});let submitAt=0;x.client.exchange=async()=>{submitAt=x.client.time();return {retcode:0}}
 x.service.tick=ShopService.prototype.tick.bind(x.service);x.service.start();t.after(()=>x.service.stop())
 await until(()=>x.store.plan(p.id).status==='ready');assert.equal(submitAt,0)
 await until(()=>x.store.plan(p.id).status==='succeeded',4000);assert.ok(submitAt>=p.at);assert.ok(submitAt-p.at<1200)
})
test('审计：四个用户提前准备均释放槽位，到点凭据及角色不交叉',async t=>{
 const x=setup(t),accounts=new Map(),sent=[];x.client.points=async()=>10000
 x.accounts.get=async(owner,id)=>{const a=accounts.get(owner);if(!a||a.id!==id)throw new ShopError('owner mismatch');return {...a}}
 x.accounts.device=async(owner)=>({id:'device-'+owner,fp:'fp-'+owner});x.client.roles=async(a)=>[{uid:a.uids[0].uid,region:'cn_gf01',gameBiz:'hk4e_cn'}]
 x.client.exchange=async(a,p,d)=>{sent.push({owner:p.owner,id:a.id,ck:a.ck,uid:p.role.uid,device:d.id});return {retcode:0}}
 const plans=[]
 for(let n=1;n<=4;n++){const owner='q'+n,id='30'+n,uid='40'+n;accounts.set(owner,{id,ck:'only-'+owner,fingerprint:'f-'+owner,uids:[{game:'gs',uid}]});plans.push(await x.service.create({owner,user:owner,bot:'same-bot'},{...x.input,accountId:id,mode:'next',role:{uid,region:'cn_gf01'}}))}
 x.setNow(plans[0].at-10000);x.service.tick=ShopService.prototype.tick.bind(x.service)
 await x.service.tick();await until(()=>x.service.running.size===0);await x.service.tick();await until(()=>x.service.running.size===0)
 assert.ok(plans.every(p=>x.store.plan(p.id).status==='ready'));assert.equal(sent.length,0)
 x.setNow(plans[0].at);await x.service.tick();await until(()=>x.service.running.size===0);await x.service.tick();await until(()=>x.service.running.size===0)
 assert.equal(sent.length,4);for(const row of sent){const a=accounts.get(row.owner);assert.equal(row.id,a.id);assert.equal(row.ck,a.ck);assert.equal(row.uid,a.uids[0].uid);assert.equal(row.device,'device-'+row.owner)}
})
test('审计：同一米游社账号不同商品始终串行，多个tick不重复提交',async t=>{
 const x=setup(t),one=await x.service.create(identity,x.input);x.goods.id='23456';const two=await x.service.create(identity,{...x.input,requestId:crypto.randomUUID(),goodsId:'23456'});x.client.detail=async(a,id)=>({...x.goods,id});let concurrent=0,peak=0,calls=0
 x.client.exchange=async()=>{concurrent++;peak=Math.max(peak,concurrent);calls++;await delay(15);concurrent--;return {retcode:0}}
 x.service.tick=ShopService.prototype.tick.bind(x.service);await Promise.all([x.service.tick(),x.service.tick(),x.service.tick()]);await until(()=>x.service.running.size===0);await x.service.tick();await until(()=>x.service.running.size===0)
 assert.equal(peak,1);assert.equal(calls,2);assert.equal(x.store.plan(one.id).status,'succeeded');assert.equal(x.store.plan(two.id).status,'succeeded')
})
test('审计：提交前角色解绑或地址删除，最终目标复核拒绝',async t=>{for(const type of[1,2]){const x=setup(t);x.goods.type=type;const p=await x.service.create(identity,type===1?{...x.input,addressId:'88'}:x.input);const key=type===1?'addresses':'roles',original=x.client[key];let n=0;x.client[key]=async(...args)=>++n>1?[]:original(...args);await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')}})
test('审计：注销会话时进行中的创建请求不得落预约',async t=>{const x=setup(t);let active=true;const session={...identity,assertCurrent(){if(!active)throw new ShopError('会话已注销','login',401)}};const read=x.client.points;x.client.points=async(...args)=>{active=false;return read(...args)};await assert.rejects(x.service.create(session,x.input));assert.equal(x.store.plans(identity.owner).length,0)})
test('审计：功能关闭期间零提交，重新启用恢复未来预约',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.service.tick=ShopService.prototype.tick.bind(x.service);let enabled=false;x.service.enabled=()=>enabled;await x.service.tick();assert.equal(x.calls(),0);enabled=true;await x.service.tick();await until(()=>x.service.running.size===0);assert.equal(x.store.plan(p.id).status,'succeeded')})
test('审计：热卸载等待在途响应且不再次提交，结果仍持久保存',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let release;const response=new Promise(r=>release=r);x.client.exchange=()=>response;x.service.tick=ShopService.prototype.tick.bind(x.service);await x.service.tick();await until(()=>x.store.plan(p.id).status==='submitting');const draining=x.service.drain();release({retcode:0});await draining;assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.service.running.size,0);assert.equal(x.service.stopped,true)})
test('审计：实际重建服务后，持久预约由新调度器执行',async t=>{const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'});x.setNow(p.at-10000);await x.service.run(p.id);assert.equal(x.store.plan(p.id).status,'ready');x.service.stop();const next=new ShopService({store:new ShopStore(x.store.file,()=>x.now()),accounts:x.accounts,client:x.client,clock:()=>x.now()});next.start();t.after(()=>next.stop());x.setNow(p.at);await next.tick();await until(()=>next.store.plan(p.id).status==='succeeded');assert.equal(x.calls(),1)})
test('审计：重复cookie_token存在歧义或注入换行时拒绝',()=>{for(const ck of['ltuid=1; cookie_token=a; cookie_token=b','ltuid=1; cookie_token=a\r\nx:y','ltuid=1; cookie_token='])assert.deepEqual(selectShopAccounts({mysUsers:{'1':{ck,uids:{gs:['100']}}}}),[])})
test('审计：提交预算按已持久化次数计算，重启不能重置',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.store.update(p.id,row=>{row.attempts=10});await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')})
test('审计：角色参数和所有者来自会话与服务器，伪造其他QQ无效',async t=>{const x=setup(t);const p=await x.service.create(identity,{...x.input,owner:'someone-else',bot:'other-bot',user:'other-user'});const raw=x.store.plan(p.id);assert.equal(raw.owner,identity.owner);assert.equal(raw.bot,identity.bot);assert.equal(raw.user,identity.user)})
test('审计：两用户互不读取余额详情及互不取消预约',async t=>{const x=setup(t),p=await x.service.create(identity,x.input),other={owner:'other',user:'other',bot:'other'};await assert.rejects(x.service.detail(other,account.id,'12345'));assert.throws(()=>x.service.cancel(other,p.id));assert.equal(x.store.plans(other.owner).length,0);assert.equal(x.store.plan(p.id).status,'queued')})

test('审计：真实HTTP两用户登录、鉴权、越权和一次性票据',async t=>{
 const x=setup(t),users=new Map([[identity.owner,account],['owner-b',{...account,id:'3002',ck:'secret-B',fingerprint:'f-b',uids:[{game:'gs',uid:'4002'}]}]])
 x.accounts.list=async owner=>users.has(owner)?[users.get(owner)]:[];x.accounts.get=async(owner,id)=>{const a=users.get(owner);if(!a||a.id!==id)throw new ShopError('不属于本人','binding',403);return a}
 x.client.list=async a=>({goods:[{id:a.id,name:'自己账号的商品'}]});const h=shopHandler({service:x.service,store:x.store,assets:path.join(root,'modules/coin_shop/files/resources/coin_shop')})
 const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');req.originalUrl=req.url;req.path=u.pathname;req.query=Object.fromEntries(u.searchParams);res.status=n=>{res.statusCode=n;return res};res.json=b=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(b))};let text='';for await(const chunk of req)text+=chunk;req.body=text?JSON.parse(text):{};await h(req,res)})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()}));const base='http://127.0.0.1:'+server.address().port
 const request=(url,{body,cookie='',csrf='',origin=base}={})=>fetch(base+url,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Shop-CSRF':csrf},...(body?{body:JSON.stringify(body)}:{})})
 assert.equal((await request('/api/me')).status,401)
 const ticketA=x.store.issue(identity),ticketB=x.store.issue({owner:'owner-b',user:'1002',bot:'2001'})
 const a=await request('/api/login',{body:{ticket:ticketA}}),ad=await a.json(),cookieA=a.headers.get('set-cookie').split(';')[0]
 const b=await request('/api/login',{body:{ticket:ticketB}}),bd=await b.json(),cookieB=b.headers.get('set-cookie').split(';')[0]
 assert.match(a.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);assert.equal((await request('/api/login',{body:{ticket:ticketA}})).status,400)
 const meA=await(await request('/api/me',{cookie:cookieA})).json(),meB=await(await request('/api/me',{cookie:cookieB})).json();assert.equal(meA.data.accounts[0].id,'3001');assert.equal(meB.data.accounts[0].id,'3002');assert.ok(!JSON.stringify(meA).includes('secret'))
 assert.equal((await request('/api/goods?accountId=3002',{cookie:cookieA})).status,403)
 assert.equal((await request('/api/goods?accountId=3001',{cookie:cookieB})).status,403)
 assert.equal((await request('/api/logout',{cookie:cookieA,csrf:ad.data.csrf,body:{},origin:'https://other.invalid'})).status,400)
 assert.equal((await request('/api/logout',{cookie:cookieA,csrf:bd.data.csrf,body:{}})).status,400)
 assert.equal((await request('/api/logout',{cookie:cookieA,csrf:ad.data.csrf,body:{}})).status,200)
 assert.equal((await request('/api/me',{cookie:cookieA})).status,401);assert.equal((await request('/api/me',{cookie:cookieB})).status,200)
 assert.equal(x.calls(),0)
})
test('审计：HTTP收到HTML限流响应仍返回请求受限',async()=>{const c=new ShopClient({request:async()=>({status:429,ok:false,json:async()=>{throw Error('not JSON')}})});await assert.rejects(c.points(account),e=>e.code==='limited')})
test('审计：预约到点前取消，已准备数据也不会再提交',async t=>{const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'});x.setNow(p.at-10000);await x.service.run(p.id);x.service.cancel(identity,p.id);x.setNow(p.at);x.service.tick=ShopService.prototype.tick.bind(x.service);await x.service.tick();assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'cancelled')})
test('审计：成功后非预期通知错误不改变真实兑换结果',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);x.service.notify=async()=>{throw Error('protocol unavailable')};await x.service.run(p.id);await delay(1);assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.store.plan(p.id).notification,'failed')})

test('审计：同一收货地址ID内容被修改，预约不向新地址扣币发货',async t=>{const x=setup(t);x.goods.type=1;const p=await x.service.create(identity,{...x.input,addressId:'88'});x.client.addresses=async()=>[{id:'88',label:'陈** · 1234',fingerprint:'changed-house'}];await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')})

test('审计：创建回复丢失后重试同一确认，即使已成功也只保留原记录',async t=>{const x=setup(t);const p=await x.service.create(identity,x.input);await x.service.run(p.id);const again=await x.service.create(identity,x.input);assert.equal(again.id,p.id);assert.equal(again.status,'succeeded');assert.equal(x.calls(),1);assert.equal(x.store.plans(identity.owner).length,1)})
test('审计：同一确认并发重发合并为一条记录，参数变化则拒绝',async t=>{const x=setup(t);const [a,b]=await Promise.all([x.service.create(identity,x.input),x.service.create(identity,x.input)]);assert.equal(a.id,b.id);await assert.rejects(x.service.create(identity,{...x.input,price:1}));assert.equal(x.store.plans(identity.owner).length,1)})
test('审计：旧实例卸载后迟到查询错误不能破坏新实例的预约',async t=>{const x=setup(t),p=await x.service.create(identity,x.input);let reject;const slow=new Promise((_,no)=>reject=no);x.client.detail=()=>slow;const running=x.service.run(p.id);await delay(1);x.service.stop();x.store.update(p.id,row=>{row.status='ready';row.message='新实例已准备'});reject(new ShopError('迟到请求超时','network'));await running;assert.equal(x.store.plan(p.id).status,'ready');assert.equal(x.store.plan(p.id).message,'新实例已准备')})


test('社区头像框详情使用本人账号，不请求游戏角色或地址',async t=>{
 const x=setup(t);x.goods.game='bbs';x.goods.gameBiz='bbs_cn'
 x.client.roles=async()=>assert.fail('社区商品不应读取游戏角色');x.client.addresses=async()=>assert.fail('社区商品不应读取地址')
 const detail=await x.service.detail(identity,account.id,x.goods.id)
 assert.equal(detail.targetType,'account');assert.deepEqual(detail.roles,[]);assert.deepEqual(detail.addresses,[]);assert.equal(detail.points,10000)
})
test('社区商品创建、预检、执行均无需游戏角色，仍校验账号与价格',async t=>{
 const x=setup(t);x.goods.game='bbs';x.goods.gameBiz='bbs_cn';x.client.roles=async()=>assert.fail('不应查询bbs_cn角色')
 const input={...x.input};delete input.role
 await assert.rejects(x.service.create(identity,{...input,price:1}),/价格/)
 await assert.rejects(x.service.create(identity,{...input,accountId:'9999'}),/绑定/)
 const created=await x.service.create(identity,input),p=x.store.plan(created.id);assert.equal(p.gameBiz,'bbs_cn');assert.equal(p.role,undefined);assert.equal(p.addressId,undefined)
 await x.service.preflight(p);await x.service.run(p.id);assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded')
})
test('社区商品不能注入角色或地址，游戏角色要求不会被绕过',async t=>{
 const x=setup(t);x.goods.game='bbs';x.goods.gameBiz='bbs_cn'
 await assert.rejects(x.service.create(identity,x.input),/无需选择/)
 await assert.rejects(x.service.create(identity,{...x.input,role:undefined,addressId:'88'}),/无需选择/)
 x.goods.game='hk4e';x.goods.gameBiz='hk4e_cn'
 await assert.rejects(x.service.create(identity,{...x.input,role:undefined}),/请选择/)
 assert.equal(x.store.plans(identity.owner).length,0)
})
test('社区商品兑换与官方商城一致：账号UID、bbs业务、地址0且无游戏区服',async()=>{
 let sent;const client=new ShopClient({request:async(url,options)=>{sent={url,body:JSON.parse(options.body)};return {ok:true,status:200,json:async()=>({retcode:0})}}})
 await client.exchange(account,{accountId:account.id,goodsId:'2026110412132',type:2,gameBiz:'bbs_cn'},{id:'device',fp:'fingerprint'})
 assert.deepEqual(sent.body,{app_id:1,point_sn:'myb',goods_id:'2026110412132',exchange_num:1,uid:account.id,game_biz:'bbs',address_id:0})
 await assert.rejects(client.roles(account,'bbs_cn'),/暂不支持角色/)
})
test('预约后商品从社区奖励变为游戏奖励，提交前停止',async t=>{
 const x=setup(t);x.goods.game='bbs';x.goods.gameBiz='bbs_cn'
 const p=await x.service.create(identity,{...x.input,role:undefined,mode:'next'})
 x.goods.gameBiz='hk4e_cn';x.setNow(p.at);await x.service.run(p.id)
 assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')
})

test('社区兑换UID只能取当前验证账号，忽略外部UID且不接受跨账号计划',async()=>{
 const sent=[],client=new ShopClient({request:async(url,options)=>{sent.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({retcode:0})}}})
 const plan={accountId:account.id,goodsId:'2026110412132',type:2,gameBiz:'bbs_cn',uid:'9999',region:'cn_gf01'}
 await client.exchange(account,plan,{id:'device',fp:'fingerprint'})
 assert.equal(sent[0].uid,account.id);assert.notEqual(sent[0].uid,account.uids[0].uid);assert.equal(sent[0].region,undefined)
 await assert.rejects(client.exchange(account,{...plan,accountId:'9999'},{id:'device',fp:'fingerprint'}),/账号不一致/)
 await assert.rejects(client.exchange({...account,id:undefined},{...plan,accountId:undefined},{id:'device',fp:'fingerprint'}),/账号不一致/)
 assert.equal(sent.length,1)
})


test('预约预检非online仍在整点直接调用兑换接口，由官方确认结果',async t=>{
 for(const status of ['offline','','pending']){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.setNow(p.at-15000);x.goods.status=status;await x.service.run(p.id)
  assert.equal(x.calls(),0);x.setNow(p.at);await x.service.run(p.id)
  assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded')
 }
})
test('预约已准备但超过20秒窗口不能再提交',async t=>{
 const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
 x.setNow(p.at-15000);await x.service.run(p.id);x.setNow(p.at+20001);await x.service.run(p.id)
 assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')
})
test('等待开放不放宽价格、有效期校验或立即兑换',async t=>{
 for(const [key,value]of [['price',1900],['end',1]]){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.goods.status='offline';x.goods[key]=value;x.setNow(p.at-15000);await x.service.run(p.id)
  assert.equal(x.store.plan(p.id).status,'failed');assert.equal(x.calls(),0)
 }
 const x=setup(t),p=await x.service.create(identity,x.input);x.goods.status='offline';await x.service.run(p.id)
 assert.equal(x.store.plan(p.id).status,'failed');assert.equal(x.calls(),0)
})
test('预约等待开放期间取消、解绑、结果未知均不能再次提交',async t=>{
 for(const action of ['cancel','unbind','unknown']){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.setNow(p.at-15000);x.goods.status='offline';await x.service.run(p.id)
  if(action==='cancel')await x.service.cancel(identity,p.id)
  if(action==='unbind')x.setLive(null)
  if(action==='unknown')x.client.exchange=async()=>{throw new ShopError('提交结果未知','unknown')}
  x.goods.status='online';x.setNow(p.at+1000);await x.service.run(p.id);await x.service.run(p.id)
  assert.equal(x.store.plan(p.id).status,action==='cancel'?'cancelled':action==='unknown'?'unknown':'failed')
  assert.equal(x.store.plan(p.id).attempts,action==='unknown'?1:0)
 }
})


test('预约开抢前1秒检查商品，整点才允许提交',async t=>{
 const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
 x.setNow(p.at-15000);await x.service.run(p.id)
 const reads=[],original=x.client.detail;x.client.detail=async(...args)=>{reads.push(x.now());return original(...args)}
 assert.equal(x.service.nextCheck(x.store.plan(p.id)),p.at-1000)
 x.setNow(p.at-1001);await x.service.run(p.id);assert.equal(reads.length,0)
 x.setNow(p.at-1000);await x.service.run(p.id)
 await Promise.allSettled([...x.service.jobs]);assert.deepEqual(reads,[p.at-1000]);assert.equal(x.calls(),0);assert.equal(x.service.nextCheck(x.store.plan(p.id)),p.at)
 x.setNow(p.at);await x.service.run(p.id);assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).submittedAt,p.at)
})
test('开抢前1秒非online仍等待整点，临界检测期间取消不提交',async t=>{
 for(const cancel of [false,true]){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.setNow(p.at-15000);await x.service.run(p.id);x.goods.status='offline';x.setNow(p.at-1000);await x.service.run(p.id)
  assert.equal(x.store.plan(p.id).status,'ready');assert.equal(x.service.nextCheck(x.store.plan(p.id)),p.at);assert.equal(x.calls(),0)
  if(cancel)x.service.cancel(identity,p.id)
  x.goods.status='online';x.setNow(p.at);await x.service.run(p.id);assert.equal(x.calls(),cancel?0:1)
 }
})
test('真实计时器独立于每秒轮询，在前1秒检测并整点触发模拟兑换',async t=>{
 const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'}),at=Date.now()+1400
 x.store.update(p.id,row=>{row.at=at});x.service.clock=Date.now;x.client.time=Date.now
 x.goods.start=at-60000;x.goods.end=at+60000;x.goods.nextTime=at
 const reads=[],posts=[],original=x.client.detail
 x.client.detail=async(...args)=>{reads.push(Date.now());return original(...args)}
 x.client.exchange=async()=>{posts.push(Date.now());return {retcode:0}}
 x.service.tick=ShopService.prototype.tick.bind(x.service);t.after(()=>x.service.stop())
 await x.service.tick()
 await until(()=>x.store.plan(p.id).status==='succeeded',3500)
 const detection=reads.find(time=>time>=at-1000)
 assert.ok(detection>=at-1000&&detection<at-650,JSON.stringify({at,reads,posts}))
 assert.equal(posts.length,1);assert.ok(posts[0]>=at&&posts[0]<at+350,JSON.stringify({at,reads,posts}))
 x.service.stop();assert.equal(x.service.deadlineTimer,null)
})


test('整点首发和10次快速尝试之间没有商品角色余额查询或固定等待',async t=>{
 const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
 x.setNow(p.at-15000);await x.service.run(p.id)
 let calls=0,waits=0;x.service.sleep=async()=>{waits++}
 for(const key of ['detail','roles','points'])x.client[key]=async()=>{throw Error('整点禁止查询 '+key)}
 x.client.exchange=async()=>{calls++;return {retcode:-1,message:'尚未开放'}}
 x.setNow(p.at);await x.service.run(p.id)
 assert.equal(calls,10);assert.equal(waits,0);assert.equal(x.store.plan(p.id).attempts,10);assert.equal(x.store.plan(p.id).status,'failed')
})
test('快速尝试成功即停，限流、验证码和结果未知均不补发',async t=>{
 for(const kind of ['success','limited','verification','unknown']){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.setNow(p.at-15000);await x.service.run(p.id);let calls=0
  x.client.exchange=async()=>{calls++;if(calls===1)return {retcode:-1,message:'尚未开放'};if(kind==='unknown')throw new ShopError('未知','unknown');return kind==='success'?{retcode:0}:kind==='limited'?{retcode:429}:{retcode:1034}}
  x.setNow(p.at);await x.service.run(p.id);await x.service.run(p.id)
  assert.equal(calls,2);assert.equal(x.store.plan(p.id).status,kind==='success'?'succeeded':kind)
 }
})
test('59秒查询迟到不挡整点首发，其失败不能覆盖已成功结果',async t=>{
 const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
 x.setNow(p.at-15000);await x.service.run(p.id)
 let reject;x.client.detail=()=>new Promise((_,no)=>{reject=no})
 x.setNow(p.at-1000);await x.service.run(p.id);await delay(1)
 assert.equal(x.calls(),0);x.setNow(p.at);await x.service.run(p.id)
 assert.equal(x.calls(),1);assert.equal(x.store.plan(p.id).status,'succeeded')
 reject(new ShopError('迟到错误'));await Promise.allSettled([...x.service.jobs])
 assert.equal(x.store.plan(p.id).status,'succeeded')
})
test('59秒价格或目标变化在整点前确认后停止，取消及解绑仍阻断提交',async t=>{
 for(const kind of ['price','role','cancel','unbind']){
  const x=setup(t),p=await x.service.create(identity,{...x.input,mode:'next'})
  x.setNow(p.at-15000);await x.service.run(p.id)
  if(kind==='price')x.goods.price++
  if(kind==='role')x.client.roles=async()=>[]
  x.setNow(p.at-1000);await x.service.run(p.id);await Promise.allSettled([...x.service.jobs])
  if(kind==='cancel')x.service.cancel(identity,p.id)
  if(kind==='unbind')x.setLive(null)
  x.setNow(p.at);await x.service.run(p.id);assert.equal(x.calls(),0)
 }
})

// A reservation and a manual attempt for the same unit must not become two purchases.
const reserveNext=x=>x.service.create(identity,{...x.input,mode:'next',requestId:crypto.randomUUID()})
test('当前批有库存时可立即兑换，下一批只作后备；并发确认最多提交一笔',async t=>{
 const x=setup(t),next=await reserveNext(x);x.service.settings=()=>({coin_shop_max_plans:1})
 const requests=[x.input,{...x.input,requestId:crypto.randomUUID()}]
 const results=await Promise.allSettled(requests.map(input=>x.service.create(identity,input)))
 const accepted=results.findIndex(r=>r.status==='fulfilled');assert.notEqual(accepted,-1)
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 const now=results[accepted].value;assert.equal((await x.service.create(identity,requests[accepted])).id,now.id)
 await x.service.run(now.id);assert.equal(x.store.plan(now.id).status,'succeeded')
 assert.equal(x.store.plan(next.id).status,'cancelled');assert.equal(x.store.plan(next.id).attempts,0)
 x.setNow(next.at);await x.service.run(next.id);assert.equal(x.calls(),1)
})
test('本次明确未兑换或自行取消时保留原预约，失败历史不拦新的手动确认',async t=>{
 for(const action of ['failed','cancelled']){
  const x=setup(t),next=await reserveNext(x),p=await x.service.create(identity,x.input)
  if(action==='failed'){x.client.points=async()=>0;await x.service.run(p.id);x.client.points=async()=>10000}
  else x.service.cancel(identity,p.id)
  assert.equal(x.store.plan(p.id).status,action);assert.equal(x.calls(),0)
  assert.equal(x.store.plan(next.id).at,next.at);assert.equal(x.store.plan(next.id).status,'queued')
  const retry=await x.service.create(identity,{...x.input,requestId:crypto.randomUUID()});assert.notEqual(retry.id,p.id)
  x.service.cancel(identity,retry.id);x.setNow(next.at);await x.service.run(next.id);assert.equal(x.calls(),1)
 }
})
test('不明提交、重启中断提交、安全验证或频控均停止后备预约',async t=>{
 for(const status of ['unknown','restart','verification','limited']){
  const x=setup(t),next=await reserveNext(x),p=await x.service.create(identity,x.input);let posts=0
  if(status==='restart'){x.store.update(p.id,r=>{r.status='submitting';r.attempts=1});new ShopStore(x.store.file,x.now).recover()}
  else {x.client.exchange=async()=>{posts++;if(status==='unknown')throw new ShopError('提交结果不明','unknown');return {retcode:status==='limited'?429:1034}};await x.service.run(p.id)}
  assert.equal(x.store.plan(p.id).status,status==='restart'?'unknown':status);assert.equal(x.store.plan(next.id).status,'cancelled')
  if(x.store.plan(p.id).status==='unknown')await assert.rejects(x.service.create(identity,{...x.input,requestId:crypto.randomUUID()}),/核对/)
  x.setNow(next.at);await x.service.run(next.id);assert.equal(posts,status==='restart'?0:1);assert.equal(x.store.plan(next.id).attempts,0)
 }
})
test('重启后未决立即兑换仍占用后备预约，手动取消后备不会被恢复',async t=>{
 const x=setup(t),next=await reserveNext(x),p=await x.service.create(identity,x.input)
 const service=new ShopService({store:new ShopStore(x.store.file,x.now),accounts:x.accounts,client:x.client,clock:x.now});service.store.recover()
 x.setNow(next.at);await service.run(next.id);assert.equal(x.calls(),0)
 service.cancel(identity,next.id);await service.run(p.id);assert.equal(x.store.plan(p.id).status,'missed');assert.equal(x.store.plan(next.id).status,'cancelled')
})
test('不同属主、接收目标、绑定、临近开放或已经执行的预约不能被接管',async t=>{
 for(const patch of [{owner:'other'},{role:{uid:'other',region:'cn_gf01'}},{fingerprint:'other'},{status:'ready'},{status:'submitting',attempts:1},{attempts:1},{at:1800000001000}]){
  const x=setup(t),next=await reserveNext(x);x.store.update(next.id,r=>Object.assign(r,patch))
  await assert.rejects(x.service.create(identity,x.input));assert.equal(x.calls(),0);assert.equal(Object.keys(x.store.load().plans).length,1)
 }
})
test('立即兑换最终复核的HTTP Date回拨不误报本批次尚未开放',async t=>{
 const x=setup(t);x.setNow(x.now()+780)
 const official=new ShopClient({now:x.now,request:async()=>({ok:true,status:200,headers:{get:()=>new Date(x.now()).toUTCString()},json:async()=>({retcode:0,data:{}})})})
 x.client.time=()=>official.time();const read=x.client.detail;let reads=0
 x.client.detail=async(...args)=>{if(++reads===3)await official.read('/mock',{},account);return read(...args)}
 const p=await x.service.create(identity,x.input);await x.service.run(p.id)
 assert.ok(official.time()<p.at);assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.calls(),1)
})
test('立即兑换仍受真实开售、最终库存与本地20秒截止约束',async t=>{
 for(const reason of ['start','stock','deadline']){
  const x=setup(t),p=await x.service.create(identity,x.input)
  if(reason==='start')x.goods.start=x.now()+5000
  if(reason==='stock')x.goods.stock=0
  if(reason==='deadline'){const official=x.now();x.client.time=()=>official;x.setNow(official+20001)}
  await x.service.run(p.id);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')
 }
})
test('预约最终检查遇校时回拨时等待原开放时刻，不提前提交或记作失败',async t=>{
 const x=setup(t),next=await reserveNext(x);x.setNow(next.at-15000);await x.service.run(next.id)
 const get=x.accounts.get;let once=true;x.accounts.get=async(...args)=>{if(once){once=false;x.setNow(next.at-400)}return get(...args)}
 x.setNow(next.at);await x.service.run(next.id);assert.equal(x.store.plan(next.id).status,'ready');assert.equal(x.calls(),0)
 x.setNow(next.at);await x.service.run(next.id);assert.equal(x.store.plan(next.id).status,'succeeded');assert.equal(x.calls(),1)
})

test('本期次数已用完仍可登记下一批；立即兑换不放行，无下批时不建预约',async t=>{
 const x=setup(t);const old=await x.service.create(identity,x.input);await x.service.run(old.id);x.goods.exchanged=1
 const now={...x.input,requestId:crypto.randomUUID()};await assert.rejects(x.service.create(identity,now),/上限/)
 const at=x.goods.nextTime;x.goods.nextTime=0;await assert.rejects(reserveNext(x),/下一批/);x.goods.nextTime=x.goods.end;await assert.rejects(reserveNext(x),/有效期/)
 x.goods.nextTime=at;const p=await reserveNext(x);assert.equal(p.status,'queued');assert.equal(p.at,at);assert.match(p.message,/开放时/)
 assert.equal(x.store.plan(old.id).status,'succeeded');assert.equal(x.store.plan(p.id).attempts,0);assert.equal(x.calls(),1)
 await assert.rejects(reserveNext(x),/已预约/)
})
test('满额预约跨重启并在开放后读取官方次数；仍满额零提交，确认有额度才兑换',async t=>{
 for(const reset of [false,true]){
  const x=setup(t);x.goods.exchanged=1;const p=await reserveNext(x);x.store.recover();const service=new ShopService({store:new ShopStore(x.store.file,x.now),accounts:x.accounts,client:x.client,clock:x.now})
  const detail=x.client.detail,checks=[];x.client.detail=async(...args)=>{if(args[2]?.requireQuota)checks.push(x.now());return detail(...args)}
  x.setNow(p.at-15000);await service.run(p.id);assert.equal(x.store.plan(p.id).status,'ready')
  x.setNow(p.at-1000);await service.run(p.id);await Promise.allSettled([...service.jobs]);assert.deepEqual(checks,[]);assert.equal(x.calls(),0)
  if(reset)x.goods.exchanged=0;x.setNow(p.at);await service.run(p.id);await service.run(p.id)
  assert.deepEqual(checks,[p.at]);assert.equal(x.calls(),Number(reset));assert.equal(x.store.plan(p.id).attempts,Number(reset));assert.equal(x.store.plan(p.id).status,reset?'succeeded':'failed');if(!reset)assert.match(x.store.plan(p.id).message,/次数|上限/)
 }
})
test('预检或前一秒才发现限购也要等开批再核对，不把旧额度当新额度',async t=>{
 for(const observed of ['preflight','last-second']){
  const x=setup(t),p=await reserveNext(x);if(observed==='preflight')x.goods.exchanged=1
  x.setNow(p.at-15000);await x.service.run(p.id);x.goods.exchanged=observed==='last-second'?1:0
  x.setNow(p.at-1000);await x.service.run(p.id);await Promise.allSettled([...x.service.jobs]);assert.equal(x.store.plan(p.id).status,'ready')
  x.goods.exchanged=1;let reads=0;const detail=x.client.detail;x.client.detail=async(...args)=>{if(args[2]?.requireQuota)reads++;return detail(...args)}
  x.setNow(p.at);await x.service.run(p.id);assert.equal(reads,1);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,'failed')
 }
})
test('开批复核失败、期间取消、解绑或超时均零提交',async t=>{
 for(const event of ['network','cancel','unbind','deadline','price']){
  const x=setup(t);x.goods.exchanged=1;const p=await reserveNext(x);x.setNow(p.at-15000);await x.service.run(p.id)
  const get=x.client.detail;let queries=0;x.client.detail=async(...args)=>{if(args[2]?.requireQuota){queries++;if(event==='network')throw new ShopError('无法核对次数','network');if(event==='cancel')x.service.cancel(identity,p.id);if(event==='unbind')x.setLive(null);if(event==='deadline')x.setNow(p.at+20001);if(event==='price')x.goods.price++}return get(...args)}
  x.goods.exchanged=0;x.setNow(p.at);await x.service.run(p.id);assert.equal(queries,1);assert.equal(x.calls(),0);assert.equal(x.store.plan(p.id).status,event==='cancel'?'cancelled':'failed')
 }
})
test('开批额度必须来自同一商品的完整官方计数，不把缺失或异常值当成零',async()=>{
 const raw={goods_id:'123',price:1800,account_cycle_limit:1,account_exchange_num:0};let body={...raw}
 const client=new ShopClient({request:async()=>({ok:true,status:200,json:async()=>({retcode:0,data:body})})})
 for(const patch of [{account_cycle_limit:null},{account_exchange_num:undefined},{account_exchange_num:''},{account_exchange_num:false},{account_exchange_num:-1},{goods_id:'124'}]){
  body={...raw,...patch};await assert.rejects(client.detail(account,'123',{requireQuota:true}),/核对|确认/)
 }
 for(const limit of [1,'1',0]){body={...raw,account_cycle_limit:limit,account_exchange_num:'0'};const g=await client.detail(account,'123',{requireQuota:true});assert.equal(g.exchanged,0);assert.equal(g.limit,Number(limit))}
})

test('迟到的开批前限购快照不能覆盖开批复核或导致二次提交',async t=>{
 const x=setup(t);x.goods.exchanged=1;const p=await reserveNext(x);x.setNow(p.at-15000);await x.service.run(p.id)
 let releaseOld,releaseNew;const original=x.client.detail,blocked=()=>new Promise(r=>releaseOld=r)
 x.client.detail=async(...args)=>{const value=await original(...args);if(args[2]?.requireQuota)await new Promise(r=>releaseNew=r);else await blocked();return value}
 x.setNow(p.at-1000);await x.service.run(p.id);await until(()=>Boolean(releaseOld));x.goods.exchanged=0
 x.setNow(p.at);const running=x.service.run(p.id);await until(()=>Boolean(releaseNew));releaseOld();await Promise.allSettled([...x.service.jobs]);assert.equal(x.calls(),0)
 releaseNew();await running;await x.service.run(p.id);assert.equal(x.store.plan(p.id).status,'succeeded');assert.equal(x.calls(),1)
})

test('JiuLi / TRSS 私发时保留平台 ID，并接受同一适配器返回的本地 ID',async()=>{
  for(const [uid,native] of [['42:abc','abc'],['42\uf03aabc','abc'],['ko_001','001'],['wx_abc','abc'],['tg_31','31'],['dc_9007199254740993','9007199254740993'],['9007199254740993','9007199254740993'],[123,123]]){
    const calls=[],bot={pickFriend:id=>{calls.push(id);return {user_id:native,sendMsg:msg=>({message_id:[msg],error:[]})}}}
    assert.equal(await deliverPrivate(privateSender({self_id:42,user_id:uid,bot}),'ok'),'sent')
    assert.deepEqual(calls,[uid])
  }
  assert.equal(privateSender({self_id:42,user_id:10,friend:{user_id:11,sendMsg(){}}}),null)
  assert.equal(privateSender({self_id:42,user_id:10,friend:{self_id:43,user_id:10,sendMsg(){}}}),null)
  for(const key of ['sendPrivateMsg','send_private_msg','sendFriendMsg']){
    const got=[],bot={[key](id,msg){got.push([id,msg]);return true}}
    assert.equal(await deliverPrivate(privateSender({self_id:42,originalUserId:10,user_id:11,bot}),'hi'),'sent')
    assert.deepEqual(got,[[10,'hi']])
  }
})

test('QQBot 多段回执、OPQ、Milky、Satori 与网络超时区分成功、明确拒绝和未确认',async()=>{
  for(const receipt of [{message_id:['msg'],error:[Error('first failed')]},{CgiBaseResponse:{Ret:0}},{retcode:0,data:{message_seq:1}},[{id:'123'}],{ok:true}]){
    assert.equal(await deliverPrivate(()=>receipt,'msg'),'sent')
  }
  for(const receipt of [false,{message_id:[],error:[Error('拒绝')]},{status:'failed'},{retcode:100},{CgiBaseResponse:{Ret:1}}]){
    assert.equal(await deliverPrivate(()=>receipt,'msg'),'failed')
  }
  for(const receipt of [undefined,null,{},[],{message_id:[],error:[]},{message_id:[],error:[Error('请求超时')]}]){
    assert.equal(await deliverPrivate(()=>receipt,'msg'),'unknown')
  }
  assert.equal(await deliverPrivate(null,'msg'),'failed')
  assert.equal(await deliverPrivate(()=>Promise.reject(Error('ETIMEDOUT')),'msg'),'unknown')
  assert.equal(await deliverPrivate(()=>new Promise(()=>{}),'msg',5),'unknown')
})

test('私聊失败换发独立群链接，仅同人同群同机器人确认的浏览器可进，重启后仍有效',t=>{
  const {store,now}=setup(t),sender={...identity,group:'5001'},direct=store.issue(identity)
  const ticket=store.groupFallback(direct,identity,sender.group)
  assert.ok(ticket&&ticket!==direct)
  assert.throws(()=>store.login(direct));assert.throws(()=>store.login(ticket))
  const other=store.groupLogin(ticket),mine=store.groupLogin(ticket)
  assert.notEqual(other.code,mine.code);assert.match(mine.code,/^\d{6}$/)
  assert.equal(store.groupLogin(ticket,mine.proof).code,mine.code)
  for(const change of [{user:'1002'},{owner:'owner-b'},{bot:'2002'},{group:'5002'},{group:undefined}]){
    assert.throws(()=>store.confirmGroup({...sender,...change},mine.code))
  }
  assert.equal(Object.keys(store.load().sessions).length,0)
  store.confirmGroup(sender,mine.code)
  const restart=new ShopStore(store.file,now)
  assert.throws(()=>restart.confirmGroup(sender,other.code))
  assert.throws(()=>restart.groupLogin(ticket,other.proof))
  assert.throws(()=>restart.groupLogin(ticket,mine.code))
  const result=restart.groupLogin(ticket,mine.proof)
  assert.equal(restart.session(result.token).owner,sender.owner)
  assert.throws(()=>restart.groupLogin(ticket,mine.proof))
  for(const value of [ticket,mine.proof,result.token])assert.ok(!fs.readFileSync(store.file,'utf8').includes(value))
})

test('延迟失败回执不撤销新链接，已登录本人免确认，过期和已消费的链接不能再换发',t=>{
  const x=setup(t),{store}=x,old=store.issue(identity),fresh=store.issue(identity)
  assert.equal(store.groupFallback(old,identity,'g'),null)
  const existing=store.login(fresh)
  assert.equal(store.groupFallback(fresh,identity,'g'),null)
  const raw=store.issue(identity),ticket=store.groupFallback(raw,identity,'g')
  assert.deepEqual(store.groupLogin(ticket,undefined,existing.token),{ready:true})
  assert.throws(()=>store.groupLogin(ticket))
  const next=store.groupFallback(store.issue(identity),identity,'g'),check=store.groupLogin(next)
  x.setNow(x.now()+600001)
  assert.throws(()=>store.confirmGroup({...identity,group:'g'},check.code))
  assert.throws(()=>store.groupLogin(next,check.proof))
})

test('群聊确认前只返回指令，确认后仍检查当前账号绑定',async t=>{
  const x=setup(t),sender={...identity,group:'5001'},ticket=x.store.groupFallback(x.store.issue(identity),identity,sender.group)
  const handle=shopHandler({service:x.service,store:x.store,assets:root})
  async function post(cookie='',checking=false){
    const r=res()
    await handle(req('POST','/api/group',{headers:{origin:'https://shop.test','content-type':'application/json',cookie},body:{ticket,checking}}),r)
    return r
  }
  const start=await post(),set=start.headers['Set-Cookie'],cookie=set.split(';')[0]
  assert.deepEqual(Object.keys(start.body.data),['code'])
  assert.match(set,/^xhh_shop_confirm_.*HttpOnly; SameSite=Strict/)
  assert.equal((await post(cookie,true)).body.data.code,start.body.data.code)
  x.store.confirmGroup(sender,start.body.data.code)
  x.setLive(null)
  const final=await post(cookie,true)
  assert.equal(final.statusCode,401);assert.equal(final.headers['Set-Cookie'],undefined)
  assert.equal(Object.keys(x.store.load().sessions).length,0);assert.equal(x.calls(),0)
})

test('Elia 路由适配：RouteRequest 静态资源、登录 cookie 与 CSRF 接口完整可用',async t=>{
  const x=setup(t)
  const handler=shopHandler({service:x.service,store:x.store,assets:path.join(root,'modules/coin_shop/files/resources/coin_shop')})
  const elia=eliaShopHandler(handler,'/xhh-shop')
  const page=await elia({method:'GET',path:'/xhh-shop',params:{rest:''},query:{},headers:{host:'shop.test'},ip:'127.0.0.1'})
  assert.equal(page.status,200);assert.match(page.headers['content-type'],/text\/html/);assert.ok(Buffer.isBuffer(page.body))
  const js=await elia({method:'GET',path:'/xhh-shop/app.js',params:{rest:'app.js'},query:{},headers:{},ip:'127.0.0.1'})
  assert.equal(js.status,200);assert.match(js.headers['content-type'],/javascript/)
  const anon=await elia({method:'GET',path:'/xhh-shop/api/me',params:{rest:'api/me'},query:{},headers:{},ip:'127.0.0.1'})
  assert.equal(anon.status,401);assert.equal(JSON.parse(anon.body).ok,false)
  const ticket=x.store.issue(identity)
  const login=await elia({method:'POST',path:'/xhh-shop/api/login',params:{rest:'api/login'},query:{},headers:{host:'shop.test',origin:'http://shop.test','content-type':'application/json'},body:{ticket},ip:'127.0.0.1'})
  assert.equal(login.status,200);const data=JSON.parse(login.body);assert.equal(data.ok,true)
  const cookie=String(login.headers['set-cookie']).split(';')[0];assert.match(cookie,/^xhh_shop_session=/);assert.match(String(login.headers['set-cookie']),/Path=\/xhh-shop/)
  const authed=await elia({method:'GET',path:'/xhh-shop/api/me',params:{rest:'api/me'},query:{},headers:{cookie},ip:'127.0.0.1'})
  assert.equal(authed.status,200);assert.equal(JSON.parse(authed.body).data.accounts[0].id,account.id)
  const logout=await elia({method:'POST',path:'/xhh-shop/api/logout',params:{rest:'api/logout'},query:{},headers:{host:'shop.test',cookie,origin:'http://shop.test','content-type':'application/json','x-shop-csrf':data.data.csrf},body:{},ip:'127.0.0.1'})
  assert.equal(JSON.parse(logout.body).ok,true);assert.throws(()=>x.store.session(cookie.split('=')[1]))
})

