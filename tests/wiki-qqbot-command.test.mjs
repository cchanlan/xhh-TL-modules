import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
for(const [id,name] of [['gs_wiki','gsWiki'],['sr_wiki','srWiki']]){
 const source=fs.readFileSync(new URL(`../modules/${id}/files/apps/${name}.js`,import.meta.url),'utf8')
 const body=source.slice(source.indexOf('  async query(e) {'),source.indexOf('  async lookup(e, command) {'))
 test(`${id}图鉴在解析之前规范化QQBot命令，原事件与别名不变`,async()=>{
  const calls=[],loader={priority:[]},event={msg:'#银\u200b昼\u2060',original_msg:'#银\u200b昼',wikiMode:false},normalized=(e,text=e.msg)=>String(text).replace(/[\u200B-\u200D\u2060\uFEFF]/g,'')
  const app=new Function('qqbotCommandText','parseWikiCommand','withWikiCache','loader','isQQBot','wikiPriority','return ({'+body+'})')(normalized,(...args)=>{calls.push(args);return {query:args[0]}},fn=>fn(),loader,()=>true,host=>host.priority)
  app.lookup=async(e,command)=>{assert.equal(e,event);return command.query}
  assert.equal(await app.query(event),'#银昼');assert.equal(event.msg,'#银\u200b昼\u2060');assert.equal(calls[0][0],'#银昼');assert.equal(calls[0][1],loader.priority)
  if(id==='sr_wiki')assert.equal(calls[0][2],'#银昼')
 })
}
