import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import lodash from 'lodash'
import {render,source} from './folio-render.mjs'
const gs=source('gs_all_abyss','apps/gsAllAbyss.js'),sr=source('sr_all_abyss','apps/allAbyssModule.js')
const gsContext=vm.createContext({lodash,logger:{error(){}},moment:()=>({format:()=> '12-18 03:00'}),resolveById:(id,_,extra={})=>({id:String(id),name:'角色'+id,level:90,star:5,cons:0,...extra}),resolveCharImgs:()=>({}),cleanDescList:x=>Array.isArray(x)?x:[],intToRoman:()=> 'I',isKeyRound:r=>r?.is_tarot||[3,6,8,10].includes(Number(r?.round_id)),HardChallenge:class{constructor(d){this.d=d}getData(){return {best:this.d.best.best,challs:this.d.best.challenge.map(c=>({...c,avatars:c.teams.map(a=>({...a})),monster:c.monster||{},best_avatars:[]}))}}}})
vm.runInContext(gs.slice(gs.indexOf('function buildAbyssSection'),gs.indexOf('function collectAvatarIds')),gsContext)
const srContext=vm.createContext({lodash,logger:{info(){}},Character:{get:()=>null},timeCalc:t=>t||''})
vm.runInContext(sr.slice(sr.indexOf('function shortTime'),sr.indexOf('function eachAbyssAvatar')).replace('export function buildSections','function buildSections'),srContext)
const avatar={id:10000046,level:90},node={avatars:[avatar],score:0},stage={round_id:3,avatars:[{avatar_id:10000046}],enemies:[],is_get_medal:false},floor=(index=12)=>({index,star:0,levels:[{index:1,star:0,battles:[{index:1,avatars:[avatar]}]}]})
const abyss=floors=>gsContext.buildAbyssSection({floors},{})
const hardData=teams=>({has_data:true,best:{difficulty:1,second:0},challenge:[{teams,second:0,name:'强敌',monster:{},best_avatar:[]}]})
const hard=(single,mp)=>gsContext.buildHardSection({single,mp},[],{})
const role=rounds=>gsContext.buildRoleSection({has_detail_data:true,detail:{rounds_data:rounds},stat:{difficulty_id:1,coin_num:0}},{})
for(const data of [null,{}, {floors:[]},{floors:[{index:12,levels:[]}]},{floors:[{index:12,levels:[{battles:[{avatars:[]},{avatars:[{}]}]}]}]}])test('原神螺旋空配置/版本重置没有真实阵容，不生成模式 '+JSON.stringify(data),()=>assert.equal(gsContext.buildAbyssSection(data,{}).ok,false))
test('原神0星和单半阵容仍是实际战绩，不按星数剔除',()=>{const out=abyss([floor()]);assert.equal(out.ok,true);assert.equal(out.floors[0].levels[0].star,0);assert.equal(out.floors[0].levels[0].up.avatars.length,1);assert.equal(out.floors[0].levels[0].down,null)})
test('原神只有低层实际战绩保留统计，但没有12层也不冒充12层阵容',()=>{const out=abyss([floor(11)]);assert.equal(out.ok,true);assert.equal(out.floors.length,0);assert.equal(out.appearances[0].n,1)})
for(const teams of [[],[{}],[{avatar_id:0}]])test('危战has_data但空挑战队伍不能出空模式 '+JSON.stringify(teams),()=>assert.equal(hard(hardData(teams),null).ok,false))
test('危战难度1和0秒只要有真实队伍就保留，不要求最高难度',()=>{const out=hard(hardData([{avatar_id:10000046}]),null);assert.equal(out.ok,true);assert.equal(out.difficulty,1);assert.equal(out.challs.length,1)})
test('危战单人空壳不能压过有实际阵容的联机记录',()=>{const out=hard({...hardData([]),best:{difficulty:6,second:1}},hardData([{avatar_id:10000046}]));assert.equal(out.ok,true);assert.equal(out.difficulty,1)})
test('危战混入无阵容的挑战不会生成空敌人卡',()=>{const data=hardData([{avatar_id:10000046}]);data.challenge.push({teams:[],name:'未打强敌'});assert.equal(hard(data,null).challs.length,1)})
for(const rounds of [[],[{...stage,avatars:[]}],[{...stage,avatars:[{avatar_id:0}]}]])test('剧诗空关键幕配置不能当战绩 '+JSON.stringify(rounds),()=>assert.equal(role(rounds).ok,false))
test('剧诗没获星章但有出战队伍仍显示，空圣牌剔除',()=>{const out=role([stage,{...stage,is_tarot:true,tarot_serial_no:1,avatars:[]}]);assert.equal(out.ok,true);assert.equal(out.stages.length,1);assert.equal(out.stages[0].is_get_medal,false)})
const good={ok:true,floors:[{index:12,star:0,max_star:9,levels:[]}],stats:[],appearances:[],stages:[{key:'r3',title:'第3幕',kind:'room',is_get_medal:false,avatars:[{id:10000046,name:'胡桃',level:90,star:5,cons:0}],enemies:[]}],challs:[{name:'强敌',second:0,avatars:[{id:10000046,name:'胡桃',level:90,star:5}],best:[],monster:{name:'强敌',descs:[]}}]}
for(let mask=1;mask<8;mask++)test('原神模板按有效模式组合渲染且没有无战绩标题/空栏 '+mask,()=>{
 const enabled=[mask&1,mask&2,mask&4],d={abyss:enabled[0]?good:{ok:false,reason:'无深渊数据'},hard:enabled[1]?good:{ok:false,reason:'无危战通关'},role:enabled[2]?good:{ok:false,reason:'无剧诗数据'}},html=render('gs_all_abyss','gs_all_abyss/gs_all_abyss',d)
 const n=enabled.filter(Boolean).length;assert.equal((html.match(/<section class="column /g)||[]).length,n);assert.match(html,new RegExp('modes-'+n));assert.match(html,new RegExp('--mode-count:'+n))
 for(const [i,name]of ['深境螺旋','幽境危战','幻想真境剧诗'].entries())assert.equal(html.includes(name),!!enabled[i])
 assert.doesNotMatch(html,/无危战通关|无深渊数据|无剧诗数据|暂无第 12 层战报/)
})
for(const tag of ['chaos','story','boss'])test('星铁'+tag+'高难度空节点不挡低难度已打，保留0分0星',()=>{
 const out=srContext.processChallengeData({groups:[{}],all_floor_detail:[{name:'高难度',star_num:0,node_1:{avatars:[]},node_2:{avatars:[{}]}},{name:'低难度',star_num:0,node_1:node,node_2:{avatars:[]}}]},tag,1)
 assert.equal(out.floors.length,1);assert.equal(out.floors[0].name,'低难度');assert.equal(out.floors[0].star,0);assert.equal(out.floors[0].node2,null)
 const s=srContext.buildSections({[tag==='chaos'?'chaosData':tag==='story'?'storyData':'bossData']:out});assert.equal(s.length,1);assert.equal(s[0].tiles.length,1)
})
for(const tag of ['chaos','story','boss'])test('星铁'+tag+'全空配置和快速通关无阵容不生成模式',()=>{for(const rows of [[],[{node_1:{}},{node_1:{avatars:[]},node_2:{avatars:[{id:0}]}}],[{is_fast:true,node_1:node}]])assert.equal(srContext.processChallengeData({all_floor_detail:rows},tag,1),null)})
test('星铁仲裁has_record但全空阵容不展示；只有骑士有战绩只画该骑士',()=>{const empty=srContext.processPeakData({challenge_peak_records:[{has_challenge_record:true,boss_record:{avatars:[{id:0}]},mob_infos:[{name:'骑士'}],mob_records:[{avatars:[]}]}]});assert.equal(srContext.buildSections({peakData:empty}).length,0);const partial=srContext.processPeakData({challenge_peak_records:[{has_challenge_record:true,boss_record:{avatars:[]},mob_infos:[{name:'骑士1'},{name:'骑士2'}],mob_records:[{},node]}]});const sections=srContext.buildSections({peakData:partial});assert.equal(sections.length,1);assert.equal(sections[0].tiles.length,1);assert.equal(sections[0].tiles[0].nodeLabel,'关卡2')})
for(const mobile of [false,true])test('星铁'+(mobile?'手机':'桌面')+'三种空模式只渲染一种有阵容模式',()=>{
 const sections=srContext.buildSections({chaosData:{floors:[{node1:{avatars:[]}}]},storyData:{floors:[{node1:node}]},bossData:{floors:[]},peakData:{bossAvatars:[],mobs:[]}})
 const html=render('sr_all_abyss',mobile?'all-abyss-mobile':'all-abyss',{sections,avatars:{},mobile})
 assert.match(html,/虚构叙事/);assert.doesNotMatch(html,/混沌回忆|末日幻影|异相仲裁|id="chaos"|id="peak"/);assert.equal((html.match(/<section class="mode"/g)||[]).length,1)
})
test('原神全空时不调用renderTpl只给文字',async()=>{
 let renders=0;const replies=[]
 const ctx={config:()=>({}),resolveTargetQq:()=>null,replyProgress:async()=>{},prepareMysContext:async()=>{},MysApi:{init:async()=>({uid:'fixture',checkCk:async()=>true,getSpiralAbyss:async()=>({floors:[]}),getHardChallenge:async()=>({data:[]}),getHardChallengePopularity:async()=>null,getRoleCombat:async()=>({data:[]}),getCharacter:async()=>null})},Player:{create:()=>({getAvatarData:()=>({})})},getVal:(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o),collectAvatarIds:()=>[],buildAbyssSection:()=>({ok:false}),buildHardSection:()=>({ok:false}),buildRoleSection:()=>({ok:false}),logger:{debug(){},error(){}},renderTpl:()=>{renders++},guardModule(){},plugin:class{}}
 vm.createContext(ctx);vm.runInContext(gs.slice(gs.indexOf('export class gsAllAbyss')).replace('export class','class')+';globalThis.app=Object.create(gsAllAbyss.prototype)',ctx)
 await ctx.app.query({msg:'#全部深渊',user_id:'owner',reply:async m=>replies.push(m)});assert.equal(renders,0);assert.match(replies.at(-1),/暂未获得/)
})
test('星铁全空对象不刷新角色或进入renderTpl',async()=>{
 let refreshed=0,renders=0;const replies=[],empty={all_floor_detail:[{node_1:{avatars:[]}}]},mys={uid:'fixture',checkCk:async()=>true,getChallengeChaos:async()=>empty,getChallengeStory:async()=>empty,getChallengeBoss:async()=>empty,getChallengePeak:async()=>({challenge_peak_records:[{has_challenge_record:true}]})}
 const ctx={queryMention:()=>'',config:()=>({}),loadMiaoModules:async()=>true,MysApi:{init:async()=>mys},Common:{},Player:{create:()=>({getAvatarIds:()=>[],refreshProfile:async()=>{refreshed++},refreshTalent:async()=>{refreshed++}})},prepareMysContext:async()=>{},ensureChallengeMethods:x=>x,processChallengeData:(...a)=>srContext.processChallengeData(...a),processPeakData:r=>srContext.processPeakData(r),buildSections:x=>srContext.buildSections(x),logger:{error(){},debug(){}},renderTpl:()=>{renders++},console}
 vm.createContext(ctx);vm.runInContext(sr.slice(sr.indexOf('export async function allAbyss')).replace('export async function','async function')+';globalThis.run=allAbyss',ctx)
 await ctx.run({msg:'*全部深渊',user_id:'owner',sender:{},reply:async m=>replies.push(m)});assert.equal(refreshed,0);assert.equal(renders,0);assert.match(replies.at(-1),/暂无可展示/)
})
