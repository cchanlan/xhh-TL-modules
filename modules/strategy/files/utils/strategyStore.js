import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fetch from 'node-fetch'
import { createAuthorUpdater, mergeAuthorGuides } from './strategyAuthors.js'
import { GUIDE_REPOS, buildGuideGame, validateGuideCatalog, applyGuideUpdates, imageUrl } from './strategyCatalog.js'
const shared=globalThis[Symbol.for('xhh-TL.strategy.jobs')] ||= new Map()
const digest=s=>createHash('sha256').update(s).digest('hex')
export function withGuideJob(key,fn) {
  if(shared.has(key))return shared.get(key)
  const promise=Promise.resolve().then(fn);shared.set(key,promise)
  promise.finally(()=>{if(shared.get(key)===promise)shared.delete(key)}).catch(()=>{})
  return promise
}
export async function runGuideGit(args, { input='', timeout=90000 }={}) {
  return new Promise((resolve,reject)=>{
    const child=spawn('git',args,{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,GIT_TERMINAL_PROMPT:'0'}})
    const chunks=[];let size=0,problem
    const timer=setTimeout(()=>{problem=new Error('攻略资源更新超时');child.kill()},timeout)
    child.on('error',error=>{problem=error})
    child.stdout.on('data',b=>{size+=b.length;if(size>16*1024*1024){problem=new Error('攻略数据超限');child.kill()}else chunks.push(b)})
    child.stderr.resume()
    child.on('close',code=>{clearTimeout(timer);if(problem||code!==0)reject(problem||new Error('攻略资源读取失败'));else resolve(Buffer.concat(chunks))})
    child.stdin.on('error',()=>{});child.stdin.end(input)
  })
}
export function parseGuideBlobs(buffer, paths) {
  const files={};let offset=0
  for(const name of paths){
    const end=buffer.indexOf(10,offset);if(end<0)throw new Error('攻略数据不完整')
    const match=/^[a-f0-9]{40} blob (\d+)$/.exec(buffer.subarray(offset,end).toString());if(!match)throw new Error('攻略文件类型无效')
    const length=Number(match[1]),start=end+1;offset=start+length+1
    if(length>2*1024*1024||offset>buffer.length||buffer[offset-1]!==10)throw new Error('攻略文件长度无效')
    files[name]=JSON.parse(buffer.subarray(start,start+length).toString('utf8'))
  }
  if(offset!==buffer.length)throw new Error('攻略数据含额外内容')
  return files
}
export function strategyImageType(b) {
  if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png'
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'jpg'
  if(b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp'
  return ''
}
export function createStrategyStore({directory,builtin,updates,git=runGuideGit,fetcher=fetch,authorUpdater}={}) {
  const plugin=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
  directory ||= path.join(plugin,'data/strategy');builtin ||= path.join(plugin,'resources/strategy/catalog.json')
  updates ||= path.join(path.dirname(builtin),'updates.json')
  const cached=path.join(directory,'catalog.json')
  const updateAuthors=authorUpdater===false?null:authorUpdater||((value,games,options)=>createAuthorUpdater({fetcher,pageLimit:options.pageLimit})(value,games))
  const safe=async p=>{await fs.mkdir(p,{recursive:true});if((await fs.lstat(p)).isSymbolicLink())throw new Error('攻略缓存目录不能是符号链接')}
  const atomic=async(file,bytes)=>{await safe(path.dirname(file));try{if((await fs.lstat(file)).isSymbolicLink())throw new Error('攻略缓存不能是符号链接')}catch(e){if(e.code!=='ENOENT')throw e}
    const temp=file+'.tmp-'+process.pid+'-'+randomBytes(6).toString('hex');try{await fs.writeFile(temp,bytes,{flag:'wx'});await fs.rename(temp,file)}finally{await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}}
  async function supplement(value) {
    let data
    try { const stat=await fs.lstat(updates);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024*1024)throw Error('攻略补充资源异常');data=JSON.parse(await fs.readFile(updates,'utf8')) }
    catch(error){if(error.code==='ENOENT')return value;throw error}
    return applyGuideUpdates(value,data)
  }
  async function catalog() {
    let value
    try { const stat=await fs.lstat(cached);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16*1024*1024)throw Error('缓存异常');value=validateGuideCatalog(JSON.parse(await fs.readFile(cached,'utf8'))) }
    catch(error){if(error.code!=='ENOENT')globalThis.logger?.warn?.('[小火花攻略] 缓存目录异常，使用内置来源数据')}
    value ||= validateGuideCatalog(JSON.parse(await fs.readFile(builtin,'utf8')))
    const merged=await supplement(value)
    return value.authorRecords?.length?mergeAuthorGuides(merged,value.authorRecords):merged
  }
  async function refresh(games=['gs','sr'],options={}) {
    if(!games.length||games.some(g=>!GUIDE_REPOS[g]))throw Error('攻略游戏无效')
    return withGuideJob(directory+':refresh',async()=>{
      const previous=await catalog(),next=structuredClone(previous),sourceIssues=[]
      let repoSucceeded=0
      for(const game of [...new Set(games)]){
        try {
          const repo=path.join(directory,'sources',game+'.git');await safe(repo)
          await git(['init','--bare',repo])
          await git(['-C',repo,'fetch','--depth=1','--no-tags',GUIDE_REPOS[game].url,GUIDE_REPOS[game].branch])
          const revision=(await git(['-C',repo,'rev-parse','FETCH_HEAD'])).toString().trim()
          const names=(await git(['-C',repo,'ls-tree','-rz','--name-only',revision])).toString('utf8').split('\0').filter(n=>n.endsWith('.json'))
          if(names.length>1000||names.some(n=>/[\r\n]/.test(n)))throw Error('攻略目录异常')
          const blobs=await git(['-C',repo,'cat-file','--batch'],{input:names.map(n=>revision+':'+n).join('\n')+'\n'})
          next.games[game]=buildGuideGame(game,parseGuideBlobs(blobs,names),revision);repoSucceeded++
        } catch(error) { sourceIssues.push(GUIDE_REPOS[game].label+'资源仓更新失败，保留本地数据') }
      }
      let merged=await supplement(next)
      if(previous.authorRecords?.length)merged=mergeAuthorGuides(merged,previous.authorRecords)
      const result=updateAuthors?await updateAuthors(merged,games,options):{entries:[],report:{checkedAt:new Date().toISOString(),stats:{checked:0,failed:0,skipped:0,accepted:0,truncated:0},issues:[],cursors:previous.authorRefresh?.cursors||{}}}
      if(!repoSucceeded&&!result.report.stats.checked)throw Error('资源仓和作者检查均未完成，已保留原数据')
      merged=mergeAuthorGuides(merged,result.entries)
      const keep=[]
      for(const [game,data] of Object.entries(merged.games))for(const role of data.roles)for(const record of role.records)if(record.live)keep.push({game,id:role.id,group:role.group,name:role.name,record})
      const old=new Set((previous.authorRecords||[]).map(x=>JSON.stringify(x)))
      result.report.stats.changed=keep.filter(x=>!old.has(JSON.stringify(x))).length
      merged.authorRecords=keep;merged.authorRefresh={...result.report,issues:[...sourceIssues,...result.report.issues]};merged.updatedAt=new Date().toISOString()
      validateGuideCatalog(merged);await atomic(cached,JSON.stringify(merged));return merged
    })
  }
  async function image(url, revision='') {
    if(!imageUrl(url))throw Error('攻略图片地址无效')
    const imageKey=digest(url+(revision?'\n'+String(revision):''))
    return withGuideJob(directory+':image:'+imageKey,async()=>{
      const file=path.join(directory,'images',imageKey+'.img')
      try {const stat=await fs.lstat(file);if(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=24*1024*1024)return file;if(stat.isSymbolicLink())throw Error('攻略图片缓存异常')}catch(e){if(e.code!=='ENOENT')throw e}
      let target=url,response
      for(let i=0;i<4;i++){
        if(!imageUrl(target))throw Error('攻略图片跳转地址无效')
        response=await fetcher(target,{redirect:'manual',size:24*1024*1024,signal:AbortSignal.timeout(25000)})
        if([301,302,303,307,308].includes(response.status)){const dest=response.headers.get('location');response.body?.destroy?.();if(!dest)throw Error('攻略图片跳转无效');target=new URL(dest,target).href;continue}
        break
      }
      if(!response?.ok)throw Error('攻略图片暂时无法下载')
      if(Number(response.headers?.get('content-length'))>24*1024*1024){response.body?.destroy?.();throw Error('攻略图片过大')}
      const bytes=Buffer.from(await response.arrayBuffer());if(!bytes.length||bytes.length>24*1024*1024||!strategyImageType(bytes))throw Error('攻略图片格式无效')
      await atomic(file,bytes);return file
    })
  }
  return {catalog,refresh,image,directory}
}
export const strategyStore=createStrategyStore()
