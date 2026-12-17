import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {render,source} from './folio-render.mjs'
const sr=source('sr_all_abyss','apps/allAbyssModule.js'),ctx=vm.createContext({lodash:{forEach:(xs,fn)=>(xs||[]).forEach(fn),sumBy:(xs,fn)=>xs.reduce((s,x)=>s+fn(x),0)},timeCalc:x=>x||''})
vm.runInContext(sr.slice(sr.indexOf('function splitFloorName'),sr.indexOf('function eachAbyssAvatar')).replace('export function buildSections','function buildSections'),ctx)
const node=(time,score=0)=>({avatars:[{id:1003,name:'姬子',rank:0,level:80}],score,time}),floor=roundNum=>({name:'测试关',roundNum,node1:node('12-18 03:40',30000),node2:node('12-18 03:41',28000)})
function sections(key,roundNum){return ctx.buildSections({[key==='chaos'?'chaosData':key==='story'?'storyData':'bossData']:{floors:[floor(roundNum)],battleNum:5,totalStar:3}})}
for(const key of ['chaos','story'])test(key+'整关总轮数不按节点相加，多个节点仍只计一次',()=>{const list=sections(key,6);assert.equal(list[0].totalRounds,6);assert.equal(list[0].tiles.length,2);assert.notEqual(list[0].totalRounds,12)})
for(const mobile of [false,true])for(const key of ['chaos','story'])test((mobile?'手机':'桌面')+key+'总轮数在挑战次数旁边，单节点统计仅时间',()=>{
 const html=render('sr_all_abyss',mobile?'all-abyss-mobile':'all-abyss',{sections:sections(key,6),avatars:{},mobile})
 assert.match(html,/挑战 5 次<\/span><span class="round-total">总轮数 6 轮/)
 assert.equal((html.match(/6 轮/g)||[]).length,1);assert.doesNotMatch(html,/<span class="stars">/)
 const blocks=[...html.matchAll(/<div class="stats">([\s\S]*?)<\/div>/g)].map(m=>m[1]);assert.equal(blocks.length,2)
 for(const block of blocks){assert.match(block,/<time>/);assert.doesNotMatch(block,/轮|分|<b>|<span>/)}
 assert.match(html,/总分 58000/)
})
for(const value of [undefined,null,'',-1,'bad'])test('缺失或无效总轮数不造零值 '+String(value),()=>{const s=sections('chaos',value);assert.equal(s[0].totalRounds,null);const html=render('sr_all_abyss','all-abyss',{sections:s,avatars:{}});assert.doesNotMatch(html,/总轮数/)})
test('真实0轮保留，不因truthy判断丢掉',()=>{assert.equal(sections('story',0)[0].totalRounds,0);assert.match(render('sr_all_abyss','all-abyss',{sections:sections('story',0),avatars:{}}),/总轮数 0 轮/)})
test('末日节点分数/轮数保留，不能误用混沌虚构新规则',()=>{const s=sections('boss',6);assert.equal(s[0].totalRounds,null);const out=render('sr_all_abyss','all-abyss',{sections:s,avatars:{}});assert.doesNotMatch(out,/总轮数/);assert.equal((out.match(/6 轮/g)||[]).length,2);assert.match(out,/30000 分/)})
const gsCss=source('gs_all_abyss','resources/gs_all_abyss/gs_all_abyss.css'),miniCss=source('role_combat','resources/role_combat/mini_role_combat.css')
test('全部深渊完整长武器不再斜放缩成42方格，圣遗物同时放大',()=>{assert.match(gsCss,/\.gear\{height:120rem/);assert.match(gsCss,/\.gear \.weapon\.tilt\{width:78rem;height:104rem/);assert.match(gsCss,/\.gear \.relic\{width:64rem;height:64rem/);assert.match(gsCss,/nth-child\(3\)\) \.relic\{width:56rem;height:56rem/);assert.doesNotMatch(gsCss,/\.weapon\.tilt\{width:42rem/)})
test('小幻想长武器保持104高度，双圣遗物仍放得进四人列',()=>{assert.match(miniCss,/\.gear\{height:116rem/);assert.match(miniCss,/\.gear img\.tilt\{width:64rem;height:104rem/);assert.match(miniCss,/\.gear img\{width:60rem;height:60rem/);assert.match(miniCss,/nth-child\(3\)\) img:not\(\.weapon\)\{width:44rem;height:44rem/);assert.ok(64+44*2+3*2<= (664-10*3)/4)})
test('武器仍用完整立绘而不是裁切图标，试用/助演不借自身装备',()=>{
 const a={id:1,name:'测试',type:1,level:90,star:5,cons:0,art:{img:'full.webp',tilt:true},weapon:{img:'icon.webp'},artis:{imgs:['artifact.webp']}}
 const data={stages:[{key:'r3',title:'第3幕',kind:'room',avatars:[a],enemies:[]}],month:12,medal:0,medalTotal:1,stageCount:1}
 const own=render('role_combat','role_combat/mini_role_combat',data);assert.match(own,/weapon tilt/);assert.match(own,/full.webp/);assert.doesNotMatch(own,/icon.webp/)
 const guest=render('role_combat','role_combat/mini_role_combat',{...data,stages:[{...data.stages[0],avatars:[{...a,typeLabel:'助演',type:3}]}]});assert.doesNotMatch(guest,/full.webp|artifact.webp/);assert.match(guest,/助演角色/)
})
