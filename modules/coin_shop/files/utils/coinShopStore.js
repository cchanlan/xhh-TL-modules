import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
export const digest = value => crypto.createHash('sha256').update(String(value)).digest('hex')
export const token = () => crypto.randomBytes(32).toString('base64url')
export const csrfFor = value => digest('xhh-shop-csrf:' + value)
export class ShopError extends Error {
  constructor(message, code = 'business', status = 400) { super(message); this.code = code; this.status = status }
}
export const requireValue = (ok, message, code) => { if (!ok) throw new ShopError(message, code) }
export const ACTIVE=new Set(['queued','preparing','ready','submitting'])
const stopFallback={
  succeeded:'立即兑换已成功，下一批预约已取消，不会重复扣币。',
  unknown:'立即兑换结果待确认，已停止下一批预约。请先在米游社核对兑换记录。',
  verification:'立即兑换需要安全验证，已停止下一批预约。请先在米游社完成验证。',
  limited:'官方限制请求频率，已停止下一批预约。请稍后重新确认。'
}
function settleFallback(plans,order,now){
  if(!order.fallbackId||ACTIVE.has(order.status))return
  const fallback=plans[order.fallbackId]
  if(!fallback||fallback.heldBy!==order.id)return
  delete fallback.heldBy
  if(fallback.status!=='queued')return // Never restore a reservation explicitly cancelled by the user.
  fallback.updatedAt=now
  if(['failed','missed','cancelled'].includes(order.status))fallback.message='本次未兑换，已保留原定时间的预约。'
  else {fallback.status='cancelled';fallback.finishedAt=now;fallback.message=stopFallback[order.status]||'已停止下一批预约，请核对本次兑换记录。'}
}
const validToken = value => typeof value === 'string' && /^[\w-]{43}$/.test(value)
const sameSender = (a,b) => a.owner===b.owner && a.user===b.user && a.bot===b.bot
const expiredLink = '链接已使用或已过期，请重新发送 #米游币商城。'
function createSession(s,key,now) {
  const row=s.tickets[key],session=token()
  delete s.tickets[key]
  const existing=Object.entries(s.sessions).filter(([,x])=>x.owner===row.owner && x.bot===row.bot).sort((a,b)=>a[1].expires-b[1].expires)
  while(existing.length>=5)delete s.sessions[existing.shift()[0]]
  const identity={owner:row.owner,user:row.user,bot:row.bot,expires:now+8*3600000}
  s.sessions[digest(session)]=identity
  return {token:session,identity}
}
export class ShopStore {
  constructor(file, now = Date.now) { this.file = file; this.now = now }
  load() {
    if (!fs.existsSync(this.file)) return { schema: 1, tickets: {}, sessions: {}, plans: {} }
    if (fs.lstatSync(this.file).isSymbolicLink()) throw new ShopError('商城数据路径异常，请联系管理员。', 'storage', 503)
    let value
    try { value = JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch { throw new ShopError('商城记录读取失败，请联系管理员恢复数据。', 'storage', 503) }
    if (value?.schema !== 1 || !['tickets', 'sessions', 'plans'].every(k => value[k] && typeof value[k] === 'object' && !Array.isArray(value[k]))) throw new ShopError('商城记录格式异常，请联系管理员。', 'storage', 503)
    return value
  }
  change(fn) {
    const data = this.load(), result = fn(data)
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = this.file + '.' + crypto.randomUUID() + '.tmp'
    try { const fd=fs.openSync(temp,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(data));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(temp, this.file) }
    finally { if (fs.existsSync(temp)) fs.unlinkSync(temp) }
    return result
  }
  issue(identity) {
    const raw = token(), now = this.now()
    this.change(s => {
      for (const key of ['tickets', 'sessions']) for (const [id, row] of Object.entries(s[key])) if (row.expires <= now) delete s[key][id]
      for (const [id, row] of Object.entries(s.tickets)) if (row.owner === identity.owner && row.bot === identity.bot) delete s.tickets[id]
      // 群入口与私聊票据分开索引，旧版私聊登录也不能消费群入口。
      const key=(identity.group?'group:':'')+digest(raw)
      s.tickets[key] = { ...identity, expires: now + 10 * 60000 }
    })
    return raw
  }
  // 只替换本次尚未使用的私信票据，延迟的失败回执不能覆盖之后的新请求。
  groupFallback(raw,identity,group) {
    requireValue(group&&validToken(raw),'无法识别当前群，请重新发送 #米游币商城。','login')
    const now=this.now(),key=digest(raw),next=token()
    return this.change(s=>{
      const row=s.tickets[key]
      if(!row||row.expires<=now||!sameSender(row,identity))return null
      delete s.tickets[key]
      s.tickets['group:'+digest(next)]={...row,group,expires:now+10*60000}
      return next
    })
  }
  login(raw) {
    requireValue(validToken(raw),'登录链接无效，请重新发送 #米游币商城。','login')
    const key=digest(raw),now=this.now()
    return this.change(s=>{
      const row=s.tickets[key]
      requireValue(row && !row.group && row.expires>now,expiredLink,'login')
      return createSession(s,key,now)
    })
  }
  groupLogin(raw,proof,session,checking=false) {
    requireValue(validToken(raw),expiredLink,'login')
    const key='group:'+digest(raw),now=this.now(),data=this.load(),row=data.tickets[key]
    requireValue(row?.group && row.expires>now,expiredLink,'login')
    const browser=validToken(proof)?digest(proof):''
    if(row.approved){
      requireValue(browser===row.approved,'这个链接已在其他页面确认，请回到原页面。','login')
      return this.change(s=>createSession(s,key,now))
    }
    const current=validToken(session)&&data.sessions[digest(session)]
    if(current && current.expires>now && sameSender(current,row)){
      this.change(s=>{delete s.tickets[key]})
      return {ready:true}
    }
    // 每个浏览器独立确认，群友或链接预览先打开时不会占用发起人的登录机会。
    if(browser && row.browsers?.[browser])return {code:row.browsers[browser]}
    requireValue(!checking,'浏览器未保留登录信息，请允许 Cookie 后重新打开链接。','login')
    const codes=new Set(Object.values(row.browsers||{}))
    requireValue(codes.size<64,'此链接打开次数过多，请重新发送 #米游币商城。','limited')
    const secret=token()
    let code
    do{code=String(crypto.randomInt(100000,1000000))}while(codes.has(code))
    this.change(s=>{(s.tickets[key].browsers??={})[digest(secret)]=code})
    return {code,proof:secret}
  }
  confirmGroup(identity,code) {
    const now=this.now()
    this.change(s=>{
      const row=Object.values(s.tickets).find(t=>t.group && t.group===identity.group && sameSender(t,identity) && t.expires>now && !t.approved)
      const match=Object.entries(row?.browsers||{}).find(([,value])=>value===code)
      requireValue(match,'确认码无效或已过期，请本人在原群发送自己页面上的确认指令。','login')
      row.approved=match[0]
      delete row.browsers
    })
  }
  session(raw) {
    if (!validToken(raw)) throw new ShopError('登录已过期，请重新发送 #米游币商城。', 'login', 401)
    const row = this.load().sessions[digest(raw)]
    if (!row || row.expires <= this.now()) throw new ShopError('登录已过期，请重新发送 #米游币商城。', 'login', 401)
    return { ...row }
  }
  logout(raw) { this.change(s => { delete s.sessions[digest(raw)] }) }
  plans(owner) { return Object.values(this.load().plans).filter(p => p.owner === owner).sort((a,b) => b.createdAt-a.createdAt) }
  plan(id) { return this.load().plans[id] }
  update(id, fn) { return this.change(s => { const p=s.plans[id]; if (!p) throw new ShopError('预约不存在。'); fn(p); p.updatedAt=this.now(); settleFallback(s.plans,p,p.updatedAt); return structuredClone(p) }) }
  recover() {
    this.change(s => { for (const p of Object.values(s.plans)) {
      if(p.notification==='sending')p.notification='failed'
      if(p.cancelRequested && ['queued','preparing','ready'].includes(p.status)){p.status='cancelled';p.message='已取消后续兑换尝试。';p.finishedAt=this.now()}
      else if (p.status === 'submitting') { p.status='unknown'; p.message='兑换提交后服务重启，结果待确认。请核对米游社兑换记录，勿直接重复兑换。'; p.finishedAt=this.now() }
      else if (p.status === 'preparing' || p.status === 'ready') { p.status='queued';delete p.preparedAt;p.message='服务已恢复，等待执行。' }
      settleFallback(s.plans,p,this.now())
    } })
  }
}
