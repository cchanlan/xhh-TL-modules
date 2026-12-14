import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),base=path.join(root,'modules/sr_all_abyss/files/resources');const html=fs.readFileSync(base+'/all-abyss.html','utf8'),mobile=fs.readFileSync(base+'/all-abyss-mobile.html','utf8'),css=fs.readFileSync(base+'/sr_all_abyss.css','utf8');

import { render, source } from './folio-render.mjs'
import vm from 'node:vm'
const app=source('sr_all_abyss','apps/allAbyssModule.js')
const ctx=vm.createContext({lodash:{forEach:(xs,fn)=>xs.forEach(fn),sumBy:(xs,fn)=>xs.reduce((a,x)=>a+fn(x),0)},timeCalc:t=>t})
vm.runInContext(app.slice(app.indexOf('function splitFloorName'),app.indexOf('function eachAbyssAvatar')).replace('export function buildSections','function buildSections'),ctx)
const node = score=>({score,avatars:[{id:1,rank:0}],buff:{name:'增益',desc:'效果'}})
const bossData={group:{upper_boss:{icon:'one.png'},lower_boss:{icon:'two.png'},tierce_boss:{icon:'three.png'}},floors:[{name:'难度四',node1:node(100),node3:node(300),roundNum:0}]}
function show(data,mobile=false){
 return render('sr_all_abyss',mobile?'all-abyss-mobile':'all-abyss',{sections:ctx.buildSections(data),avatars:{},mobile})
}
for (const mobile of [false,true]) test((mobile?'手机':'桌面')+'末日缺第二节点时，第三节点仍显示第三个 Boss',()=>{
 const out=show({bossData},mobile)
 assert.match(out,/总分 400[\s\S]*data-node="节点1"[\s\S]*one.png[\s\S]*100 分[\s\S]*data-node="节点3"[\s\S]*three.png[\s\S]*300 分/)
 assert.doesNotMatch(out,/节点2|two.png/)
 assert.match(out,/0 轮[\s\S]*0魂[\s\S]*增益[\s\S]*效果/)
})
test('三节点和三张 Boss 图配对，混沌和虚构不重复出场榜',()=>{
 const full={...bossData,floors:[{...bossData.floors[0],node2:node(200)}]}
 const out=show({bossData:full,chaosData:full,storyData:full})
 assert.equal((out.match(/class="boss-icon"/g)||[]).length,3)
 assert.equal((out.match(/class="node"/g)||[]).length,9)
 assert.match(out,/one.png[\s\S]*two.png[\s\S]*three.png/)
 assert.doesNotMatch(out,/出场角色|角色出场/)
})
test('仲裁王棋和骑士各占一个节点，缺王棋阵容不画空格',()=>{
 const peakData={bossName:'将杀王棋',bossIcon:'king.png',bossAvatars:[{id:1}],bossRound:0,mobs:[1,2,3].map(index=>({index,name:'骑士'+index,avatars:[{id:index}]}))}
 assert.match(show({peakData}),/--cols:4[\s\S]*king.png[\s\S]*0 轮[\s\S]*骑士3/)
 const partial=show({peakData:{...peakData,bossAvatars:[]}})
 assert.match(partial,/--cols:3/)
 assert.doesNotMatch(partial,/king.png|data-node="Boss"/)
 assert.equal(ctx.buildSections({peakData:{mobs:[]}}).length,0)
})
