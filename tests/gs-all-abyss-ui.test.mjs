import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),resources=path.join(root,'modules/gs_all_abyss/files/resources/gs_all_abyss'),html=fs.readFileSync(resources+'/gs_all_abyss.html','utf8'),partial=fs.readFileSync(resources+'/char-mcard.html','utf8'),css=fs.readFileSync(resources+'/gs_all_abyss.css','utf8');
test('三合一账号、状态、期次和三种战报概览字段齐全',()=>{for(const field of ['qqname','{{userAvatar}}','UID {{uid}}','periodText','generatedAt','abyss.ok','hard.ok','role.ok','abyss.reason','hard.reason','role.reason','abyss.maxFloor','abyss.totalStar','abyss.totalBattle','hard.second','role.totalTime','role.coin'])assert.ok(html.includes(field),field);});
test('危战强敌、时间、最佳伤害、赋光与机制全文保留',()=>{for(const field of ['hard.difficultyName','hard.start_time','hard.end_time','each hard.challs ch','ch.name','ch.second','ch.monster.name','ch.monster.level','ch.monster.icon','each ch.best b','b.title','b.dps','b.avatar.name','each ch.monster.descs desc'])assert.ok(html.includes(field),field);assert.ok(!/ellipsis|line-clamp|max-height:/.test(css),'never shorten mechanics');assert.ok(html.includes('highlightUp:true'));});
test('剧诗关键幕和圣牌、奖励状态、时间、敌人及阵容不丢',()=>{for(const field of ['each role.stages s','s.key','s.title','s.kind','s.is_get_medal','s.finish_time','each s.enemies en','en.name','en.icon','en.level'])assert.ok(html.includes(field),field);for(const text of ['已获星章','未获星章','已获圣牌','未获圣牌','试用','助演','讨伐目标：战报未提供'])assert.ok((html+partial).includes(text),text);});

import { render, source } from './folio-render.mjs'
import vm from 'node:vm'
const app = source('gs_all_abyss','apps/gsAllAbyss.js')
const ctx = vm.createContext({
  lodash:{ orderBy:rows=>rows.sort((a,b)=>b.n-a.n) },
  resolveById:id=>({id,name:'角色'+id,level:90,star:5,cons:0}), resolveCharImgs:()=>({}),
  moment:date=>({format:()=>date.getTime()===1000?'12-01 10:05':'12-01 11:06'})
})
vm.runInContext(app.slice(app.indexOf('function buildAbyssSection'),app.indexOf('function buildHardSection'))+
  app.slice(app.indexOf('function gsCountAvatars'),app.indexOf('function collectAvatarIds')),ctx)
const floor = (index,id) => ({index,star:3,levels:[{index:1,star:3,battles:[1,2].map(n=>({index:n,timestamp:n,avatars:[{id}]}))}]})
const report = floors => ctx.buildAbyssSection({floors, damage_rank:[{id:7,value:50000}]},{})
const show = abyss => render('gs_all_abyss','gs_all_abyss/gs_all_abyss',{abyss,hard:{ok:false},role:{ok:false}})
test('只列第 12 层，上下半时间独立，统计仍覆盖全期',()=>{
 const abyss=report([floor(11,4),floor('12',7)])
 assert.equal(abyss.floors.length,1)
 assert.equal(abyss.totalStar,6)
 assert.equal(abyss.appearances.find(a=>a.id===4).n,2)
 const out=show(abyss)
 assert.match(out,/本期最佳战绩[\s\S]*最强一击[\s\S]*5\.0 W[\s\S]*角色出场[\s\S]*角色4[\s\S]*第 1 间[\s\S]*★★★[\s\S]*上半[\s\S]*10:05[\s\S]*下半[\s\S]*11:06/)
 assert.equal((out.match(/data-id="7"/g)||[]).length,2)
 assert.doesNotMatch(out,/data-id="4"/)
})
test('缺第 12 层不拿低层替代，没有战报也不伪造战绩',()=>{
 const out=show(report([floor(11,4)]))
 assert.doesNotMatch(out,/暂无第 12 层战报|第 12 层/)
 assert.doesNotMatch(out,/class="room unit"/)
 assert.doesNotMatch(show(report([])),/column abyss|column hard|column role|无深渊数据/)
})
test('角色卡优先裁切武器图标并保留立绘回退，试用不借装备，赋光限危战',()=>{
 const card=(a,highlightUp)=>render('gs_all_abyss','gs_all_abyss/char-mcard',{a,highlightUp})
 const a={id:3,cons:0,name:'甲',isUp:true,weapon:{img:'icon.png',art:{img:'art.webp'}},artis:{imgs:['set.png']}}
 assert.match(card(a,true),/赋光 UP[\s\S]*0命[\s\S]*icon.png[\s\S]*set.png/)
 assert.doesNotMatch(card(a,false),/赋光 UP|art.webp/)
 assert.match(card({...a,weapon:{img:'',art:{img:'art.webp'}}},false),/art.webp/)
 assert.doesNotMatch(card({...a,typeLabel:'助演'},false),/art.webp|icon.png|set.png|0命/)
 assert.equal((html.match(/highlightUp:true/g)||[]).length,1)
 assert.match(html,/ch\.avatars a\}\}\{\{include characterTemplate, \{a:a,highlightUp:true/)
})
test('三列排版按深渊、危战和剧诗顺序，页眉两端渐隐',()=>{
 assert.match(html,/column abyss[\s\S]*column hard[\s\S]*column role/)
 assert.match(css,/\.columns\{display:grid;grid-template-columns:repeat\(var\(--mode-count,3\),/)
 assert.match(css,/mask-image:linear-gradient/)
 for (const text of [css,html,partial]) assert.doesNotMatch(text,/\/root\/|C:\\Users\\|\b\d{9,12}\b/)
})
