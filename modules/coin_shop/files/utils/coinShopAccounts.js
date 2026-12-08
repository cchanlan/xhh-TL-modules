import crypto from 'node:crypto'
import { createUser } from './userBind.js'
import { findStokenEntry } from './auth.js'
import LiteMysApi, { deviceId } from './mysClient.js'
import { ShopError } from './coinShopStore.js'
import { selectShopAccounts } from './coinShopBinding.js'
export { selectShopAccounts } from './coinShopBinding.js'
export class ShopAccounts {
  constructor({ create = createUser } = {}) { this.create=create; this.devices=new Map() }
  async list(owner, event) { return selectShopAccounts(await this.create(owner, event)) }
  async get(owner, id) {
    const found=(await this.list(owner)).find(a => a.id===String(id))
    if (!found) throw new ShopError('该账号已解绑或缺少完整 CK，请私聊 #扫码登录 后重新打开商城。', 'binding', 401)
    return found
  }
  async device(owner, account) {
    const key=owner+':'+account.id+':'+account.fingerprint
    const cached=this.devices.get(key)
    if (cached && cached.expires>Date.now()) return cached.value
    const primary=account.uids.find(a => ['gs','sr','zzz'].includes(a.game)) || account.uids[0]
    const entry=findStokenEntry(owner,primary.uid,{strict:true,accountId:account.id})
    const id=String(entry?.device_id || entry?.deviceId || deviceId(primary.uid)).toUpperCase()
    const api=new LiteMysApi(primary.uid,account.ck,{game:primary.game,device:id,log:false})
    const result=await api.getData('getFp',{Getfp:true,seed_id:crypto.randomBytes(8).toString('hex')})
    const fp=String(result?.data?.device_fp || '')
    if (!/^[a-zA-Z0-9_-]{6,128}$/.test(fp)) throw new ShopError('设备校验暂不可用，请稍后重试。','device')
    const value={id,fp};this.devices.set(key,{value,expires:Date.now()+6*3600000})
    return value
  }
}
