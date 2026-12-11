import crypto from 'node:crypto'
import { ACTIVE, ShopError, requireValue, digest } from './coinShopStore.js'
import { exchangeOutcome, shopTarget } from './coinShopClient.js'
const PREPARE_MS=15000
const quotaFull=good=>Boolean(good.limit)&&!(good.exchanged<good.limit)
const runnable=p=>!p.heldBy&&!p.cancelRequested&&['queued','preparing','ready'].includes(p.status)
function fallbackFor(plan,all,now){
  const conflicts=all.filter(p=>p.accountId===plan.accountId&&p.goodsId===plan.goodsId&&(ACTIVE.has(p.status)||p.status==='unknown'))
  if(!conflicts.length)return null
  requireValue(conflicts.every(p=>p.owner===plan.owner),'该米游社账号已有此商品的记录，请在原预约人的商城中处理后再试。')
  requireValue(!conflicts.some(p=>p.status==='unknown'),'上一次兑换结果待确认。请先在米游社核对，再到「其他记录」标记已核对。')
  const [next]=conflicts
  requireValue(conflicts.length===1&&next.mode==='next'&&next.status==='queued'&&!next.attempts&&!next.cancelRequested&&!next.heldBy&&next.at-now>PREPARE_MS,
    '该商品已有预约正在准备或兑换，请在「预约中」查看进度，勿重复提交。')
  requireValue(plan.mode==='now','该商品已预约下一批，不需要重复预约。')
  requireValue(next.fingerprint===plan.fingerprint&&next.price===plan.price&&next.type===plan.type&&next.gameBiz===plan.gameBiz&&
    next.role?.uid===plan.role?.uid&&next.role?.region===plan.role?.region&&next.addressId===plan.addressId&&next.addressFingerprint===plan.addressFingerprint,
    '原预约的账号绑定、商品或接收目标与本次不同。如需更换，请先在「预约中」取消原预约。')
  return next
}
const safeAccount = a => ({id:a.id,label:a.label,uids:a.uids})
const safePlan = p => ({id:p.id,accountId:p.accountId,goodsId:p.goodsId,name:p.name,image:p.image,price:p.price,type:p.type,role:p.role,addressLabel:p.addressLabel,at:p.at,status:p.status,message:p.message,attempts:p.attempts,createdAt:p.createdAt,finishedAt:p.finishedAt,cancelRequested:!!p.cancelRequested})
export class ShopService {
  constructor({store,accounts,client,enabled=()=>true,settings=()=>({}),notify=async()=>{},clock=Date.now}) {
    Object.assign(this,{store,accounts,client,enabled,settings,notify,clock});this.running=new Map();this.waiters=new Map();this.prepared=new Map();this.notifying=new Set();this.jobs=new Set();this.stopped=false;this.timer=null;this.deadlineTimer=null
  }
  assertEnabled(){requireValue(!this.stopped && this.enabled(),'商城暂未开放，请稍后再试。','disabled')}
  async overview(identity){this.assertEnabled();const accounts=await this.accounts.list(identity.owner);identity.assertCurrent?.();return {accounts:accounts.map(safeAccount),plans:this.store.plans(identity.owner).map(safePlan),now:this.client.time()}}
  async account(identity,id){this.assertEnabled();identity.assertCurrent?.();const account=await this.accounts.get(identity.owner,String(id));identity.assertCurrent?.();return account}
  async list(identity,id,game,page){return this.client.list(await this.account(identity,id),game,page)}
  async detail(identity,id,goodsId){
    const account=await this.account(identity,id), good=await this.client.detail(account,goodsId)
    const targetType=shopTarget(good)
    const [points,targets]=await Promise.all([this.client.points(account),targetType==='address'?this.client.addresses(account):targetType==='role'?this.client.roles(account,good.gameBiz):Promise.resolve([])])
    return {good,points,targetType,roles:targetType==='role'?targets:[],addresses:targetType==='address'?targets:[],now:this.client.time()}
  }
  async validateTarget(account,good,input){
    if(shopTarget(good)==='account'){requireValue(!input.role&&!input.addressId,'米游社商品使用当前账号领取，无需选择游戏角色或地址。');return {}}
    if(good.type===1){const address=(await this.client.addresses(account)).find(a=>a.id===String(input.addressId));requireValue(address,'请选择本账号在米游社保存的收货地址。');if(input.addressFingerprint)requireValue(address.fingerprint===input.addressFingerprint,'收货地址已修改，请重新确认并预约。');return {addressId:address.id,addressLabel:address.label,addressFingerprint:address.fingerprint}}
    requireValue(good.type===2,'此商品类型暂不支持，请在米游社官方商城兑换。')
    const role=(await this.client.roles(account,good.gameBiz)).find(r=>r.uid===String(input.role?.uid)&&r.region===input.role?.region)
    requireValue(role,'请选择当前米游社账号自己的游戏角色。');return {role}
  }
  checkGood(good,{waitForOpening=false,deferQuota=false}={}){
    requireValue(waitForOpening||good.status==='online','商品当前未开放兑换，请稍后刷新。','availability')
    requireValue(!good.end||good.end>this.client.time(),'商品兑换已结束。')
    requireValue(deferQuota||!quotaFull(good),'该账号已达到此商品的兑换次数上限。','quota')
    requireValue([1,2].includes(good.type),'此商品类型暂不支持，请在官方商城兑换。')
  }
  async create(identity,input){
    this.assertEnabled();identity.assertCurrent?.()
    requireValue(typeof input?.requestId==='string'&&/^[a-zA-Z0-9_-]{24,80}$/.test(input.requestId),'页面已更新，请刷新商品详情后重新提交。')
    const requestHash=digest(JSON.stringify([String(input.accountId||''),String(input.goodsId||''),input.mode,input.price,String(input.addressId||''),String(input.role?.uid||''),String(input.role?.region||''),input.confirm===true]))
    const existing=Object.values(this.store.load().plans).find(p=>p.owner===identity.owner&&p.requestId===input.requestId)
    if(existing){requireValue(existing.requestHash===requestHash,'同一确认请求的商品信息不一致，请重新打开详情。');await this.account(identity,existing.accountId);return safePlan(existing)}
    requireValue(input?.confirm===true,'请先确认使用本账号米游币兑换一件商品。')
    requireValue(['now','next'].includes(input.mode),'请选择立即兑换或预约下一批。')
    const account=await this.account(identity,input.accountId), good=await this.client.detail(account,String(input.goodsId))
    this.checkGood(good,{deferQuota:input.mode==='next'});requireValue(input.price===good.price,'商品价格已变化，请刷新详情后重新确认。')
    const [target,points]=await Promise.all([this.validateTarget(account,good,input),this.client.points(account)])
    requireValue(points>=good.price,'米游币余额不足。')
    const now=this.client.time();let at=now
    if(input.mode==='now')requireValue((!good.start||good.start<=now)&&(good.unlimited||good.stock>0),'当前尚未开放或已售罄，请预约下一批。')
    else {at=good.nextTime>now?good.nextTime:good.start>now?good.start:0;requireValue(at>now,'官方尚未公布下一批开放时间，请稍后刷新。')}
    requireValue(!good.end||at<good.end,'本批次已超过商品有效期。')
    const latest=await this.accounts.get(identity.owner,account.id);requireValue(latest.fingerprint===account.fingerprint,'绑定发生变化，请刷新后重试。','binding')
    this.assertEnabled();identity.assertCurrent?.()
    const plan={id:crypto.randomUUID(),requestId:input.requestId,requestHash,owner:identity.owner,user:identity.user,bot:identity.bot,accountId:account.id,fingerprint:account.fingerprint,goodsId:good.id,name:good.name,image:good.image,price:good.price,type:good.type,gameBiz:good.gameBiz,...target,at,createdAt:this.clock(),updatedAt:this.clock(),status:'queued',message:input.mode==='now'?'正在准备兑换。':'已预约，开放前会自动检查账号和余额。',attempts:0,mode:input.mode,notification:'pending'}
    if(plan.mode==='next'&&quotaFull(good)){
      plan.recheckQuota=true;plan.message='已预约下一批。当前次数已用完，开放时将重新核对；若仍无额度，不会提交兑换。'
    }
    const saved=this.store.change(s=>{
      const all=Object.values(s.plans)
      const prior=all.find(p=>p.owner===identity.owner&&p.requestId===input.requestId)
      if(prior){requireValue(prior.requestHash===requestHash,'同一确认请求的商品信息不一致，请重新打开详情。');return structuredClone(prior)}
      const fallback=fallbackFor(plan,all,this.client.time())
      const max=Math.max(1,Math.min(50,Number(this.settings().coin_shop_max_plans)||20))
      if(fallback){
        // One confirmed unit: claim the future reservation in the same write as the manual order.
        plan.fallbackId=fallback.id;fallback.heldBy=plan.id;fallback.updatedAt=this.clock()
        fallback.message='正在尝试立即兑换；若明确未兑换，将保留本预约。'
      }else requireValue(all.filter(p=>p.owner===identity.owner&&ACTIVE.has(p.status)&&!p.heldBy).length<max,'预约数量已达上限，请先取消不需要的预约。')
      s.plans[plan.id]=plan;return plan
    })
    void this.tick();return safePlan(saved)
  }
  cancel(identity,id){
    this.assertEnabled();identity.assertCurrent?.();const plan=this.store.update(id,p=>{
      requireValue(p.owner===identity.owner,'预约不存在。')
      requireValue(ACTIVE.has(p.status),'该记录已经结束。')
      if(p.status==='submitting'){p.cancelRequested=true;p.message='当前请求已提交，已停止后续尝试；结果以官方返回为准。'}
      else{p.status='cancelled';p.message='预约已取消。';p.finishedAt=this.clock()}
    });this.wake(id);this.prepared.delete(id);return safePlan(plan)
  }
  acknowledge(identity,id){this.assertEnabled();identity.assertCurrent?.();return safePlan(this.store.update(id,p=>{requireValue(p.owner===identity.owner,'记录不存在。');requireValue(p.status==='unknown','只有结果待确认的记录需要此操作。');p.status='acknowledged';p.message='用户已在官方兑换记录核对结果，并关闭此记录。';p.finishedAt=this.clock()}))}
  current(id){const p=this.store.plan(id);return p&&ACTIVE.has(p.status)&&!p.heldBy&&!p.cancelRequested&&!this.stopped&&this.enabled()?p:null}
  wake(id){const wait=this.waiters.get(id);if(wait){clearTimeout(wait.timer);this.waiters.delete(id);wait.resolve()}}
  sleep(id,ms){return new Promise(resolve=>{const timer=setTimeout(()=>{this.waiters.delete(id);resolve()},Math.max(0,ms));timer.unref?.();this.waiters.set(id,{timer,resolve})})}
  start(){if(this.timer)return;this.store.recover();this.stopped=false;this.timer=setInterval(()=>void this.tick(),1000);this.timer.unref?.();void this.tick()}
  stop(){this.stopped=true;if(this.timer)clearInterval(this.timer);this.timer=null;if(this.deadlineTimer)clearTimeout(this.deadlineTimer);this.deadlineTimer=null;for(const id of this.waiters.keys())this.wake(id);this.prepared.clear()}
  async drain(){
    this.stop();let timer
    try{await Promise.race([Promise.allSettled([...this.jobs]),new Promise(resolve=>{timer=setTimeout(resolve,15000);timer.unref?.()})])}finally{clearTimeout(timer)}
  }
  nextCheck(plan){if(plan.mode==='now')return 0;return plan.status==='ready'&&this.prepared.has(plan.id)?(this.prepared.get(plan.id).nextCheckAt??plan.at):plan.at-PREPARE_MS}
  armDeadline(plans){
    if(this.deadlineTimer)clearTimeout(this.deadlineTimer);this.deadlineTimer=null
    if(this.stopped||!this.enabled()||this.running.size>=3)return
    const pending=plans.filter(p=>runnable(p)&&!this.running.has(p.accountId))
    if(!pending.length)return
    const due=Math.min(...pending.map(p=>this.nextCheck(p)))
    this.deadlineTimer=setTimeout(()=>{this.deadlineTimer=null;void this.tick()},Math.max(1,Math.min(2147483647,due-this.client.time())))
    this.deadlineTimer.unref?.()
  }
  async tick(){
    if(this.stopped||!this.enabled())return
    let plans
    try{plans=Object.values(this.store.load().plans)}catch{return}
    const now=this.client.time()
    const eligible=plans.filter(p=>runnable(p)&&this.nextCheck(p)<=now)
    eligible.sort((a,b)=>Number(b.mode==='now'||b.at<=now)-Number(a.mode==='now'||a.at<=now)||a.at-b.at)
    for(const p of eligible){
      if(this.running.size>=3)break
      if(this.running.has(p.accountId))continue
      this.running.set(p.accountId,p.id)
      const job=this.run(p.id).catch(()=>globalThis.logger?.error?.('[小火花][商城] 预约执行记录异常，请检查数据文件。')).finally(()=>{this.running.delete(p.accountId);this.jobs.delete(job);if(!this.stopped)void this.tick()})
      this.jobs.add(job)
    }
    this.armDeadline(plans)
    for(const p of plans.filter(p=>!ACTIVE.has(p.status)&&p.notification==='pending'))void this.sendResult(p.id).catch(()=>globalThis.logger?.error?.('[小火花][商城] 通知记录写入失败。'))
  }
  async finish(id,status,message){
    this.prepared.delete(id)
    this.store.update(id,p=>{p.status=status;p.message=message;p.finishedAt=this.clock();delete p.preparedAt})
    void this.sendResult(id).catch(()=>globalThis.logger?.error?.('[小火花][商城] 通知记录写入失败。'))
  }
  async sendResult(id){
    const p=this.store.plan(id);if(!p||p.notification!=='pending'||ACTIVE.has(p.status)||this.notifying.has(id)||this.stopped||!this.enabled())return
    this.notifying.add(id);this.store.update(id,x=>{x.notification='sending'})
    let timer
    try{
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('notification timeout')),10000);timer.unref?.()})
      await Promise.race([this.notify(p),timeout]);this.store.update(id,x=>{x.notification='sent'})
    }catch{this.store.update(id,x=>{x.notification='failed'})}
    finally{clearTimeout(timer);this.notifying.delete(id)}
  }
  bound(account,plan){requireValue(account.fingerprint===plan.fingerprint,'绑定账号或角色发生变化，请重新预约。','binding')}
  // An immediate confirmation is not an official release timestamp. Date headers from
  // successive official reads have one-second precision and may move time() backwards.
  age(plan){return plan.mode==='now'?this.clock()-plan.createdAt:this.client.time()-plan.at}
  inWindow(plan){
    const elapsed=this.age(plan)
    if(plan.mode==='next'&&elapsed<0){
      const snapshot=this.prepared.get(plan.id);if(snapshot)snapshot.nextCheckAt=plan.at
      return false
    }
    requireValue(elapsed<=20000,'本次兑换窗口已结束，请刷新商品后重试。','deadline');return true
  }
  sameGood(good,plan,options){this.checkGood(good,options);requireValue(good.price===plan.price&&good.type===plan.type&&good.gameBiz===plan.gameBiz,'商品价格、类型或所属游戏已变化，请重新预约。')}
  async preflight(plan){
    const account=await this.accounts.get(plan.owner,plan.accountId)
    requireValue(account.fingerprint===plan.fingerprint,'绑定账号或角色已变化，请重新预约。','binding')
    const scheduled=plan.mode==='next'&&!plan.attempts,good=await this.client.detail(account,plan.goodsId)
    this.sameGood(good,plan,{waitForOpening:scheduled,deferQuota:scheduled})
    if(plan.type===1)requireValue(plan.addressFingerprint,'请重新选择并确认本预约的收货地址。')
    await this.validateTarget(account,good,plan)
    requireValue(await this.client.points(account)>=plan.price,'米游币余额不足，本次预约已停止。')
    const device=await this.accounts.device(plan.owner,account)
    return {account,good,device}
  }
  refreshBeforeOpening(plan,prepared){
    // The last-second refresh must not hold the account worker past opening.
    const usable=()=>this.prepared.get(plan.id)===prepared&&!prepared.openingQuotaStarted&&this.current(plan.id)?.attempts===0
    const job=(async()=>{
      try{
        const account=await this.accounts.get(plan.owner,plan.accountId);this.bound(account,plan)
        const good=await this.client.detail(account,plan.goodsId)
        if(!usable())return
        this.sameGood(good,plan,{waitForOpening:true,deferQuota:true})
        // Latch a full quota before another async read. A newer batch must confirm it cleared.
        if(quotaFull(good)&&!prepared.recheckQuota){prepared.recheckQuota=true;this.store.update(plan.id,p=>{p.recheckQuota=true})}
        await this.validateTarget(account,good,plan)
        if(usable())prepared.good=good
      }catch(error){
        // A pre-opening response cannot overwrite the opening read or an in-flight POST.
        if(!usable())return
        if(error instanceof ShopError&&!['network','availability'].includes(error.code))
          await this.finish(plan.id,error.code==='verification'?'verification':error.code==='limited'?'limited':'failed',error.message)
      }
    })().catch(()=>globalThis.logger?.error?.('[小火花][商城] 开抢前刷新失败。')).finally(()=>this.jobs.delete(job))
    this.jobs.add(job)
  }
  async run(id){
    let submitted=false
    try{
      let plan=this.current(id);if(!plan)return
      if(this.age(plan)>30000){await this.finish(id,'missed','已错过开放时间超过30秒，请选择下一批重新预约。');return}
      let prepared=this.prepared.get(id)
      if(!prepared||this.clock()-prepared.checkedAt>30000){
        this.store.update(id,p=>{p.status='preparing';p.message='正在检查账号、商品和兑换目标。'})
        prepared={...(await this.preflight(plan)),checkedAt:this.clock()}
        plan=this.current(id);if(!plan)return
        const good=prepared.good
        if(plan.mode==='next'&&this.client.time()<plan.at&&good.nextTime>plan.at+1000&&good.nextTime>this.client.time()){
          requireValue(!good.end||good.nextTime<good.end,'官方已取消本商品后续批次。')
          this.store.update(id,p=>{p.at=good.nextTime;if(quotaFull(good))p.recheckQuota=true;p.status='queued';p.message='官方已调整开放时间，预约已同步至下一批。';delete p.preparedAt});this.prepared.delete(id);return
        }
        // Keep validated goods and device data briefly, never a cookie.
        prepared={good:prepared.good,device:prepared.device,checkedAt:prepared.checkedAt,nextCheckAt:plan.mode==='next'?plan.at-1000:plan.at}
        prepared.recheckQuota=plan.mode==='next'&&(plan.recheckQuota===true||quotaFull(prepared.good))
        this.prepared.set(id,prepared)
        this.store.update(id,p=>{if(prepared.recheckQuota)p.recheckQuota=true;p.status='ready';p.preparedAt=this.clock();p.message=prepared.recheckQuota?'检查完成，开放时将核对本批兑换次数。':'检查完成，等待开放。'})
      }
      plan=this.current(id);if(!plan)return
      // Check one second before opening and wake again at the opening boundary.
      // Release the worker while waiting; never exchange before plan.at.
      if(plan.mode==='next'&&this.client.time()<plan.at){
        if(this.client.time()>=plan.at-1000){
          prepared.nextCheckAt=plan.at
          this.refreshBeforeOpening(plan,prepared)
        }
        if(this.client.time()<plan.at)return
      }
      const configured=this.settings(),limit=Math.max(1,Math.min(10,Number(configured.coin_shop_attempts)||10)),gap=Math.max(0,Math.min(5000,Number(configured.coin_shop_retry_ms)||0))
      if(plan.attempts>=limit){await this.finish(id,'failed','本次预约已达到尝试次数上限。');return}
      for(let attempt=Number(plan.attempts)||0;attempt<limit;attempt++){
        plan=this.current(id);if(!plan)return
        if(!this.inWindow(plan))return
        let account=await this.accounts.get(plan.owner,plan.accountId);this.bound(account,plan)
        let latestGood
        if(plan.mode!=='next'){
          latestGood=await this.client.detail(account,plan.goodsId);this.sameGood(latestGood,plan)
          await this.validateTarget(account,latestGood,plan)
        }
        // These guards must follow the last network await. Bindings are read afresh,
        // and the deadline, cancellation and feature switch are checked synchronously.
        account=await this.accounts.get(plan.owner,plan.accountId);this.bound(account,plan)
        if(!this.current(id))return
        if(!this.inWindow(plan))return
        if(plan.mode==='next'){
          // Only an order that saw an exhausted quota needs an opening-time request.
          // Inspect the latch after the last binding read, not before a concurrent refresh.
          if(prepared.recheckQuota&&!prepared.openingQuotaVerified){
            prepared.openingQuotaStarted=true
            const fresh=await this.client.detail(account,plan.goodsId,{requireQuota:true})
            if(!this.current(id)||!this.inWindow(plan))return
            this.sameGood(fresh,plan,{waitForOpening:true}) // strict quota, never assume restocking resets it
            await this.validateTarget(account,fresh,plan)
            account=await this.accounts.get(plan.owner,plan.accountId);this.bound(account,plan)
            if(!this.current(id)||!this.inWindow(plan))return
            prepared.good=fresh;prepared.openingQuotaVerified=true
          }
          latestGood=prepared.good;this.sameGood(latestGood,plan,{waitForOpening:true})
        }else requireValue(latestGood.unlimited||latestGood.stock>0,'当前批次已售罄，请预约下一批。')
        if(latestGood.start>this.client.time())throw new ShopError('官方已调整开始时间，请重新预约。')
        this.store.update(id,p=>{p.status='submitting';p.attempts++;p.submittedAt=this.clock();p.message='已向官方提交兑换，请稍候。'})
        submitted=true
        const outcome=exchangeOutcome(await this.client.exchange(account,plan,prepared.device))
        if(outcome.status!=='retry'){await this.finish(id,outcome.status,outcome.message);return}
        submitted=false // Only a definite non-purchase may release the fallback or retry.
        const latest=this.store.plan(id)
        if(latest?.cancelRequested||this.stopped||!this.enabled()){await this.finish(id,'cancelled','已停止后续兑换尝试。');return}
        if(attempt+1>=limit){await this.finish(id,'failed',outcome.message+' 本次尝试已结束。');return}
        this.store.update(id,p=>{p.status='ready';p.message=outcome.message+' 正在等待下一次尝试。'})
        if(gap>0)await this.sleep(id,gap)
      }
    }catch(error){
      // An unloaded worker must never fail a reservation restored by the new instance.
      if(this.stopped&&!submitted)return
      const p=this.store.plan(id)
      // Before the first POST, a scheduled item's availability can lag the opening.
      // Keep the original deadline; never revive completed plans or repeat an uncertain POST.
      if(!submitted&&error.code==='availability'&&p?.mode==='next'&&!p.attempts&&this.current(id)&&this.client.time()<=p.at+20000){
        const prepared=this.prepared.get(id)
        if(prepared)prepared.nextCheckAt=this.client.time()<p.at?p.at:Math.min(p.at+20001,this.client.time()+1000)
        this.store.update(id,row=>{row.status=prepared?'ready':'queued';row.message='等待官方开放兑换，正在重新确认商品状态。'})
        return
      }
      if(!submitted&&error.code==='quota'&&p?.mode==='next'&&!p.attempts&&this.current(id)){await this.finish(id,'failed','本批开放时官方兑换次数仍已用完，本次未提交兑换。');return}
      if(p&&ACTIVE.has(p.status))await this.finish(id,submitted||error.code==='unknown'?'unknown':error.code==='verification'?'verification':error.code==='limited'?'limited':'failed',error instanceof ShopError?error.message:'兑换暂时无法完成，请稍后重试。')
    }
  }
}
