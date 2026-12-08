import { digest } from './coinShopStore.js'
const digits = value => /^\d{1,24}$/.test(String(value))
export function selectShopAccounts(user) {
  const result=[]
  for (const [id, mys] of Object.entries(user.mysUsers || {})) {
    if (!digits(id) || mys?.type === 'hoyolab') continue
    const uids=Object.entries(mys.uids || {}).flatMap(([game, ids]) => Array.isArray(ids) ? ids.filter(digits).map(uid => ({ game, uid:String(uid) })) : [])
    if (!uids.length) continue
    let ck=String(mys.ck || '')
    const fields=ck.split(';').map(part=>{const at=part.indexOf('=');return at<0?[]:[part.slice(0,at).trim(),part.slice(at+1).trim()]})
    const owners=fields.filter(([key])=>['account_id','account_id_v2','ltuid','ltuid_v2'].includes(key)).map(([,value])=>value)
    const tokens=fields.filter(([key])=>['cookie_token','cookie_token_v2'].includes(key))
    if (!owners.length || owners.some(value=>value!==id) || !tokens.length || tokens.some(([,value])=>!value) || /[\r\n]/.test(ck)) continue
    if(tokens.some(([key,value])=>tokens.some(([otherKey,otherValue])=>key===otherKey&&value!==otherValue)))continue
    uids.sort((a,b) => (a.game+':'+a.uid).localeCompare(b.game+':'+b.uid))
    result.push({ id, ck, uids, fingerprint:digest(id+':'+JSON.stringify(uids)), label:'米游社 '+id })
  }
  return result
}
