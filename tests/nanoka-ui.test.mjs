import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import template from 'art-template'
import {versionView} from '../modules/nanoka/files/utils/nanokaView.js'

const base=fileURLToPath(new URL('../modules/nanoka/files/',import.meta.url))
const tplFile=path.join(base,'resources/nanoka_abyss/hsr.html')
const icons={'物理':'elem-phy','火':'elem-fire','冰':'elm-ice','风':'elem-wind','雷':'elem-elec','量子':'elem-auantum','虚数':'elem-imaginary'}
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nanoka-view-'))
 for(const file of Object.values(icons)){
  const target=path.join(dir,'meta-sr/public/icons',file+'.webp')
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'icon')
 }
 t.after(()=>fs.rmSync(dir,{recursive:true}))
 return dir
}
const enemy=name=>({name,hpText:'0',weak:['冰','虚数'],icon:''})
const elems=Object.keys(icons).map(name=>({name}))
function sample(mode){
 const first=enemy('上半敌人'),second=enemy('下半敌人')
 return {game:'hsr',mode,modeName:'星铁·'+mode,title:'应移除的当期主题',periodId:987654,
  timeRange:'开始 ~ 结束',channelLabel:'正式服',offset:0,version:'1.0',source:'fixture',generatedAt:'now',note:'',buffTitle:'',buffDesc:'',seasonEffects:[],
  floors:[{floorLabel:'第 12 层',left:[first],right:[second],star:[],type1:elems,type2:elems,typeStar:[],leftGroups:[{no:1,monsters:[first]}],rightGroups:[{no:1,monsters:[second]}]}],
  ...(mode==='arbitration'?{arb:{bosses:[{label:'王棋',level:120,elems,monsters:[first]}],knights:[{label:'骑士',level:95,elems,monsters:[second]}]}}:{})}
}
for(const mode of ['chaos','as','fiction','arbitration'])test(mode+' 真实模板保留敌人次序与星铁属性，不再展示主题/期号/模式序号',t=>{
 const raw=sample(mode),before=JSON.stringify(raw),view=versionView(raw,fixture(t))
 const nodes=view.parts.flatMap(p=>p.nodes)
 assert.deepEqual(nodes.flatMap(n=>n.waves.flatMap(w=>w.monsters.map(m=>m.name))),['上半敌人','下半敌人'])
 for(const node of nodes){
  assert.equal(node.elems.length,7)
  for(const e of node.elems)assert.ok(e.icon.endsWith('/'+icons[e.name]+'.webp'),e.name)
  assert.equal(node.waves[0].monsters[0].weakIcons.length,2)
 }
 const html=template(tplFile,{...view,ppath:'./',tplFile,scalePx:1})
 for(const text of ['上半敌人','下半敌人','生命值','开始','结束','VER. 1.0'])assert.ok(html.includes(text),text)
 assert.doesNotMatch(html,/应移除的当期主题|987654|星铁版本挑战|class="(?:index|meta|summary)"/)
 assert.equal(JSON.stringify(raw),before,'不能修改源数据或缓存')
})
for(const mode of ['chaos','arbitration'])test(mode+' 无喵喵时保留属性文字兜底并正常渲染',t=>{
 const view=versionView(sample(mode),path.join(fixture(t),'missing'))
 const html=template(tplFile,{...view,ppath:'./',tplFile,scalePx:1})
 assert.doesNotMatch(html,/missing\/|undefined|NaN/)
 assert.ok(html.includes('量子'));assert.ok(html.includes('虚数'));assert.ok(html.includes('上半敌人'))
})
test('空挑战和记忆紊流标题可正常转换',t=>{
 const raw={...sample('chaos'),modeName:'星铁·记忆紊流',floors:[]}
 const view=versionView(raw,fixture(t));assert.equal(view.en,'MEMORY TURBULENCE');assert.deepEqual(view.parts,[])
 assert.doesNotThrow(()=>template(tplFile,{...view,ppath:'./',tplFile,scalePx:1}))
})
test('原神上下半维持独立数据，星铁无关字段不参与改写',()=>{
 const first=enemy('上半'),second=enemy('下半')
 const raw={game:'gi',mode:'tower',timeRange:'a ~ b',floors:[{rooms:[{level:100,first:[first],second:[second]}]}]}
 const view=versionView(raw,'')
 assert.equal(view.heading,'版本深渊');assert.equal(view.maxLv,100);assert.equal(view.roomCount,1)
 assert.deepEqual(view.floors[0].rooms[0].first,[first]);assert.deepEqual(view.floors[0].rooms[0].second,[second])
})