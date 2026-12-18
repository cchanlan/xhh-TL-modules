import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const source=fs.readFileSync(path.join(root,'modules/solver/files/apps/solverDeploy.js'),'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')
function harness(settings={}){
 const cfg={auto_verify_addr:'https://other.invalid/solve',auto_verify_token:'private-token',...settings},calls=[],writes=[],messages=[]
 const ctx={URL,AbortSignal,console,path,process,guardModule:()=>{},pluginDir:'/isolated',config:()=>cfg,quoteEnabled:()=>true,plugin:class{},promisify:fn=>fn,execFile:()=>assert.fail('不应执行系统命令'),fs:{existsSync:()=>false},patchUserConfig:patch=>writes.push(patch),setTimeout:fn=>fn(),
 isPublicSolverAddr:a=>['https://mys.zvmiy.top/solve','https://geetest.lyln114514.com/solve'].includes(a),solverSettings:c=>({address:c.auto_verify_addr,token:c.auto_verify_token}),solverRequest:(s,_p,method,url)=>({url,options:{method,headers:s.token?{Authorization:'Bearer '+s.token}:{}}}),fetch:async(url,options)=>{calls.push({url,options});return {ok:true}},logger:{mark(){},error(){}},
 }
 vm.createContext(ctx);vm.runInContext(source+';globalThis.api={solverDeploy,patchAutoVerify,isServiceAlive,isLocalSolverAddr}',ctx)
 return {...ctx.api,calls,writes,messages,event:{reply:async value=>messages.push(value)}}
}
test('已填其他远端的部署指令只验活，保留配置且不启动本机服务',async()=>{const h=harness();assert.equal(await new h.solverDeploy().deploy(h.event),true);assert.equal(h.writes.length,0);assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'https://other.invalid/health');assert.equal(h.calls[0].options.headers.Authorization,'Bearer private-token')})
for(const addr of ['https://other.invalid/solve','https://mys.zvmiy.top/solve'])test('状态指令复用带token的健康检测 '+addr,async()=>{const h=harness({auto_verify_addr:addr});assert.equal(await new h.solverDeploy().status(h.event),true);assert.equal(h.calls[0].options.headers.Authorization,'Bearer private-token');assert.equal(h.messages.join('').includes('private-token'),false)})
test('显式探测本地健康不携带远端token',async()=>{const h=harness();assert.equal(await h.isServiceAlive('http://127.0.0.1:8766'),true);assert.equal(h.calls[0].options.headers.Authorization,undefined);assert.equal(h.calls[0].url,'http://127.0.0.1:8766/health')})
for(const addr of ['','http://127.0.0.1:8766/solve','http://[::1]:8766/solve','https://mys.zvmiy.top/solve','https://geetest.lyln114514.com/solve'])test('部署完成切到本地时清空公共token '+addr,()=>{const h=harness({auto_verify_addr:addr});h.patchAutoVerify();assert.equal(h.writes[0].auto_verify_addr,'http://127.0.0.1:8766/solve');assert.equal(h.writes[0].auto_verify_token,'');assert.equal(h.writes[0].auto_verify_mode,'cookie')})
test('写入本地配置不覆盖自填服务',()=>{const h=harness();h.patchAutoVerify();assert.equal(h.writes.length,0)})
