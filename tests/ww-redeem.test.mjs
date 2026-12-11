import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {fileURLToPath, pathToFileURL} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const source=path.join(root,'modules/ww_redeem/files')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'xhh-ww-tests-'))
const plugin=path.join(temp,'plugins/xhh-TL')
fs.mkdirSync(path.join(plugin,'utils'),{recursive:true})
fs.writeFileSync(path.join(plugin,'package.json'),'{"type":"module"}')
fs.copyFileSync(path.join(source,'utils/wavesRedeemClient.js'),path.join(plugin,'utils/wavesRedeemClient.js'))
const client=await import(pathToFileURL(path.join(plugin,'utils/wavesRedeemClient.js')))
test.after(()=>{fs.rmSync(temp,{recursive:true})})

test('accept one code and whitespace batches, deduplicate, enforce limits',()=>{
 assert.deepEqual(client.parseCodes('ww使用兑换码 A'),['A'])
 assert.deepEqual(client.parseCodes('ww使用兑换码 1 2\n3 2'),['1','2','3'])
 assert.deepEqual(client.parseCodes('ww使用兑换码'),[])
 assert.throws(()=>client.parseCodes('ww使用兑换码 A;B'),/空格或换行/)
 assert.throws(()=>client.parseCodes('ww使用兑换码 '+Array.from({length:21},(_,i)=>`A${i}`).join(' ')),/最多兑换20/)
})
test('all command names have exact intended boundaries',()=>{
 assert.ok(new RegExp(client.COMMAND).test('ww使用兑换码 A'))
 assert.ok(!new RegExp(client.COMMAND).test('ww使用兑换码查询'))
 for(const value of ['ww验证123456','ww验证 123456','ww验证码123456','ww验证码 123456'])assert.ok(new RegExp(client.VERIFY).test(value))
 assert.ok(!new RegExp(client.VERIFY).test('ww验证12345'))
 assert.ok(new RegExp(client.HISTORY).test('ww兑换记录'))
})
async function readAccount({bound='100000001',rows=[],owner='11',cfg={}}) {
 const accountSource=fs.readFileSync(path.join(source,'utils/wavesRedeemAccount.js'),'utf8')
 const database=path.join(temp,'GsData.db');fs.writeFileSync(database,'test')
 const calls=[]
 const db={async all(sql,args){calls.push({sql,args});if(sql.includes('wavesbind'))return bound?[{uid:bound}]:[];if(sql.startsWith('PRAGMA'))return ['id','is_login','last_used_time','status'].map(name=>({name}));return rows}}
 const name='__ww_account_test_'+crypto.randomUUID().replaceAll('-','')
 globalThis[name]={db,paths:[database],cfg,selected:null}
 const text=accountSource.replace("import { config, resolveConfiguredPaths, DEFAULT_GSUID_DB_CANDIDATES } from './pluginConfig.js'",`const config=()=>globalThis.${name}.cfg; const DEFAULT_GSUID_DB_CANDIDATES=[]; const resolveConfiguredPaths=(value)=>{globalThis.${name}.selected=value;return globalThis.${name}.paths}`)
  .replace("import { withReadonlyDb, getSqliteDriver, sqliteUnavailableMessage } from './sqlite.js'",`const withReadonlyDb=(_,fn)=>fn(globalThis.${name}.db); const getSqliteDriver=async()=>true; const sqliteUnavailableMessage=()=>''`)
 try {const mod=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));return {account:await mod.getWavesRedeemAccount(owner),calls,selected:globalThis[name].selected}}
 finally {delete globalThis[name]}
}
test('account reader queries only the sender and current bound UID',async()=>{
 const {account,calls}=await readAccount({rows:[{uid:'100000001',cookie:'private-token',did:'did',status:''}]})
 assert.equal(account.uid,'100000001');assert.equal(account.token,'private-token')
 const query=calls.find(row=>row.sql.includes('FROM wavesuser'))
 assert.deepEqual(query.args,['11','100000001'])
 assert.ok(query.sql.includes('user_id = ? AND uid = ?'))
})
test('missing current UID credential does not fall back to another UID',async()=>{
 await assert.rejects(readAccount({rows:[]}),/没有有效 Token/)
 await assert.rejects(readAccount({rows:[{uid:'100000001',cookie:'invalid',did:'did',status:'无效'}]}),/没有有效 Token/)
 await assert.rejects(readAccount({bound:'500000001'}),/国服官服/)
 await assert.rejects(readAccount({bound:''}),/xw登录/)
})
test('verification requires matching unexpired owner and current UID',async()=>{
 await assert.rejects(client.performWavesRedemption('11',{uid:'100000001'},'verify',[],'123456'),/当前没有该账号/)
 const store=path.resolve(plugin,'../..','data/ww-redeem');fs.mkdirSync(store,{recursive:true})
 const pending=path.join(store,'pending-'+crypto.createHash('sha256').update('11').digest('hex')+'.json')
 fs.writeFileSync(pending,JSON.stringify({owner:'11',uid:'100000001',expiresAt:Date.now()+10000}))
 assert.equal(client.readPending('12'),null)
 await assert.rejects(client.performWavesRedemption('11',{uid:'100000002'},'verify',[],'123456'),/当前没有该账号/)
 fs.writeFileSync(pending,JSON.stringify({owner:'11',uid:'100000001',expiresAt:Date.now()-1}));assert.equal(client.readPending('11'),null)
})
test('same UID cannot run twice; releasing a lock cannot delete a new owner lock',async()=>{
 const locks=new Map();globalThis.redis={async set(k,v){if(locks.has(k))return null;locks.set(k,v);return 'OK'},async eval(_,o){if(locks.get(o.keys[0])===o.arguments[0])locks.delete(o.keys[0]);return 1}}
 await client.accountLock('100000001',async()=>{await assert.rejects(client.accountLock('100000001',async()=>{}),/正在兑换/);await client.accountLock('100000002',async()=>{})})
 assert.equal(locks.size,0)
})
test('binary bridge checks file hash, keeps tokens off argv and hides windows',async()=>{
 const runtime=path.join(plugin,'resources/ww_redeem/bin');fs.mkdirSync(runtime,{recursive:true});const file=path.join(runtime,'fake-core');fs.writeFileSync(file,'fake-core')
 const sha256=crypto.createHash('sha256').update('fake-core').digest('hex')
 fs.writeFileSync(path.join(runtime,'manifest.json'),JSON.stringify({platforms:{[`${process.platform}-${process.arch}`]:{file:'fake-core',sha256}}}))
 const events=await client.runWavesCore({action:'probe',auth:{token:'private-token'}},{spawnImpl(binary,args,options){
  assert.equal(binary,file);assert.deepEqual(args,[]);assert.equal(options.shell,false);assert.equal(options.windowsHide,true)
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>child.emit('close',1)
  let input='';child.stdin.on('data',v=>input+=v);child.stdin.on('finish',()=>{assert.equal(JSON.parse(input).auth.token,'private-token');child.stdout.write(JSON.stringify({event:'ready'})+'\n');queueMicrotask(()=>child.emit('close',0))});return child
 }})
 assert.equal(events[0].event,'ready')
 fs.writeFileSync(file,'tampered');await assert.rejects(client.runWavesCore({action:'probe'}),/文件校验失败/)
})
test('public text files contain no protocol service hosts or private key material',()=>{
 const files=['apps/wavesRedeem.js','utils/wavesRedeemClient.js','utils/wavesRedeemAccount.js']
 for(const file of files){const text=fs.readFileSync(path.join(source,file),'utf8');assert.doesNotMatch(text,/sdkapi\.|api\.kurobbs|aki-game\.com|BEGIN.*PRIVATE KEY|KR_AppSecret|9403821/)}
})

test('redeem database path inherits the Guoba gsuid_core field unless explicitly overridden',async()=>{
 const rows=[{uid:'100000001',cookie:'private-token',did:'did'}]
 const inherited=await readAccount({rows,cfg:{waves_redeem_gsuid_db:'',waves_tl_gsuid_db:'/shared/Guoba/GsData.db'}})
 assert.equal(inherited.selected,'/shared/Guoba/GsData.db')
 assert.ok(inherited.account.databasePath.endsWith('GsData.db'))
 const override=await readAccount({rows,cfg:{waves_redeem_gsuid_db:'/redeem/GsData.db',waves_tl_gsuid_db:'/shared/Guoba/GsData.db'}})
 assert.equal(override.selected,'/redeem/GsData.db')
})
const codeSource=await import(pathToFileURL(path.join(source,'utils/wavesRedeemCodes.js')))
test('automatic codes use the same provider, skip failed/MINGCHAO/expired rows, and deduplicate',async()=>{
 const now=new Date('2026-12-12T10:00:00+08:00');let requested=''
 const rows=[{order:'FIRST'},{order:'SECOND'},{order:'FIRST'},{order:'BAD',is_fail:'1'},{order:'MINGCHAO'},{order:'OLD',label:'12月11日24点过期'},{order:'FUTURE',label:'12月12日24点过期'}]
 const codes=await codeSource.getCurrentWavesCodes({now,fetchImpl:async url=>{requested=url;return{ok:true,text:async()=>`var codeData = ${JSON.stringify(rows)};`}}})
 assert.match(requested,/newsimg\.5054399\.com\/comm\/mlcxqcommon\/static\/wap\/js\/data_102\.js/)
 assert.deepEqual(codes,['FIRST','SECOND','FUTURE'])
 assert.equal(codeSource.isWavesCodeExpired('1月1日24点',new Date('2026-12-31T10:00:00+08:00')),false)
 assert.equal(codeSource.isWavesCodeExpired('12月31日24点',new Date('2027-01-01T10:00:00+08:00')),true)
 await assert.rejects(codeSource.getCurrentWavesCodes({fetchImpl:async()=>{throw Error('offline')}}),/获取当前鸣潮兑换码失败/)
})
test('bare command fetches the current code list and submits one batch; explicit codes skip fetching',async()=>{
 const key='__ww_handler_'+crypto.randomUUID().replaceAll('-','')
 globalThis[key]={fetched:0,jobs:[],replies:[]}
 const app=fs.readFileSync(path.join(source,'apps/wavesRedeem.js'),'utf8').replace(/^import .*$/gm,'').replace('export class wavesRedeem','class wavesRedeem')
 const injected=`const state=globalThis.${key};class plugin{};const isModuleEnabled=()=>true;const getWavesRedeemAccount=async()=>({uid:'100000001',databasePath:'db'});const getCurrentWavesCodes=async()=>{state.fetched++;return ['FIRST','SECOND']};const parseCodes=${client.parseCodes.toString()};${app};globalThis.${key}.instance=new wavesRedeem();`
 // Methods can be called on the prototype without invoking the framework constructor.
 const safe=injected.replace(`globalThis.${key}.instance=new wavesRedeem();`,`globalThis.${key}.instance=Object.create(wavesRedeem.prototype);`)
 try{
  await import('data:text/javascript;base64,'+Buffer.from(safe).toString('base64'))
  const state=globalThis[key];state.instance.execute=async(_e,_account,_action,codes)=>{state.jobs.push(codes);return true}
  const event=msg=>({msg,user_id:'11',reply:async text=>{state.replies.push(text);return true}})
  assert.equal(await state.instance.redeem(event('ww使用兑换码')),true)
  assert.equal(state.fetched,1);assert.deepEqual(state.jobs,[['FIRST','SECOND']])
  await state.instance.redeem(event('ww使用兑换码 MANUAL'))
  assert.equal(state.fetched,1);assert.deepEqual(state.jobs[1],['MANUAL'])
 }finally{delete globalThis[key]}
})
