import path from 'node:path'
import fs from 'node:fs'
import { isGroupMessage, privateSender, deliverPrivate } from './coinShopDelivery.js'
import { ShopStore, ShopError } from './coinShopStore.js'
import { ShopAccounts } from './coinShopAccounts.js'
import { ShopClient } from './coinShopClient.js'
import { ShopService } from './coinShopService.js'
import { shopHandler, SHOP_PATH, shopBaseUrl } from './coinShopWeb.js'
import { config, pluginDir } from './pluginConfig.js'
import { isModuleEnabled } from './modules.js'
const KEY=Symbol.for('xhh-TL.coin-shop.runtime.v1')
const holder=globalThis[KEY]||(globalThis[KEY]={service:null,handler:null,middleware:null,app:null})
function routeStack(app){try{return app?._router?.stack||app?.router?.stack}catch{return null}}
const mounted=()=>{const stack=routeStack(holder.app);return Array.isArray(stack)&&stack.some(layer=>layer.handle===holder.middleware)}
async function notify(plan){
  const send=privateSender({self_id:plan.bot,user_id:plan.user})
  if(!send)throw new ShopError('当前协议不支持私聊通知。')
  const sent=await deliverPrivate(send,`米游币商城 · ${plan.name}\n${plan.message}\n米游币：${plan.price} · 尝试：${plan.attempts}\n发送 #米游币商城 查看完整记录。`)
  if(sent!=='sent')throw new ShopError('通知未送达。')
}
export function startShop(){
  const app=globalThis.Bot?.express
  if(!app||typeof app.use!=='function')throw new ShopError('当前宿主没有可复用的网页服务，请使用支持 Bot.express 的云崽内核。')
  if(!holder.service){
    const store=new ShopStore(path.join(pluginDir,'data','coin-shop','state.json'))
    holder.service=new ShopService({store,accounts:new ShopAccounts(),client:new ShopClient(),enabled:()=>isModuleEnabled('coin_shop')&&mounted()&&fs.existsSync(path.join(pluginDir,'apps','coinShop.js')),settings:config,notify})
    holder.handler=shopHandler({service:holder.service,store,assets:path.join(pluginDir,'resources','coin_shop'),settings:config})
  }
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
export async function stopShop(){
  const service=holder.service
  if(service)await service.drain()
  if(holder.service!==service)return
  holder.service=null;holder.handler=null
  const stack=routeStack(holder.app)
  if(Array.isArray(stack)){for(let i=stack.length-1;i>=0;i--)if(stack[i].handle===holder.middleware)stack.splice(i,1)}
  holder.middleware=null;holder.app=null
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
