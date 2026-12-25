import path from 'node:path'
import fs from 'node:fs'
import { isGroupMessage, privateSender, deliverPrivate } from './coinShopDelivery.js'
import { ShopStore, ShopError } from './coinShopStore.js'
import { ShopAccounts } from './coinShopAccounts.js'
import { ShopClient } from './coinShopClient.js'
import { ShopService } from './coinShopService.js'
import { shopHandler, shopBaseUrl, eliaShopHandler, SHOP_PATH } from './coinShopWeb.js'
import { config, pluginDir } from './pluginConfig.js'
import { isModuleEnabled } from './modules.js'
const KEY=Symbol.for('xhh-TL.coin-shop.runtime.v1')
const holder=globalThis[KEY]||(globalThis[KEY]={service:null,handler:null,middleware:null,app:null})
function routeStack(app){try{return app?._router?.stack||app?.router?.stack}catch{return null}}
function eliaState(){return holder.elia||(holder.elia={ctx:null,disposers:[],handler:null})}
function eliaMounted(){const state=eliaState();if(!state.handler||!eliaTable)return false;return Array.isArray(eliaTable.routes)&&eliaTable.routes.some(route=>route.handler===state.handler)}
function mounted(){if(eliaMounted())return true;const stack=routeStack(holder.app);return Array.isArray(stack)&&stack.some(layer=>layer.handle===holder.middleware)}
// Elia 没有 Bot.express，但内核自带路由表（lib/web/router.js）与按需启动的 Web 服务。
// 这里只在非 express 宿主上尝试导入，不影响 JiuLi/TRSS。不用 ctx.route 是因为它会把路径
// 强制挂到 /plugin/<插件名>/，会改变 /xhh-shop 的 cookie Path、已有商城链接和公网地址配置。
let eliaTable=null, eliaServer=null
if(!globalThis.Bot?.express){
  try{eliaTable=(await import('../../../lib/web/router.js')).default}catch{}
  try{eliaServer=(await import('../../../lib/web/server.js')).default}catch{}
}
async function notify(plan){
  const send=privateSender({self_id:plan.bot,user_id:plan.user})
  if(!send)throw new ShopError('当前协议不支持私聊通知。')
  const sent=await deliverPrivate(send,`米游币商城 · ${plan.name}\n${plan.message}\n米游币：${plan.price} · 尝试：${plan.attempts}\n发送 #米游币商城 查看完整记录。`)
  if(sent!=='sent')throw new ShopError('通知未送达。')
}
function ensureService(){
  if(holder.service)return holder.service
  const store=new ShopStore(path.join(pluginDir,'data','coin-shop','state.json'))
  holder.service=new ShopService({store,accounts:new ShopAccounts(),client:new ShopClient(),enabled:()=>isModuleEnabled('coin_shop')&&mounted()&&fs.existsSync(path.join(pluginDir,'apps','coinShop.js')),settings:config,notify})
  holder.handler=shopHandler({service:holder.service,store,assets:path.join(pluginDir,'resources','coin_shop'),settings:config})
  return holder.service
}
export function startShop(ctx){
  const app=globalThis.Bot?.express
  if(app&&typeof app.use==='function'){
    ensureService()
    const stack=routeStack(app)
    const present=Array.isArray(stack)&&stack.some(layer=>layer.handle===holder.middleware)
    if(!present){
      if(Array.isArray(app.public)&&!app.public.includes(SHOP_PATH))app.public.push(SHOP_PATH)
      else if(!Array.isArray(app.public)&&Array.isArray(app.skip_auth)&&!app.skip_auth.includes(SHOP_PATH+'/'))app.skip_auth.push(SHOP_PATH+'/')
      if(Array.isArray(app.quiet)&&!app.quiet.includes(SHOP_PATH+'/'))app.quiet.push(SHOP_PATH+'/')
      holder.middleware=(req,res)=>holder.handler(req,res);app.use(SHOP_PATH,holder.middleware);holder.app=app
    }
    holder.service.start();return holder.service
  }
  const state=eliaState()
  if(ctx?.route)state.ctx=ctx
  if(state.ctx?.route){
    if(!eliaTable||!eliaServer)throw new ShopError('Elia 网页路由不可用，请确认 Elia 内核版本。')
    ensureService()
    // Elia 热重载会按 owner 摘掉路由；只看 disposers 会把它们误认为仍在，需按路由表实际存在判断。
    if(!eliaMounted()){
      state.disposers.splice(0)
      state.handler=eliaShopHandler(holder.handler,SHOP_PATH)
      const owner=path.basename(pluginDir), options={owner,auth:false}
      state.disposers.push(eliaTable.add('GET',SHOP_PATH+'/*rest',state.handler,options))
      state.disposers.push(eliaTable.add('POST',SHOP_PATH+'/*rest',state.handler,options))
    }
    eliaServer.ensure()
    if(!eliaServer.running)throw new ShopError('Elia 网页服务未开启。请在 config/config/web.yaml 将 enable 设为 true（配置 host、port；非回环地址还要设置 token），保存后重启，再发送 #米游币商城。')
    holder.service.start();return holder.service
  }
  throw new ShopError('当前宿主没有可复用的网页服务，请使用支持 Bot.express 的云崽内核。')
}
export async function stopShop(){
  const service=holder.service
  if(service)await service.drain()
  if(holder.service!==service)return
  holder.service=null;holder.handler=null
  const stack=routeStack(holder.app)
  if(Array.isArray(stack)){for(let i=stack.length-1;i>=0;i--)if(stack[i].handle===holder.middleware)stack.splice(i,1)}
  holder.middleware=null;holder.app=null
  const state=holder.elia
  if(state){
    for(const dispose of state.disposers.splice(0)){try{dispose()}catch{}}
    state.handler=null
  }
}
function shopIdentity(event){
  const owner=String(event.originalUserId||event.user_id||''),bot=String(event.self_id||event.bot?.uin||event.bot?.self_id||'')
  if(!owner||!event.user_id||!bot||['stdin','mock'].includes(bot))throw new ShopError('无法识别当前账号，请重新发送 #米游币商城。')
  return {owner,user:owner,bot}
}
function originalGroup(event){
  return isGroupMessage(event)?String(event.group_id||event.group?.group_id||''):''
}
export async function shopLink(event){
  const identity=shopIdentity(event),group=originalGroup(event),service=startShop()
  const accounts=await service.accounts.list(identity.owner,event)
  if(!accounts.length)throw new ShopError('请先绑定本人游戏 UID 和完整 CK。发送 #扫码登录 完成后，再发 #米游币商城。')
  const base=shopBaseUrl(config(),globalThis.Bot?.url)
  const raw=service.store.issue(identity)
  return {
    url:base+'#ticket='+raw,
    fallback(){
      if(!group)throw new ShopError('无法识别原群，请检查私聊权限后重试。')
      const next=service.store.groupFallback(raw,identity,group)
      return next?base+'#group='+next:null
    }
  }
}
export function confirmShop(event,code){
  const group=originalGroup(event)
  if(!group)throw new ShopError('请在获取商城链接的群里发送确认指令。')
  startShop().store.confirmGroup({...shopIdentity(event),group},code)
}
