import plugin from '../../../lib/plugins/plugin.js'
import { startShop, stopShop, shopLink } from '../utils/coinShopRuntime.js'
import { guardModule, isModuleEnabled } from '../utils/modules.js'
import { ShopError } from '../utils/coinShopStore.js'
export class coinShop extends plugin {
  constructor(){
    super({name:'[小火花]米游币商城',dsc:'个人商城与到点兑换预约',event:'message',priority:-900,rule:[{reg:'^\\s*[#＃]?米游币商城\\s*$',fnc:'open'}]})
  }
  async init(){if(isModuleEnabled('coin_shop')){try{startShop()}catch(e){globalThis.logger?.warn?.('[小火花][商城] '+(e instanceof ShopError?e.message:'网页启动失败，请检查宿主支持。'))}}}
  async onUnload(){await stopShop()}
  async open(e){
    if(e.isGroup||e.group_id){await e.reply('请私聊机器人发送 #米游币商城，获取你的专属商城链接。');return true}
    try{const url=await shopLink(e);await e.reply(`你的米游币商城\n${url}\n\n链接10分钟内有效、仅可使用一次，请勿转发。登录后可浏览商品、立即兑换或预约下一批；已有预约会在机器人重启后恢复。`)}
    catch(error){await e.reply(error instanceof ShopError?error.message:'商城暂时无法打开，请稍后重试。')}
    return true
  }
}
guardModule(coinShop,'coin_shop',['open'])
