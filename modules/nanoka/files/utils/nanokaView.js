import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const giElements={火:'pyro',水:'hydro',草:'dendro',风:'anemo',雷:'electro',冰:'cryo',岩:'geo'}
const srIcons={物理:'elem-phy',火:'elem-fire',冰:'elm-ice',风:'elem-wind',雷:'elem-elec',量子:'elem-auantum',虚数:'elem-imaginary'}
const games={tower:['SPIRAL ABYSS','版本深渊'],leyline:['STYGIAN ONSLAUGHT','版本危战'],rolecombat:['IMAGINARIUM THEATER','版本剧诗'],chaos:['MEMORY OF CHAOS','chaos'],as:['APOCALYPTIC SHADOW','boss'],fiction:['PURE FICTION','story'],arbitration:['ANOMALY ARBITRATION','peak']}
function local(file){return fs.existsSync(file)?pathToFileURL(file).href:''}
function castFor(d,miao){
 const src=path.join(miao,'meta-gs','character')
 let chars={}
 try{chars=JSON.parse(fs.readFileSync(path.join(src,'data.json'),'utf8'))}catch{}
 const actor=id=>{
  const key=Number(id)<10000000?10000000+Number(id):Number(id)
  const data=chars[key];if(!data?.name||/[\\/:\0]|^\.{1,2}$/.test(data.name))return null
  const {name,star,elem}=data
  return {name,star,elem,face:local(path.join(src,name,'imgs','face.webp')),element:Object.keys(giElements).find(x=>giElements[x]===elem)}
 }
 const groups=[['开幕角色',d.buffAvatars.map(x=>x.id)],['特邀角色',d.inviteIds]]
 return groups.map(([label,ids])=>({label,people:ids.map(actor).filter(Boolean),count:ids.length})).filter(g=>g.count && g.count===g.people.length)
}
function giView(d,miao){
 const [en,heading]=games[d.mode]
 const base={en,heading,giElements,range:d.timeRange?.replace(' ~ ','　—　')||[d.dateBegin,d.dateEnd].filter(Boolean).join('　—　')}
 if(d.mode==='rolecombat')return {...base,cast:castFor(d,miao)}
 if(d.mode==='leyline')return {...base,maxLv:Math.max(0,...d.bosses.map(b=>b.monsterLevel)),mechanics:d.bosses.reduce((n,b)=>n+b.mechanics.length,0)}
 const rooms=d.floors.flatMap(f=>f.rooms)
 const kinds=new Set(rooms.flatMap(r=>r.first.concat(r.second)).map(m=>m.id))
 return {...base,maxLv:Math.max(0,...rooms.map(r=>r.level||0)),roomCount:rooms.length,kinds:kinds.size}
}
function srView(d,miao){
 const [en,style]=games[d.mode]
 const srIcon=Object.fromEntries(Object.entries(srIcons).map(([elem,file])=>[elem,local(path.join(miao,'meta-sr/public/icons',file+'.webp'))]))
 const elements=list=>(list||[]).map(t=>({...t,icon:srIcon[t.name]||''}))
 const wave=w=>({...w,monsters:(w.monsters||[]).map(m=>({
  ...m,weakIcons:(m.weak||[]).map(name=>({name,icon:srIcon[name]||''}))
 }))})
 const parts=[]
 if(d.arb){
  for(const cols of [d.arb.bosses,d.arb.knights]){
   if(!cols.length)continue
   const nodes=cols.map(c=>({...c,elems:elements(c.elems),waves:[wave({no:0,monsters:c.monsters})]}))
   parts.push({nodes})
  }
 }else for(const f of d.floors){
  const nodes=[['一队','left','type1'],['二队','right','type2'],['星启模式','star','typeStar']]
   .filter(([,k])=>f[k]?.length)
   .map(([label,k,types])=>({label,elems:elements(f[types]),waves:(f[k+'Groups']||[]).map(wave)}))
  parts.push({label:f.floorLabel,nodes,desc:f.desc,challenges:f.challenges,countdown:f.countdown})
 }
 return {en:d.modeName.includes('记忆紊流')?'MEMORY TURBULENCE':en,style,parts,label:d.modeName.replace(/^星铁·/,''),range:d.timeRange.replace(' ~ ','　—　')}
}
export function versionView(d,miao){return {...d,...(d.game==='gi'?giView(d,miao):srView(d,miao))}}
