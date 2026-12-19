import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import crypto from 'node:crypto'
const read = name => fs.readFileSync(new URL('../modules/redeem/files/'+name, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/export /g, '')
const source = read('utils/redeemClient.js')+'\n'+read('apps/redeemCodes.js')+'\n({redeemCode,redeemCodes})'
const SUBS = 'Yunzai:ycdk:auto:subs', SEEN = 'Yunzai:ycdk:auto:seen'
const primary = 'public-operation-hkrpg.mihoyo.com', fallback = 'hkrpg-api.mihoyo.com'
function harness(responses = [], options = {}) {
  let now = 100000, enabled = true, current = true
  const requests = [], waits = [], values = new Map(), hashes = new Map()
  const hash = key => { if (!hashes.has(key)) hashes.set(key, new Map()); return hashes.get(key) }
  const game = options.game || 'sr', biz = {gs:'hk4e_cn',sr:'hkrpg_cn',zzz:'nap_cn'}[game]
  const accounts = options.accounts || [{uid:'100000001',ltuid:'101',ck:'account_id=101;cookie_token=fixture;'}]
  const context = vm.createContext({URLSearchParams,AbortController,crypto,
    Date: class extends Date { static now() { return now } },
    setTimeout(fn, delay) { if (delay !== 20000) { waits.push(delay); now += delay; options.onWait?.(h); queueMicrotask(fn) } return 1 }, clearTimeout() {},
    fetch: async (url, request) => {
      const u = new URL(url)
      if (u.pathname.includes('getUserGameRoles')) return {ok:true,json:async()=>({retcode:0,data:{list:accounts.map(a=>({game_biz:biz,game_uid:a.uid,region:'fixture_region'}))}})}
      requests.push({url:u,request})
      const reply = responses.shift() ?? {retcode:0}
      options.onExchange?.(h)
      if (reply.throw) throw reply.throw
      return {ok:!reply.status || reply.status < 400,status:reply.status || 200,
        headers:{get:name=>reply.headers?.[name] ?? null},
        json:async()=>{ if (reply.jsonError) throw reply.jsonError; return reply.body ?? {retcode:reply.retcode ?? 0,message:'fixture'} },
      }
    },
    plugin:class {constructor(o){Object.assign(this,o)}},Runtime:class {},taskIsCurrent:()=>current,isModuleEnabled:()=>enabled,quoteEnabled:()=>false,
    hasRuntimeBinding:()=>true,cookiePart:(s,k)=>new RegExp('(?:^|;)'+k+'=([^;]+)').exec(s)?.[1]||'',findStokenEntry:()=>null,stokenToCookie:async()=>'',
    logger:{info(){},warn(){},error(){}},redis:{
      get:async key=>values.get(key),set:async(key,value,opts)=>{if(opts?.NX&&values.has(key))return null;values.set(key,value);return 'OK'},
      eval:async(_,{keys,arguments:args})=>{if(values.get(keys[0])===args[0])values.delete(keys[0])},
      hGet:async(key,field)=>hash(key).get(field),hSet:async(key,field,value)=>hash(key).set(field,value),
    },
  })
  const api = vm.runInContext(source,context)
  const key = JSON.stringify(['bot','caller',game]), raw = JSON.stringify({game,qq:'caller',bot:'bot'})
  const h = {api,requests,waits,values,hashes,accounts,game,
    advance:ms=>now+=ms,now:()=>now,disable:()=>enabled=false,cancel:()=>current=false,
    unsubscribe:()=>hash(SUBS).delete(key),loseLock:()=>{for(const k of values.keys())if(k.includes(':lock:'))values.set(k,'another-owner')},
    direct:code=>api.redeemCode(game,{game_uid:'100000001',region:'fixture_region'},'cookie-fixture',code || 'CODEA'),
    exchange:async(codes=['CODEA','CODEB'],subscribe=false)=>{
      if(subscribe)hash(SUBS).set(key,raw)
      return new api.redeemCodes().exchange({e:{user_id:'caller'},game,user:{qq:'caller'},accounts,codes,subscription:subscribe?{key,raw}:null})
    },
  }
  return h
}
for (const game of ['gs','sr','zzz']) test('成功请求保留角色/中文码/请求头，不额外请求 '+game,async()=>{
  const h=harness([],{game}),r=await h.direct('中文CODE')
  assert.equal(r.retcode,0);assert.equal(h.requests.length,1)
  const {url,request}=h.requests[0]
  if(game==='sr')assert.equal(url.host,primary)
  assert.equal(url.searchParams.get('uid'),'100000001');assert.equal(url.searchParams.get('region'),'fixture_region')
  assert.equal(url.searchParams.get('cdkey'),'中文CODE');assert.equal(request.headers.Cookie,'cookie-fixture')
  assert.ok(request.headers['User-Agent']);assert.equal(request.redirect,'error');assert.ok(request.signal)
})
for (const retcode of [-2003,-2017,-2001,-1033,-1035,-100,-2016,999]) test('业务结果不触发备用重兑 '+retcode,async()=>{
  const h=harness([{retcode}]),r=await h.direct();assert.equal(r.retcode,retcode);assert.equal(h.requests.length,1)
})
test('429不切换备用域名，按游戏共享冷却，到期后才恢复主网关',async()=>{
  const h=harness([{status:429}]);await assert.rejects(h.direct(),/HTTP 429/);await assert.rejects(h.direct('CODEB'),/HTTP 429/);h.advance(59000);await assert.rejects(h.direct('CODEC'),/HTTP 429/);h.advance(1001);await h.direct('CODED')
  assert.deepEqual(h.requests.map(x=>x.url.host),[primary,primary])
})
test('Retry-After秒数决定游戏级冷却，不向备用域名试探',async()=>{
  const h=harness([{status:429,headers:{'retry-after':'120'}}]);await assert.rejects(h.direct(),/HTTP 429/);h.advance(61000);await assert.rejects(h.direct(),/HTTP 429/);h.advance(60000);await h.direct()
  assert.deepEqual(h.requests.map(x=>x.url.host),[primary,primary])
})
test('Retry-After支持HTTP日期并阻止其他兑换码请求',async()=>{
  const h=harness([])
  const date=new Date(h.now()+90000).toUTCString()
  const f=harness([{status:429,headers:{'retry-after':date}}]);await assert.rejects(f.direct(),/HTTP 429/);f.advance(61000);await assert.rejects(f.direct('CODEB'),/HTTP 429/);f.advance(30000);await f.direct()
  assert.deepEqual(f.requests.map(x=>x.url.host),[primary,primary])
})
for(const value of ['invalid','0','-1'])test('无效Retry-After按60秒游戏级冷却兜底 '+value,async()=>{
  const h=harness([{status:429,headers:{'retry-after':value}}]);await assert.rejects(h.direct(),/HTTP 429/);h.advance(59000);await assert.rejects(h.direct(),/HTTP 429/);h.advance(1001);await h.direct()
  assert.deepEqual(h.requests.map(x=>x.url.host),[primary,primary])
})
for(const reply of [{status:503},{jsonError:new SyntaxError('not json')},{throw:new Error('connection reset')},{throw:Object.assign(new Error('abort'),{name:'AbortError'})},{body:{message:'missing retcode'}},{body:[]}])test('非业务异常切换备用 '+JSON.stringify(reply),async()=>{
  const h=harness([reply]);assert.equal((await h.direct()).retcode,0);assert.deepEqual(h.requests.map(x=>x.url.host),[primary,fallback])
})
test('全部网关限流时明确原因，冷却期间不再发请求',async()=>{
  const h=harness([{status:429},{status:429}]);await assert.rejects(h.direct(),e=>e.code==='REDEEM_GATEWAY'&&/HTTP 429/.test(e.message))
  await assert.rejects(h.direct(),/HTTP 429/);assert.equal(h.requests.length,1)
})
test('429立即熔断，不请求备用并保留限流原因',async()=>{
  const h=harness([{status:429},{jsonError:new SyntaxError('not json')}]);await assert.rejects(h.direct(),/HTTP 429/);assert.deepEqual(h.requests.map(x=>x.url.host),[primary])
})
for(const [reply,message] of [[{status:503},/HTTP 503/],[{jsonError:new SyntaxError('not json')},/返回异常/],[{throw:new Error('reset')},/连接失败/],[{throw:Object.assign(new Error('abort'),{name:'AbortError'})},/超时/]])test('所有网关故障提示分类 '+message,async()=>{
  const h=harness([reply,reply]);await assert.rejects(h.direct(),e=>e.code==='REDEEM_GATEWAY'&&message.test(e.message))
})
test('全网关故障暂停整批全部账号，不消耗业务次数并释放锁',async()=>{
  const accounts=[{uid:'100000001',ltuid:'101',ck:'account_id=101;cookie_token=fixture;'},{uid:'100000002',ltuid:'101',ck:'account_id=101;cookie_token=fixture;'}]
  const h=harness([{status:429},{status:429}],{accounts});const lines=await h.exchange()
  assert.equal(h.requests.length,1);assert.equal(lines.length,1);assert.match(lines[0],/HTTP 429.*本批兑换已暂停/)
  assert.equal([...h.values.keys()].filter(k=>k.endsWith(':CODEA')||k.endsWith(':CODEB')).length,0)
  assert.equal([...h.values.keys()].some(k=>k.includes(':lock:')),false)
})
test('瞬时网络失败不累计三次上限，后续自动轮询仍可成功',async()=>{
  const h=harness([{throw:new Error('reset')},{throw:new Error('reset')},{retcode:0}]);await h.exchange(['CODEA'],true);await h.exchange(['CODEA'],true)
  assert.equal(h.requests.length,3);const state=JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`))
  assert.equal(state.done,true);assert.equal(state.attempts,1)
})
test('旧版纯网络失败耗尽次数可恢复，已成功和业务失败上限保持',async()=>{
  const h=harness();h.values.set(`${SEEN}:sr:100000001:CODEA`,JSON.stringify({done:false,attempts:3,retcode:null}))
  h.values.set(`${SEEN}:sr:100000001:CODEB`,JSON.stringify({done:true,attempts:1,retcode:0}))
  h.values.set(`${SEEN}:sr:100000001:CODEC`,JSON.stringify({done:false,attempts:3,retcode:999}))
  await h.exchange(['CODEA','CODEB','CODEC'],true)
  assert.deepEqual(h.requests.map(x=>x.url.searchParams.get('cdkey')),['CODEA'])
  assert.equal(JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`)).attempts,1)
})
test('冷却一次后成功继续后续码，重试只计一轮业务尝试',async()=>{
  const h=harness([{retcode:-2016},{retcode:0},{retcode:0}]);const lines=await h.exchange()
  assert.deepEqual(h.requests.map(x=>x.url.searchParams.get('cdkey')),['CODEA','CODEA','CODEB']);assert.deepEqual(h.waits,[6500,6500]);assert.equal(lines.length,2)
  assert.equal(JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`)).attempts,1)
})
test('冷却重试后仍冷却只请求两次，剩余码不执行',async()=>{
  const h=harness([{retcode:-2016},{retcode:-2016}]);const lines=await h.exchange()
  assert.equal(h.requests.length,2);assert.equal(lines.length,1);assert.match(lines[0],/兑换冷却中/)
})
for(const [name,action] of [['取消订阅',h=>h.unsubscribe()],['任务代数失效',h=>h.cancel()],['关闭模块',h=>h.disable()],['锁失效',h=>h.loseLock()]])test('冷却等待期间'+name+'停止重试',async()=>{
  const h=harness([{retcode:-2016}],{onWait:action});await h.exchange(['CODEA','CODEB'],true);assert.equal(h.requests.length,1)
  if(name==='锁失效')assert.equal([...h.values.values()].includes('another-owner'),true)
})
