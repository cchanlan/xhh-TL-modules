import fetch from 'node-fetch'
import { ShopError, requireValue, digest } from './coinShopStore.js'
const ROOT='https://api-takumi.mihoyo.com'
const EXCHANGE='https://bbs-api.miyoushe.com/common/homushop/v1/web/goods/exchange'
const validCode = v => (typeof v==='number'&&Number.isInteger(v)) || (typeof v==='string'&&/^-?\d+$/.test(v))
const number = v => Number.isFinite(Number(v)) ? Number(v) : 0
const clean = value => String(value || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<\/(?:p|div|li|br)>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n').trim().slice(0,12000)
export function shopGood(raw) {
  requireValue(raw && /^\d{1,32}$/.test(String(raw.goods_id)) && Number.isSafeInteger(Number(raw.price)) && Number(raw.price)>=0,'商品资料不完整，请稍后重试。','goods')
  return {id:String(raw.goods_id),name:String(raw.goods_name||'商品'),price:Number(raw.price),type:Number(raw.type),image:/^https:\/\//.test(raw.icon||'')?raw.icon:'',game:String(raw.game||''),gameBiz:String(raw.game_biz||''),stock:number(raw.total),unlimited:raw.unlimit===true,start:number(raw.start)*1000,end:number(raw.end)*1000,nextTime:number(raw.next_time)*1000,nextStock:number(raw.next_num),limit:number(raw.account_cycle_limit),exchanged:number(raw.account_exchange_num),roleLimit:number(raw.role_cycle_limit),roleExchanged:number(raw.role_exchange_num),status:String(raw.status||''),description:clean(raw.goods_detail||raw.goods_desc),rules:Array.isArray(raw.rules)?raw.rules:[]}
}
// Community rewards belong to the authenticated BBS account, not a game role.
export const shopTarget = good => good.type===1?'address':good.type===2?(good.gameBiz==='bbs_cn'?'account':'role'):'unsupported'
export function exchangeOutcome(result) {
  if (result?.retcode===0) return {status:'succeeded',message:'兑换成功，请在米游社兑换记录或游戏邮件中查收。'}
  const code=Number(result?.retcode), message=clean(result?.message).slice(0,160)
  if ([1028,1034,10035,10041,5003].includes(code) || /验证码|验证失败|安全验证|风险|风控/.test(message)) return {status:'verification',message:'本次兑换需要米游社安全验证，已停止尝试。请先在官方商城完成验证，再重新预约。'}
  if (code===429 || /频繁|频率|限流|too many/i.test(message)) return {status:'limited',message:'官方限制请求频率，已停止本次兑换，请稍后重新预约。'}
  if ([-100,-101,-2007,10001].includes(code)) return {status:'failed',message:'登录已失效，请 #扫码登录 后重新预约。'}
  if (/余额|米游币不足|库存不足|已售罄|兑完|兑换上限|已兑换|次数|等级|地址/.test(message)) return {status:'failed',message:message||'不满足兑换条件。'}
  if (/未开始|未开放|尚未|稍后重试|繁忙/.test(message)) return {status:'retry',message:message||'尚未开放。'}
  return {status:'failed',message:message||'官方未完成兑换，请稍后核对商品状态。'}
}
export class ShopClient {
  constructor({ request=fetch, now=Date.now }={}) { this.request=request; this.now=now; this.offset=0 }
  time() { return this.now()+this.offset }
  headers(account, device) {
    const h={Accept:'application/json',Cookie:account.ck,'User-Agent':'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 miHoYoBBS/2.119.2',Referer:'https://webstatic.miyoushe.com/','x-rpc-client_type':device?'1':'5'}
    if(device)Object.assign(h,{'Content-Type':'application/json;charset=utf-8',Origin:'https://webstatic.miyoushe.com','x-rpc-app_version':'2.119.2','x-rpc-channel':'appstore','x-rpc-verify_key':'bll8iq97cem8','x-rpc-device_id':device.id,'x-rpc-device_fp':device.fp,'x-rpc-device_model':'Android','x-rpc-device_name':'Android','x-rpc-sys_version':'12'})
    return h
  }
  async read(route, params, account) {
    let response, body; const started=this.now()
    try { response=await this.request(ROOT+route+'?'+new URLSearchParams({...params,t:String(started)}),{headers:this.headers(account),signal:AbortSignal.timeout(10000)});if(response.status!==429)body=await response.json() }
    catch { throw new ShopError('米游社暂时无法连接，请稍后重试。','network',502) }
    if (response.status===429) throw new ShopError('米游社请求过于频繁，请稍后重试。','limited',429)
    if (!response.ok) throw new ShopError('米游社服务暂不可用，请稍后重试。','network',502)
    const server=Date.parse(response.headers?.get?.('date')||''); const offset=server-(started+this.now())/2
    if(Number.isFinite(offset)&&Math.abs(offset)<300000)this.offset=offset
    if(!validCode(body?.retcode)||Number(body.retcode)!==0) {
      const code=Number(body?.retcode)
      if([-100,-101,-2007,10001].includes(code))throw new ShopError('CK 已失效，请私聊 #扫码登录 后重新打开商城。','binding',401)
      throw new ShopError([1028,1034].includes(code)?'请先在米游社官方商城完成安全验证，再重试。':clean(body?.message).slice(0,160)||'商品读取失败，请稍后重试。',[1028,1034].includes(code)?'verification':'api')
    }
    requireValue(body.data && typeof body.data==='object','米游社返回了不完整的数据。','api')
    return body.data
  }
  async points(account) {
    const data=await this.read('/common/homutreasure/v1/web/user/point',{app_id:1,point_sn:'myb'},account)
    requireValue(Number.isSafeInteger(Number(data.points))&&Number(data.points)>=0,'余额读取失败，请稍后重试。','api');return Number(data.points)
  }
  async list(account, game='', page=1) {
    requireValue(/^[a-z0-9_]{0,32}$/.test(game)&&Number.isInteger(page)&&page>=1&&page<=100,'分页参数不正确。')
    const d=await this.read('/mall/v1/web/goods/list',{app_id:1,point_sn:'myb',game:game==='all'?'':game,page,page_size:20},account)
    requireValue(Array.isArray(d.list),'商品列表读取失败。','api')
    return {goods:d.list.map(shopGood),total:number(d.total),page,games:Array.isArray(d.games)?d.games:[],now:this.time()}
  }
  async detail(account,id,{requireQuota=false}={}) {
    requireValue(/^\d{1,32}$/.test(id),'商品编号不正确。')
    const raw=await this.read('/mall/v1/web/goods/detail',{app_id:1,point_sn:'myb',goods_id:id},account)
    if(requireQuota){
      const count=v=>validCode(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=0
      requireValue(String(raw.goods_id)===String(id)&&count(raw.account_cycle_limit)&&count(raw.account_exchange_num),'无法确认本批的官方兑换次数，本次未提交兑换。','quota_data')
    }
    return shopGood(raw)
  }
  async roles(account,biz) {
    requireValue(biz!=='bbs_cn'&&/^[a-z0-9_]{1,40}$/.test(biz),'此商品暂不支持角色选择。')
    const d=await this.read('/binding/api/getUserGameRolesByCookie',{game_biz:biz},account)
    requireValue(Array.isArray(d.list),'角色列表读取失败。','api')
    return d.list.filter(r=>r.game_biz===biz&&/^\d+$/.test(String(r.game_uid))&&/^[a-z0-9_]+$/i.test(r.region)).map(r=>({uid:String(r.game_uid),region:r.region,gameBiz:biz,nickname:String(r.nickname||''),regionName:String(r.region_name||'')}))
  }
  async addresses(account) {
    const d=await this.read('/account/address/list',{},account);requireValue(Array.isArray(d.list),'收货地址读取失败。','api')
    return d.list.filter(a=>/^\d+$/.test(String(a.id))).map(a=>({id:String(a.id),fingerprint:digest(JSON.stringify(Object.keys(a).filter(k=>!['id','is_default','isDefault'].includes(k)).sort().map(k=>[k,a[k]]))),label:String(a.connect_name||a.name||'收件人').slice(0,1)+'** · 手机尾号 '+String(a.connect_mobile||'').slice(-4)}))
  }
  async exchange(account,plan,device) {
    const body={app_id:1,point_sn:'myb',goods_id:plan.goodsId,exchange_num:1}
    if(plan.type===1){requireValue(/^\d+$/.test(plan.addressId||'')&&Number.isSafeInteger(Number(plan.addressId)),'收货地址无效。');body.address_id=Number(plan.addressId)}
    // Official community-shop uses the BBS account UID and business 'bbs'; detail reports 'bbs_cn'.
    if(shopTarget(plan)==='account'){
      requireValue(/^\d{1,24}$/.test(String(account.id))&&String(plan.accountId)===String(account.id),'兑换账号不一致，请重新打开商城。','binding')
      Object.assign(body,{uid:String(account.id),game_biz:'bbs',address_id:0})
    }
    if(shopTarget(plan)==='role'){requireValue(plan.role?.gameBiz===plan.gameBiz,'兑换角色与商品不匹配。');Object.assign(body,{uid:plan.role.uid,region:plan.role.region,game_biz:plan.gameBiz})}
    let response, result
    try { response=await this.request(EXCHANGE,{method:'POST',headers:this.headers(account,device),body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});if(response.status===429)return {retcode:429,message:'请求频率受限'};result=await response.json() }
    catch { throw new ShopError('提交后未能确认结果，请先核对米游社兑换记录。','unknown',502) }
    if(response.status===429)return {retcode:429,message:'请求频率受限'}
    if(!response.ok || !validCode(result?.retcode))throw new ShopError('官方响应不完整，兑换结果待确认。','unknown',502)
    result.retcode=Number(result.retcode);return result
  }
}
