import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source=fs.readFileSync(new URL('../modules/shared_stamina/files/utils/staminaService.js',import.meta.url),'utf8')
function methods(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start))).replaceAll('import.meta.url',JSON.stringify(import.meta.url))}
function harness(style='portrait') {
 const seen=[],rendered=[],map=new WeakMap(),segment={image:file=>({type:'image',file})}
 const bind=(image,originals)=>{if(image)map.set(image,originals.filter(Boolean).map(v=>typeof v==='string'?v:v.id));return image}
 const context={Buffer,URL,segment,fs:{readFileSync:()=>''},pluginDir:'.',config:()=>({tl_card_style:style,tl_cards_per_msg:3}),captureStaminaPortrait:portrait=>({id:portrait,file:'snapshot-'+portrait,dataUrl:'data-'+portrait}),bindStaminaPortraits:bind,staminaImage:image=>bind(segment.image(image),(map.get(image)||[])),getPortraitPalette:async()=>({}),toDataUrl:portrait=>'data-'+portrait,toDataUrlTrim:async portrait=>'trimmed-'+portrait,widgetActLimit:()=>2,getShowUid:async()=>true,getImageFormat:()=> 'png',roundCorners:async b=>Buffer.concat([b,Buffer.from('round')]),renderTpl:async(e,options)=>{rendered.push(options);return Buffer.from('render-'+rendered.length)},replyQuote:async(e,message)=>seen.push(message),replySegments:async(e,segments)=>seen.push(segments),common:{makeForwardMsg(){}},quoteEnabled:()=>true}
 vm.createContext(context)
 vm.runInContext('class Service {'+methods('  async renderPortraitFlow(', '  /**')+methods('  async renderPortraitImage(', '  async hideUidIfNeeded(')+'};globalThis.App=Service',context)
 const service=new context.App();service.buildStaminaData=async(game,item)=>({portrait:game+'-'+item.uid,bars:[],acts:[]})
 return {service,map,seen,rendered}
}
for(const style of ['portrait','widget'])test(style+'真实渲染方法逐UID捕获原图，回复沿用当次而不重新随机',async()=>{
 const h=harness(style),e={user_id:'owner',reply:async()=>{throw Error('不应回退错误')}}
 await h.service.renderPortraitFlow(e,{isGenshin:true,resultData:{gs_data:{uid:'123'}},displayInfo:{qq:'owner',qqname:'name'}})
 assert.equal(h.rendered.length,1);assert.equal(h.seen.length,1)
 assert.deepEqual([...h.map.get(h.seen[0])],['gs-123'])
 const used=h.rendered[0].data.ds[0].portrait
 assert.equal(used,style==='widget'?'trimmed-snapshot-gs-123':'data-gs-123')
})
for(const name of ['renderPortraitCard','renderWidgetCard'])test(name+'推送单图保留完整原图元数据',async()=>{
 const h=harness(),seg=await h.service[name]({},'sr',{uid:'456'},{qq:'owner'})
 assert.deepEqual([...h.map.get(seg)],['sr-456'])
})
test('质变仪/洞天宝钱提醒圆角处理后仍关联原立绘',async()=>{
 for(const type of ['transformer','homeCoin']) {
  // 提醒方法使用正式选图调用，夹具只替换素材来源。
  const original=source.slice(source.indexOf('  async renderRemindCard('),source.indexOf('  async hideUidIfNeeded(')).replaceAll('import.meta.url',JSON.stringify(import.meta.url))
  // 复用同一上下文能力通过单独测试正常渲染路径。
  const map=new WeakMap(),bind=(obj,ids)=>{if(obj)map.set(obj,ids.filter(Boolean).map(p=>typeof p==='string'?p:p.id));return obj}
  const ctx={Buffer,URL,pluginDir:'.',fs:{readFileSync:()=>''},pickCharacterPortrait:()=> 'gs-picture',captureStaminaPortrait:p=>({id:p,file:'snapshot'}),getShowUid:async()=>true,toDataUrlTrim:async p=>'trimmed-'+p,renderTpl:async()=>Buffer.from('rendered'),roundCorners:async()=>Buffer.from('rounded'),getImageFormat:()=> 'png',bindStaminaPortraits:bind,staminaImage:b=>bind({type:'image',file:b},map.get(b)||[])}
  vm.createContext(ctx);vm.runInContext('class Service {'+original+'};globalThis.App=Service',ctx)
  const seg=await new ctx.App().renderRemindCard({},{type,item:{uid:'123'},displayInfo:{qq:'owner'}})
  assert.deepEqual([...map.get(seg)],['gs-picture']);assert.equal(seg.file.toString(),'rounded')
 }
})
