import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const source=fs.readFileSync(path.join(root,'modules/shared_account/files/utils/mysVerify.js'),'utf8').replace(/^import .*$/gm,'').replace(/^export default .*$/gm,'').replace(/^export /gm,'')
function harness({mode='geetest',responses=[],settings={},fetcher}={}){
 const calls=[],logs=[]
 const cfg={auto_verify_addr:'https://solver.invalid/solve',auto_verify_token:'test-token',auto_verify_mode:mode,...settings}
 const ctx={console,URL,AbortSignal,crypto,config:()=>cfg,
  solverSettings:(c,addr=c.auto_verify_addr,overrides={})=>({address:addr,mode:overrides.mode||c.auto_verify_mode,token:overrides.token??c.auto_verify_token,tokenType:overrides.tokenType||c.auto_verify_token_type||'bearer'}),
  isGeetestSolver:s=>s.mode==='geetest',solverRequest:(s,body,method='POST')=>({url:s.address,options:{method,headers:{Authorization:'Bearer '+s.token},...(method==='GET'?{}:{body:JSON.stringify(body)})}}),
  logger:{mark:s=>logs.push(s),error:s=>logs.push(s)},
  fetch:async(url,options)=>{calls.push({url,options});if(fetcher)return fetcher(url,options);const value=responses.shift();if(value instanceof Error)throw value;return {ok:true,json:async()=>value}},
 }
 vm.createContext(ctx);vm.runInContext(source+';globalThis.api={solveByLocalService,solveBatchByLocalService}',ctx)
 return {...ctx.api,calls,logs,run:(extra={})=>ctx.api.solveByLocalService({cookie:'private-cookie',device:{id:'same-device',fp:'same-fp'},game:'sr',...extra})}
}
const created={retcode:0,data:{gt:'test-gt',challenge:'old-challenge'}}
const solved={msg:'',data:{result:'ok',validate:'valid',challenge:'new-challenge',seccode:'valid|jordan'}}
const verified={retcode:0,data:{challenge:'official-challenge'}}
test('极验参数服务全链路回交官方，外部不含Cookie，官方不含服务token',async()=>{const h=harness({responses:[created,solved,verified]}),out={};assert.equal(await h.run({challengeOut:out}),true);assert.equal(out.challenge,'official-challenge');assert.equal(h.calls.length,3);const remote=h.calls[1];assert.equal(JSON.parse(remote.options.body).cookie,undefined);assert.equal(remote.options.headers.Cookie,undefined);assert.equal(JSON.parse(remote.options.body).gt,'test-gt');for(const c of [h.calls[0],h.calls[2]]){assert.equal(c.options.headers.Authorization,undefined);assert.equal(c.options.headers.Cookie,'private-cookie');assert.equal(c.options.headers['x-rpc-device_id'],'same-device');assert.equal(c.options.headers['x-rpc-device_fp'],'same-fp');assert.equal(c.options.headers['x-rpc-challenge_game'],'6')}assert.notEqual(h.calls[0].options.headers.DS,h.calls[2].options.headers.DS)})
for (const [game,id,gids] of [['gs',undefined,'2'],['sr','6','2'],['zzz','8','2'],['bh3','1','1'],['hyg','10','10']]) test('各游戏申请验证身份 '+game,async()=>{const h=harness({responses:[created,solved,verified]});assert.equal(await h.run({game}),true);assert.equal(h.calls[0].options.headers['x-rpc-challenge_game'],id);assert.match(h.calls[0].url,new RegExp('gids='+gids+'&'));assert.match(h.calls[2].url,/wapi\/verifyVerfication$/)})
test('App端接口成对使用且clientType不丢',async()=>{const h=harness({responses:[created,solved,verified]});assert.equal(await h.run({clientType:'2'}),true);assert.match(h.calls[0].url,/misc\/api\/createVerification\?is_high=false$/);assert.match(h.calls[2].url,/misc\/api\/verifyVerification$/);assert.equal(h.calls[2].options.headers['x-rpc-client_type'],'2')})
test('已有原始极验参数不重新申请',async()=>{const h=harness({responses:[solved,verified]});assert.equal(await h.run({captcha:{gt_result:{gt:'original',challenge:'original-challenge'}}}),true);assert.equal(h.calls.length,2);assert.equal(JSON.parse(h.calls[0].options.body).gt,'original')})
test('官方回交失败不能报成功',async()=>{const h=harness({responses:[created,solved,{retcode:1034}]});assert.equal(await h.run(),false)})
test('申请失败不访问解码服务',async()=>{const h=harness({responses:[{retcode:-100}]});assert.equal(await h.run(),false);assert.equal(h.calls.length,1)})
test('仅result=ok缺少validate不能误报成功',async()=>{const h=harness({responses:[created,{data:{result:'ok'}}]});assert.equal(await h.run(),false);assert.equal(h.calls.length,2)})
test('极验v4白名单回填，外部仅收到captcha_id及risk_type',async()=>{const h=harness({responses:[{data:{lot_number:'lot',captcha_output:'output',pass_token:'pass',gen_time:123}}]}),out={};assert.equal(await h.run({captcha:{geetest_v4:{captcha_id:'id',risk_type:'slide'},cookie:'do-not-send'},challengeOut:out}),true);assert.equal(out.headers['x-rpc-lot_number'],'lot');assert.equal(out.headers.Cookie,undefined);assert.equal(h.calls.length,1);assert.deepEqual(JSON.parse(h.calls[0].options.body),{captcha_id:'id',risk_type:'slide'})})
test('不完整v4及换行值不能回填成功',async()=>{for(const data of [{lot_number:'only-one'},{lot_number:'bad\r\nHeader:x',captcha_output:'output',pass_token:'pass',gen_time:123}]){const h=harness({responses:[{data}]}),out={challenge:'stale',headers:{Cookie:'stale'}};assert.equal(await h.run({captcha:{geetest_v4:{captcha_id:'id'}},challengeOut:out}),false);assert.equal(out.challenge,undefined);assert.equal(out.headers,undefined)}})
test('旧Cookie服务保留原请求及v4响应',async()=>{const h=harness({mode:'cookie',responses:[{data:{result:'ok',headers:{Cookie:'wrong','x-rpc-lot_number':'lot','x-rpc-captcha_output':'output','x-rpc-pass_token':'pass','x-rpc-gen_time':'123'}}}]}),out={};assert.equal(await h.run({captcha:{gt:'g',challenge:'c',gt_version:'3'},challengeOut:out}),true);assert.equal(JSON.parse(h.calls[0].options.body).cookie,'private-cookie');assert.equal(JSON.parse(h.calls[0].options.body).captcha.gt_version,'3');assert.equal(out.headers.Cookie,undefined)})
test('旧服务批量结果与输入数量严格对齐',async()=>{const h=harness({mode:'cookie',responses:[{data:{results:[{ok:true}]}}]});assert.deepEqual(Array.from(await h.solveBatchByLocalService(['a','b'],'https://solver.invalid/solve','sr')),[true,false]);assert.deepEqual(JSON.parse(h.calls[0].options.body).cookies,['a','b']);assert.equal(JSON.parse(h.calls[0].options.body).game,'sr')})
test('极验参数服务批量保留顺序、隔离账号失败且并发最多4',async()=>{let active=0,max=0;const h=harness({fetcher:async(url,options)=>{if(url.includes('createVerification'))return {ok:true,json:async()=>created};if(url.includes('verifyVerfication'))return {ok:true,json:async()=>({retcode:options.headers.Cookie==='bad'?1034:0,data:{challenge:'verified'}})};active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;return {ok:true,json:async()=>solved}}});assert.deepEqual(Array.from(await h.solveBatchByLocalService(['a','bad','c','d','e'],'https://solver.invalid/solve','zzz')),[true,false,true,true,true]);assert.equal(max,4);assert.equal(h.calls.filter(c=>!c.url.includes('miyoushe')).every(c=>!c.options.body.includes('private-cookie')),true)})
test('网络失败日志不包含token Cookie或原始错误URL',async()=>{const h=harness({responses:[new Error('https://solver.invalid/?token=my-secret private-cookie')]});assert.equal(await h.run(),false);assert.equal(h.logs.join('').includes('my-secret'),false);assert.equal(h.logs.join('').includes('private-cookie'),false)})
test('HTTP鉴权失败不回交米游社',async()=>{const h=harness({fetcher:async url=>url.includes('createVerification')?{ok:true,json:async()=>created}:{ok:false,status:401,json:async()=>({})}});assert.equal(await h.run(),false);assert.equal(h.calls.length,2)})

const invalidCaptchas = [
 ['v3空gt', {gt:'',challenge:'challenge'}],
 ['v3空challenge', {gt:'gt',challenge:''}],
 ['v3空白字段', {gt:'  ',challenge:'\t'}],
 ['v4空captcha_id', {captcha_id:''}],
 ['v4空白captcha_id', {geetest_v4:{captcha_id:'  '}}],
 ['v4嵌套空captcha_id', {gt_result:{v4_info:{captcha_id:''}}}],
]
for (const [name,captcha] of invalidCaptchas) {
 test('空验证码参数重新申请而非直接外发 '+name, async()=>{
  const h=harness({responses:[created,solved,verified]})
  assert.equal(await h.run({captcha}),true)
  assert.equal(h.calls.length,3)
  assert.match(h.calls[0].url,/createVerification/)
  assert.equal(JSON.parse(h.calls[1].options.body).gt,'test-gt')
 })
 test('官方仍返回空验证码参数时禁止请求服务 '+name, async()=>{
  const h=harness({responses:[{retcode:0,data:captcha}]})
  assert.equal(await h.run(),false)
  assert.equal(h.calls.length,1)
  assert.match(h.logs.join(''),new RegExp('验证码参数不完整'))
 })
}
for (const captcha of [
 {data:{gt:'wrapped-gt',challenge:'wrapped-challenge'}},
 {data:{gt_result:{gt:'wrapped-gt',challenge:'wrapped-challenge'}}},
]) test('识别data及gt_result包裹的有效参数 '+JSON.stringify(captcha),async()=>{
 const h=harness({responses:[solved,verified]})
 assert.equal(await h.run({captcha}),true)
 assert.equal(h.calls.length,2)
 assert.equal(JSON.parse(h.calls[0].options.body).gt,'wrapped-gt')
})
test('识别data包裹的v4参数且不外发其它字段',async()=>{
 const h=harness({responses:[{data:{lot_number:'lot',captcha_output:'output',pass_token:'pass',gen_time:123}}]})
 assert.equal(await h.run({captcha:{data:{geetest_v4:{captcha_id:'wrapped-id',risk_type:'slide',cookie:'do-not-send'}}}}),true)
 assert.equal(h.calls.length,1)
 assert.deepEqual(JSON.parse(h.calls[0].options.body),{captcha_id:'wrapped-id',risk_type:'slide'})
})
for(const status of [200,400,500]) test('缺参数响应单独分类且不误报token '+status,async()=>{
 const h=harness({mode:'cookie',fetcher:async()=>({ok:status===200,status,json:async()=>({ok:false,error:'missing gt/challenge or captcha_id my-secret private-cookie https://private.invalid'})})})
 assert.equal(await h.run(),false)
 assert.equal(h.calls.length,1)
 assert.match(h.logs.join(''),/gt\/challenge.*captcha_id/)
 assert.match(h.logs.join(''),new RegExp('过码接口类型'))
 assert.doesNotMatch(h.logs.join(''),/token|my-secret|private-cookie|https:/i)
})
test('参数服务报错后不盲目重试或回交官方',async()=>{
 const h=harness({fetcher:async url=>url.includes('createVerification')?{ok:true,json:async()=>created}:{ok:false,status:500,json:async()=>({error:'missing gt/challenge or captcha_id'})}})
 assert.equal(await h.run(),false)
 assert.equal(h.calls.length,2)
 assert.match(h.logs.join(''),new RegExp('gt/challenge'))
})
test('鉴权失败单独提示token与传递方式',async()=>{
 const h=harness({mode:'cookie',fetcher:async()=>({ok:false,status:401,json:async()=>({message:'invalid token: missing token my-secret'})})})
 assert.equal(await h.run(),false)
 assert.match(h.logs.join(''),new RegExp('鉴权失败'))
 assert.match(h.logs.join(''),new RegExp('传递方式'))
 assert.doesNotMatch(h.logs.join(''),new RegExp('my-secret'))
})
test('非JSON的HTTP500保留状态且不误报token',async()=>{
 const h=harness({mode:'cookie',fetcher:async()=>({ok:false,status:500,json:async()=>{throw new SyntaxError('private-cookie')}})})
 assert.equal(await h.run(),false)
 assert.match(h.logs.join(''),new RegExp('HTTP 500'))
 assert.doesNotMatch(h.logs.join(''),/token|private-cookie/i)
})
test('旧服务批量缺参数与单次统一分类',async()=>{
 const h=harness({mode:'cookie',fetcher:async()=>({ok:false,status:500,json:async()=>({error:'missing gt/challenge or captcha_id'})})})
 assert.deepEqual(Array.from(await h.solveBatchByLocalService(['a','b'],'https://solver.invalid/solve')),[false,false])
 assert.equal(h.calls.length,1)
 assert.match(h.logs.join(''),new RegExp('过码接口类型'))
 assert.doesNotMatch(h.logs.join(''),/token/i)
})
