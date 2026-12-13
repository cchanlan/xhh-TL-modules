function currentBot(e){
  const root=globalThis.Bot,id=e.self_id
  return e.bot||root?.bots?.[id]||root?.[id]||
    (id&&!Array.isArray(root?.uin)&&String(root?.uin)===String(id)?root:null)
}
export function isGroupMessage(e){
  if(e.isGroup||e.group_id||e.message_type==='group'||e.message_type==='guild')return true
  if(e.isPrivate||e.message_type==='private')return false
  return !!(e.group||e.guild_id||e.channel_id)
}
// 使用宿主完整 ID 选择联系人。部分适配器返回的联系人 ID 去掉了平台前缀。
function sameUser(friend,id,botId){
  if(typeof friend?.sendMsg!=='function')return false
  if(friend.self_id!=null&&String(friend.self_id)!==String(botId))return false
  if(friend.user_id==null)return true
  const full=String(id),native=String(friend.user_id)
  return full===native||/^(?:wx|dc|ko|tg)_/.test(full)&&full.slice(3)===native||
    !!botId&&(full===`${botId}:${native}`||full===`${botId}\uf03a${native}`)
}
export function privateSender(e){
  const id=e.originalUserId||e.user_id,botId=e.self_id||e.bot?.uin||e.bot?.self_id
  if(!id||!botId)return null
  const bot=currentBot(e),root=globalThis.Bot
  const target=typeof id==='string'&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id))?Number(id):id
  const contacts=[]
  if(String(id)===String(e.user_id))contacts.push(()=>e.friend)
  contacts.push(()=>bot?.pickFriend?.(target),()=>bot?.pickUser?.(target))
  for(const pick of contacts){
    try{
      const friend=pick()
      if(sameUser(friend,id,botId))return msg=>friend.sendMsg(msg)
    }catch{} // 只在尚未发送时尝试下一个可用接口。
  }
  if(typeof bot?.sendPrivateMsg==='function')return msg=>bot.sendPrivateMsg(target,msg)
  if(typeof bot?.send_private_msg==='function')return msg=>bot.send_private_msg(target,msg)
  if(typeof bot?.sendFriendMsg==='function'&&bot!==root&&bot.sendFriendMsg.length>=2)return msg=>bot.sendFriendMsg(target,msg)
  if(typeof root?.sendFriendMsg==='function'&&(!root.bots||root.bots[botId]))return msg=>root.sendFriendMsg(botId,target,msg)
  return null
}

// QQBot、KOOK 可能在同一份回执中同时包含失败记录和后来成功的消息 ID。
function uncertain(err){
  return /timeout|timed?\s*out|abort|econnreset|socket hang up|超时|未确认/i.test(
    [err?.code,err?.name,err?.message,typeof err==='string'?err:''].join(' '))
}
function outcome(result){
  if(result===false)return 'failed'
  if(result==null)return 'unknown'
  if(Array.isArray(result)){
    const parts=result.map(outcome)
    if(parts.includes('sent'))return 'sent'
    return parts.length&&parts.every(x=>x==='failed')?'failed':'unknown'
  }
  if(result.CgiBaseResponse?.Ret!=null)return Number(result.CgiBaseResponse.Ret)===0?'sent':'failed'
  const ids=[result.message_id,result.msg_id,result.id,result.seq,result.message_seq].flat()
  if(ids.some(id=>id!=null&&id!==''&&id!==false))return 'sent'
  const errors=[result.error,result.err].flat().filter(Boolean)
  if(uncertain(result)||errors.some(uncertain))return 'unknown'
  if(errors.length||result.ok===false||result.success===false||/^(failed|error)$/i.test(result.status)||
     (result.retcode!=null&&![0,1].includes(Number(result.retcode)))||
     (result.code!=null&&![0,200].includes(Number(result.code))))return 'failed'
  if(result===true||result.ok===true||result.success===true||/^(ok|success)$/i.test(result.status)||
     result.retcode===0||result.retcode==='0'||result.code===0||result.code===200||
     (typeof result==='number'&&result>0)||(typeof result==='string'&&result.length))return 'sent'
  return result.data!=null?outcome(result.data):'unknown'
}

// 一次请求只投递一次。超时后私信可能仍会到达，不撤销该链接或在群里重复发送。
export async function deliverPrivate(send,message,timeout=20000){
  if(!send)return 'failed'
  let timer
  try{
    const limit=new Promise(resolve=>{timer=setTimeout(()=>resolve(undefined),timeout)})
    return outcome(await Promise.race([send(message),limit]))
  }catch(error){return uncertain(error)?'unknown':'failed'}
  finally{clearTimeout(timer)}
}
