import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { ShopError, csrfFor, digest, requireValue } from './coinShopStore.js'
export const SHOP_PATH='/xhh-shop'
const COOKIE='xhh_shop_session'
const ASSETS={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/mys-logo.webp':'mys-logo.webp','/mys-mascot.png':'mys-mascot.png'}
const readCookie = (req,name=COOKIE) => String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||''
const same = (a,b) => {const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&crypto.timingSafeEqual(x,y)}
export function shopBaseUrl(config={},hostUrl='') {
  let url
  try {url=new URL(String(config.coin_shop_public_url||hostUrl||''))}catch{throw new ShopError('商城访问地址未配置，请管理员在 config/config.yaml 填写 coin_shop_public_url。')}
  requireValue(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'商城访问地址无效。')
  url.search='';url.hash='';url.pathname=SHOP_PATH+'/';return url.toString()
}
export function shopHandler({service,store,assets,settings=()=>({}),now=Date.now}) {
  const limits=new Map()
  const rate=(key,max)=>{const time=now(),item=limits.get(key);if(limits.size>5000)for(const[k,v]of limits)if(v.until<time)limits.delete(k);if(!item&&limits.size>=5000)throw new ShopError('请求过多，请稍后再试。','limited',429);const row=item&&item.until>time?item:{until:time+60000,count:0};row.count++;limits.set(key,row);if(row.count>max)throw new ShopError('操作较频繁，请稍后再试。','limited',429)}
  const cookie=(token,req,age=28800,name=COOKIE)=>`${name}=${token}; Path=${SHOP_PATH}; Max-Age=${age}; HttpOnly; SameSite=Strict${req.secure || String(settings().coin_shop_public_url||'').startsWith('https://')?'; Secure':''}`
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    try{
      service.assertEnabled()
      const relative=String(req.path||'/'),method=String(req.method||'GET').toUpperCase()
      if(method==='GET'&&String(req.originalUrl||'').split('?')[0]===SHOP_PATH){res.statusCode=302;res.setHeader('Location',SHOP_PATH+'/');return res.end()}
      if(method==='GET'&&Object.hasOwn(ASSETS,relative)){
        const name=ASSETS[relative];res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript;charset=utf-8':name.endsWith('.css')?'text/css;charset=utf-8':name.endsWith('.webp')?'image/webp':name.endsWith('.png')?'image/png':'text/html;charset=utf-8');return res.end(fs.readFileSync(path.join(assets,name)))
      }
      if(!relative.startsWith('/api/'))throw new ShopError('页面不存在。','notfound',404)
      requireValue(['GET','POST'].includes(method),'不支持此操作。')
      if(method==='POST'){
        if(Number(req.headers['content-length'])>12000)throw new ShopError('请求内容过大。','size',413)
        const origin=String(req.headers.origin||'');let originUrl;try{originUrl=new URL(origin)}catch{}
        requireValue(originUrl&&originUrl.host===req.headers.host&&['http:','https:'].includes(originUrl.protocol)&&req.headers['sec-fetch-site']!=='cross-site','请从当前商城页面操作。','origin')
        requireValue(/^application\/json(?:;|$)/i.test(req.headers['content-type']||''),'请求格式不支持。')
        requireValue(req.body&&typeof req.body==='object'&&!Array.isArray(req.body)&&Buffer.byteLength(JSON.stringify(req.body))<12000,'请求内容不正确。')
      }
      if(method==='POST' && (relative==='/api/login'||relative==='/api/group')){
        const {ticket,checking}=req.body,ip=String(req.socket?.remoteAddress||'')
        const group=relative==='/api/group'
        let result,clearProof
        if(group){
          requireValue(typeof ticket==='string' && ticket.length===43,'链接无效，请重新发送 #米游币商城。','login')
          const name='xhh_shop_confirm_'+digest(ticket).slice(0,16),proof=readCookie(req,name)
          if(checking===true && proof)rate('check:'+ip,900)
          else rate('group:'+ip,30)
          result=store.groupLogin(ticket,proof,readCookie(req),checking===true)
          if(result.code){
            if(result.proof)res.setHeader('Set-Cookie',cookie(result.proof,req,600,name))
            return res.json({ok:true,data:{code:result.code}})
          }
          clearProof=cookie('',req,0,name)
          if(result.ready){res.setHeader('Set-Cookie',clearProof);return res.json({ok:true,data:{ready:true}})}
        }else{
          rate('login:'+ip,20)
          result=store.login(ticket)
        }
        const {token,identity}=result
        try{const accounts=await service.accounts.list(identity.owner);if(!accounts.length)throw new ShopError('请先绑定本人 UID 和完整 CK，再重新发送 #米游币商城。','binding',401)}catch(error){store.logout(token);throw error}
        res.setHeader('Set-Cookie',clearProof?[cookie(token,req),clearProof]:cookie(token,req));return res.json({ok:true,data:{csrf:csrfFor(token)}})
      }
      const raw=readCookie(req),identity=store.session(raw)
      identity.assertCurrent=()=>{const current=store.session(raw);requireValue(current.owner===identity.owner&&current.bot===identity.bot&&current.user===identity.user,'会话已改变，请刷新后重试。','login')}
      rate('session:'+method+':'+digest(raw),method==='GET'?120:30)
      if(method==='POST')requireValue(same(req.headers['x-shop-csrf'],csrfFor(raw)),'页面已过期，请刷新重试。','csrf')
      const q=req.query||{},b=req.body||{};let result
      if(relative==='/api/me'&&method==='GET')result={...(await service.overview(identity)),csrf:csrfFor(raw)}
      else if(relative==='/api/goods'&&method==='GET')result=await service.list(identity,String(q.accountId||''),String(q.game||''),Number(q.page||1))
      else if(relative==='/api/detail'&&method==='GET')result=await service.detail(identity,String(q.accountId||''),String(q.goodsId||''))
      else if(relative==='/api/points'&&method==='GET')result={points:await service.client.points(await service.account(identity,String(q.accountId||'')))}
      else if(relative==='/api/plans'&&method==='GET'){await service.account(identity,String(q.accountId||''));result={plans:store.plans(identity.owner).filter(p=>p.accountId===String(q.accountId)).map(p=>({id:p.id,accountId:p.accountId,goodsId:p.goodsId,name:p.name,image:p.image,price:p.price,type:p.type,role:p.role,addressLabel:p.addressLabel,at:p.at,status:p.status,message:p.message,attempts:p.attempts,createdAt:p.createdAt,finishedAt:p.finishedAt,cancelRequested:!!p.cancelRequested}))}}
      else if(relative==='/api/plans'&&method==='POST')result=await service.create(identity,b)
      else if(relative==='/api/cancel'&&method==='POST')result=service.cancel(identity,String(b.id||''))
      else if(relative==='/api/acknowledge'&&method==='POST'){requireValue(b.confirm===true,'请先确认已核对官方兑换记录。');result=service.acknowledge(identity,String(b.id||''))}
      else if(relative==='/api/logout'&&method==='POST'){store.logout(raw);res.setHeader('Set-Cookie',cookie('',req,0));result={}}
      else throw new ShopError('接口不存在。','notfound',404)
      res.json({ok:true,data:result})
    }catch(error){
      if(!(error instanceof ShopError))globalThis.logger?.error?.('[小火花][商城] 请求异常：'+String(error?.name||'Error'))
      if(!res.headersSent)res.status(error instanceof ShopError?error.status:500).json({ok:false,code:error instanceof ShopError?error.code:'internal',message:error instanceof ShopError?error.message:'商城暂时无法完成此操作，请稍后重试。'})
    }
  }
}
// Elia 的 RouteRequest 是框架无关的 { method, path, params, query, headers, body, ip }，
// 不是 node 的 req/res；包一层继续复用同一份 shopHandler。路由仍挂在 SHOP_PATH 下，
// cookie Path 与前端相对路径不变；根路径永远按挂载点 '/' 处理（Elia 会规范化尾斜杠）。
export function eliaShopHandler(handler, mount = SHOP_PATH) {
  return async request => {
    const rest = String(request?.params?.rest || '')
    const relative = rest ? '/' + rest : '/'
    const headers = request?.headers || {}
    const method = String(request?.method || 'GET').toUpperCase()
    const req = {
      method: method === 'HEAD' ? 'GET' : method,
      path: relative,
      originalUrl: mount + relative,
      query: request?.query || {},
      headers,
      body: request?.body,
      socket: { remoteAddress: request?.ip || '' },
      secure: String(headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https',
    }
    const state = { statusCode: 200, headers: {}, body: undefined, sent: false }
    const res = {
      get headersSent() { return state.sent },
      setHeader(name, value) { state.headers[String(name).toLowerCase()] = value },
      getHeader(name) { return state.headers[String(name).toLowerCase()] },
      status(code) { state.statusCode = code; return this },
      json(data) {
        state.headers['content-type'] ||= 'application/json; charset=utf-8'
        state.body = JSON.stringify(data); state.sent = true; return this
      },
      end(data) { if (data !== undefined) state.body = data; state.sent = true; return this },
    }
    try { await handler(req, res) }
    catch (error) {
      globalThis.logger?.error?.('[小火花][商城] Elia 网页处理异常：' + String(error?.name || 'Error'))
      if (!state.sent) return { status: 500, headers: state.headers, body: { ok: false, code: 'internal', message: '商城暂时无法完成此操作，请稍后重试。' } }
    }
    return { status: state.statusCode, headers: state.headers, body: state.body }
  }
}
