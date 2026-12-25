import plugin from '../../../lib/plugins/plugin.js'
import { startShop, stopShop, shopLink, confirmShop } from '../utils/coinShopRuntime.js'
import { guardModule, isModuleEnabled } from '../utils/modules.js'
import { ShopError } from '../utils/coinShopStore.js'
import { isGroupMessage, privateSender, deliverPrivate } from '../utils/coinShopDelivery.js'
export class coinShop extends plugin {
  constructor(){
    super({name:'[小火花]米游币商城',dsc:'个人商城与到点兑换预约',event:'message',priority:-900,rule:[{reg:'^\\s*[#＃]?米游币商城\\s*$',fnc:'open'},{reg:'^\\s*[#＃]?商城确认\\s*[0-9]{6}\\s*$',fnc:'confirm'}]})
  }
  async init(){if(isModuleEnabled('coin_shop')){try{startShop(this.ctx)}catch(e){globalThis.logger?.warn?.('[小火花][商城] '+(e instanceof ShopError?e.message:'网页启动失败，请检查宿主支持。'))}}}
  async onUnload(){await stopShop()}
  async open(e){
    const group=isGroupMessage(e)
    let link
    try{link=await shopLink(e)}
    catch(error){
      await e.reply(error instanceof ShopError?error.message:'商城暂时无法打开，请稍后重试。')
      return true
    }
    const message=`你的米游币商城\n${link.url}\n\n链接10分钟内有效、仅可使用一次，请勿转发。登录后可浏览商品、立即兑换或预约下一批；已有预约会在机器人重启后恢复。`
    if(!group){await e.reply(message);return true}
    const result=await deliverPrivate(privateSender(e),message)
    if(result==='sent'){
      await e.reply('米游币商城专属链接已私发给你，请查收。',true)
      return true
    }
    if(result==='unknown'){
      await e.reply('暂时无法确认私信是否送达，请先查看私信。若没收到，稍后再试。',true)
      return true
    }
    let url
    try{url=link.fallback()}
    catch(error){
      await e.reply(error instanceof ShopError?error.message:'商城暂时无法打开，请稍后重试。',true)
      return true
    }
    if(url)await e.reply(`私信发送失败，请从这里打开米游币商城：\n${url}\n\n链接 10 分钟内有效。请按页面提示在本群确认登录，切勿代他人确认。`,true)
    return true
  }
  async confirm(e){
    if(!isGroupMessage(e))return false
    try{
      confirmShop(e,String(e.msg).trim().slice(-6))
      await e.reply('已确认，请回到刚才的商城页面。',true)
    }catch(error){await e.reply(error instanceof ShopError?error.message:'暂时无法确认，请稍后重试。',true)}
    return true
  }
}
guardModule(coinShop,'coin_shop',['open','confirm'])
