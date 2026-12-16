import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = n => fs.readFileSync(path.join(root, 'modules/auto_sign/files', n), 'utf8')
const strip = s => s.replace(/^import .*$/gm, '').replace(/^export default .*$/gm, '').replace(/^export \{.*$/gm, '').replace(/export (async )?function/g, '$1function').replace('export class', 'class')
const ck = 'account_id=11;cookie_token=fixture'
const role = {game_biz:'bh3_cn', game_uid:'610216408', region:'android01', region_name:'安卓国服'}
const role2 = {...role, game_uid:'266107437', region:'pc01', region_name:'全平台（桌面）服'}
const user = {mysUsers:{11:{ck,uids:{gs:['1001']}}}}
const cookieFor = (u,id) => {
 const raw=u?.mysUsers?.[id]?.type==='hoyolab'?'':u?.mysUsers?.[id]?.ck||''
 const fields=Object.fromEntries(raw.split(';').map(x=>x.trim().split('=')))
 const ids=['account_id','account_id_v2','ltuid','ltuid_v2'].map(k=>fields[k]).filter(Boolean)
 return ids.length&&ids.every(x=>x===String(id))&&(fields.cookie_token||fields.cookie_token_v2)?raw:''
}
function rolesHarness(responses, all=false) {
 const calls=[]
 const ctx={console,AbortSignal,Map,Set,process,fs,path,signCookieFor:cookieFor,retrySignCookie:async r=>r,
 fetch:async(url,init)=>{calls.push({url,init});const r=responses.shift();if(r instanceof Error)throw r;return {ok:true,json:async()=>r}}}
 vm.createContext(ctx)
 vm.runInContext(strip(read(all?'utils/allSignAccounts.js':'utils/bh3Accounts.js'))+';globalThis.run='+ (all?'discoverSignAccounts':'getBh3SignAccounts'),ctx)
 return {run:ctx.run,calls}
}
const response = list=>({retcode:0,data:{list}})
test('同米游社账号两个崩坏3角色全部读取，不依赖本地UID登记',async()=>{const h=rolesHarness([response([role,role2])]);const out=await h.run(user);assert.equal(out.accounts.length,2);assert.equal(out.accounts[1].region,'pc01');assert.equal(out.accounts[0].sourceUid,'1001');assert.match(h.calls[0].url,/game_biz=bh3_cn$/)})
test('同区服同UID去重，不同区服同UID不能漏签',async()=>{const h=rolesHarness([response([role,role,{...role,region:'ios01'}])]);const out=await h.run(user);assert.equal(out.accounts.length,2)})
test('多个存活米游社账号的角色均返回，凭据始终属于各自账号',async()=>{const h=rolesHarness([response([role]),response([role2])]);const out=await h.run({mysUsers:{...user.mysUsers,22:{ck:'ltuid_v2=22;cookie_token_v2=fixture'}}});assert.equal(out.accounts.length,2);assert.equal(out.accounts[1].ltuid,'22');assert.match(h.calls[1].init.headers.Cookie,/ltuid_v2=22/)})
test('无CK、stoken-only与国际服跳过，不借用公共CK',async()=>{const h=rolesHarness([]);const out=await h.run({mysUsers:{11:{ck:'account_id=11;stoken=test'},22:{ck:'ltuid=22;cookie_token=fixture',type:'hoyolab'}}});assert.equal(out.accounts.length,0);assert.equal(h.calls.length,0)})
test('CK账号字段冲突时拒绝请求',async()=>{const h=rolesHarness([]);const out=await h.run({mysUsers:{11:{ck:ck+';ltuid_v2=22'}}});assert.equal(out.accounts.length,0);assert.equal(out.errors.length,1);assert.equal(h.calls.length,0)})
test('两个属主声称同一区服角色时不择一签到',async()=>{const h=rolesHarness([response([role]),response([role])]);const out=await h.run({mysUsers:{...user.mysUsers,22:{ck:'account_id=22;cookie_token=fixture'}}});assert.equal(out.accounts.length,0);assert.equal(out.errors.length,1)})
for(const bad of [null,[role,{...role2,game_uid:'invalid'}],[role,{...role2,region:''}]])test('角色列表异常不能留下部分成功 '+JSON.stringify(bad),async()=>{const h=rolesHarness([response(bad)]);const out=await h.run(user);assert.equal(out.accounts.length,0);assert.equal(out.errors.length,1)})
for(const res of [{retcode:-100,message:'登录失效'},new Error('network')])test('角色读取失败保留错误，不冒充没有角色 '+String(res.retcode),async()=>{const h=rolesHarness([res]);const out=await h.run(user);assert.equal(out.accounts.length,0);assert.equal(out.errors.length,1)})
test('无角色及其他游戏不产生崩坏3任务',async()=>{const h=rolesHarness([response([{...role,game_biz:'bh3_global'}])]);const out=await h.run(user);assert.equal(out.accounts.length,0);assert.equal(out.errors.length,0)})
test('全量自动发现两个角色，按区服去重而非UID去重',async()=>{const h=rolesHarness([response([role,role,role2,{...role,region:'ios01'}])],true);const out=await h.run(user);assert.equal(out.games.bh3.length,3);assert.equal(out.games.bh3[1].regionName,role2.region_name)})
function client(responses,{fp=true,solve=false}={}) {
 const calls=[],solves=[]
 const ctx={console,AbortSignal,Map,setTimeout:fn=>{fn();return 0},md5:s=>crypto.createHash('md5').update(String(s)).digest('hex'),
 config:()=>({auto_verify_addr:'https://solver.invalid'}),captchaTip:()=> '需要验证',getServer:()=>{throw Error('不得猜崩坏3区服')},
 LiteMysApi:class{constructor(uid){this.device='stable-'+uid}async getData(){return {data:{device_fp:fp?'real-fp':''}}}},
 solveByLocalService:async o=>{solves.push(o);if(solve)o.challengeOut.challenge='verified';return solve},retrySignCookie:async r=>r,
 fetch:async(url,init)=>{calls.push({url,init});const r=responses.shift();if(r instanceof Error)throw r;return {json:async()=>r}}}
 vm.createContext(ctx);vm.runInContext(strip(read('utils/signClient.js')).replace("await import('./signCookieLifecycle.js')",'({retrySignCookie})')+';globalThis.run=signOne',ctx)
 return {calls,solves,run:(opts={})=>ctx.run(role.game_uid,ck,'bh3',{region:role.region,bindingUid:'1001',...opts})}
}
const info = signed=>({retcode:0,data:{is_sign:signed,total_sign_day:16}})
test('崩坏3请求使用当前活动及官方bh3路径，成功必须回读确认',async()=>{const h=client([info(false),{retcode:0,data:{is_risk:false}},info(true)]);const r=await h.run();assert.equal(r.code,'ok');assert.equal(h.calls.length,3);assert.match(h.calls[0].url,/event\/luna\/bh3\/info\?act_id=e202306201626331/);const req=h.calls[1];assert.match(req.url,/event\/luna\/bh3\/sign$/);assert.equal(req.init.headers['x-rpc-signgame'],'bh3');assert.equal(req.init.headers['x-rpc-device_id'],'stable-1001');assert.match(req.init.headers.Referer,/signin\/bh3/);const b=JSON.parse(req.init.body);assert.equal(b.uid,role.game_uid);assert.equal(b.region,role.region)})
test('已签角色只查状态不发送POST',async()=>{const h=client([info(true)]);assert.equal((await h.run()).code,'already');assert.equal(h.calls.length,1)})
test('成功响应但复查未签不能记成功',async()=>{const h=client([info(false),{retcode:0},info(false)]);assert.equal((await h.run()).code,'fail')})
test('没有官方区服或真实指纹时拒绝猜测及提交',async()=>{const h=client([]);assert.equal((await h.run({region:''})).code,'fail');assert.equal(h.calls.length,0);const f=client([],{fp:false});assert.equal((await f.run()).code,'fail');assert.equal(f.calls.length,0)})
test('维护状态明确反馈且不POST',async()=>{const h=client([{retcode:-500007}]);const out=await h.run();assert.equal(out.code,'maintenance');assert.match(out.msg,/维护/);assert.equal(h.calls.length,1)})
test('网络超时不盲目重发POST',async()=>{const h=client([info(false),new Error('timeout')]);assert.equal((await h.run()).code,'fail');assert.equal(h.calls.filter(x=>x.init.method==='POST').length,1)})
test('验证码沿用同账号设备与bh3游戏标识，通过后确认最终状态',async()=>{const h=client([info(false),{retcode:1034},{retcode:0},info(true)],{solve:true});assert.equal((await h.run()).code,'ok');assert.equal(h.solves[0].game,'bh3');assert.equal(h.solves[0].device,'stable-1001');assert.equal(h.calls[2].init.headers['x-rpc-challenge'],'verified')})
test('retcode0但风控未解决不得假报成功',async()=>{const h=client([info(false),{retcode:0,data:{is_risk:true}}]);assert.equal((await h.run()).code,'captcha');assert.equal(h.solves.length,1)})

test('全部签到指令均有模块开关防护，新增崩坏3不得漏守卫',()=>{
 const app=read('apps/autoSign.js'), guards=app.slice(app.indexOf("guardModule(autoSign"))
 for(const m of app.matchAll(/fnc: '(\w+)'/g))assert.ok(guards.includes("'"+m[1]+"'"),m[1])
})
