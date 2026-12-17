import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {source,render} from './folio-render.mjs'
const app=source('sr_all_abyss','apps/allAbyssModule.js'),ctx=vm.createContext({})
vm.runInContext(app.slice(app.indexOf('export function resolveAbyssAvatarData'),app.indexOf('// 处理开拓者ID兼容')).replace('export function','function')+';globalThis.resolve=resolveAbyssAvatarData',ctx)
const mappings={1310:2310,2310:1310,1306:2306,2306:1306,1217:2217,2217:1217}
const characters={getAltFormId:id=>mappings[id]||id}
const equipped=(id,overrides={})=>({id,name:'另一形态名',face:'other-face.png',cons:6,talent:{a:{level:10}},weapon:{id:23025,name:'光锥',img:'cone.png'},artisSet:{imgs:['set.png','ornament.png']},...overrides})
function player(rows){return {getAvatarData(ids){return Object.fromEntries(ids.filter(id=>rows[id]).map(id=>[id,rows[id]]))}}}
for(const id of [1310,1306,1217])test('截图缺装备角色'+id+'只通过宿主映射回查其自身加强形态',()=>{
 const alt=mappings[id],p=player({[alt]:equipped(alt)}),out=ctx.resolve(p,[id],characters)
 assert.equal(out[id].id,id);assert.equal(out[id].weapon.img,'cone.png');assert.equal(out[id].artisSet.imgs.length,2);assert.equal(out[id].equipmentSources.weapon,String(alt))
 for(const k of ['name','face','cons','talent'])assert.equal(out[id][k],undefined,k+'不能从加强形态复制')
 assert.equal(out[alt],undefined);assert.equal(out[id].equipmentMissing,false)
})
test('普通形态自身装备优先，不被加强形态覆盖',()=>{const exact=equipped(1310,{name:'战报角色名',weapon:{img:'exact.png'},artisSet:{imgs:['exact-set.png']}}),out=ctx.resolve(player({1310:exact,2310:equipped(2310)}),[1310],characters);assert.equal(out[1310].weapon.img,'exact.png');assert.equal(out[1310].artisSet.imgs[0],'exact-set.png');assert.equal(out[1310].equipmentSources,undefined);assert.equal(out[1310].name,'战报角色名')})
test('只补缺少的装备组件，保留原形态命座/天赋/头像',()=>{const exact=equipped(1310,{name:'流萤',face:'base-face.png',cons:2,talent:{a:{level:6}},artisSet:{imgs:[]}}),out=ctx.resolve(player({1310:exact,2310:equipped(2310,{weapon:{img:'other.png'}})}),[1310],characters);assert.equal(out[1310].weapon.img,'cone.png');assert.equal(out[1310].cons,2);assert.equal(out[1310].face,'base-face.png');assert.equal(out[1310].talent.a.level,6);assert.equal(out[1310].equipmentSources.weapon,undefined);assert.equal(out[1310].equipmentSources.relics,'2310')})
test('反向加强战报也能读取原形态装备，保持战报ID',()=>{const out=ctx.resolve(player({1310:equipped(1310)}),[2310],characters);assert.equal(out[2310].id,2310);assert.equal(out[2310].equipmentSources.weapon,'1310')})
test('无映射能力不按ID加减1000或名字相似猜装备',()=>{const out=ctx.resolve(player({2310:equipped(2310)}),[1310],{});assert.equal(out[1310].equipmentMissing,true);assert.equal(out[1310].weapon,undefined)})
test('映射不对称或目标不存在时保留缺失，不借其它角色',()=>{for(const model of [{getAltFormId:id=>id===1310?2306:2306},{getAltFormId:()=>9999}]){const out=ctx.resolve(player({2306:equipped(2306)}),[1310],model);assert.equal(out[1310].equipmentMissing,true)}})
test('缓存错误键指向另一角色的数据不能当成指定加强形态',()=>{const p={getAvatarData:ids=>ids.includes('2310')?{'2310':equipped(1306)}:{}};assert.equal(ctx.resolve(p,[1310],characters)[1310].equipmentMissing,true)})
test('光锥icon/imgs.icon两种格式会归一到模板img',()=>{for(const weapon of [{icon:'icon.png'},{imgs:{icon:'icon.png'}}]){const out=ctx.resolve(player({2310:equipped(2310,{weapon})}),[1310],characters);assert.equal(out[1310].weapon.img,'icon.png')}})
test('返回数组的旧宿主也能读取映射装备',()=>{const p={getAvatarData:ids=>ids.map(id=>String(id)==='2310'?equipped(2310):null).filter(Boolean)};assert.equal(ctx.resolve(p,[1310],characters)[1310].weapon.img,'cone.png')})
test('某角色缓存抛错不阻断其它角色和已有战绩',()=>{const p={getAvatarData(ids){if(ids.includes(1310)||ids.includes('1310'))throw Error('bad old cache');return Object.fromEntries(ids.filter(id=>String(id)==='2310').map(id=>[id,equipped(2310)]))}};const out=ctx.resolve(p,[1310,1306],characters);assert.equal(out[1310].equipmentMissing,false);assert.equal(out[1306].equipmentMissing,true)})
test('同账号解析不修改原缓存对象，不写回Player和战报',()=>{const original=equipped(2310),before=JSON.stringify(original),ids=[1310];ctx.resolve(player({2310:original}),ids,characters);assert.equal(JSON.stringify(original),before);assert.deepEqual(ids,[1310])})
for(const mobile of [false,true])test((mobile?'手机':'桌面')+'同角色回查后的光锥/遗器按战报ID正确画出',()=>{const map=ctx.resolve(player({2310:equipped(2310)}),[1310],characters),sections=[{key:'chaos',sub:'混沌回忆',star:3,best:'第12层',battle:1,totalRounds:3,tiles:[{nodeLabel:'节点1',floorName:'第12层',avatars:[{id:1310,name:'流萤',level:80,rank:2}]}]}];const html=render('sr_all_abyss',mobile?'all-abyss-mobile':'all-abyss',{sections,avatars:map,mobile});assert.match(html,/data-id="1310"/);assert.doesNotMatch(html,/data-id="2310"|另一形态名|other-face/);for(const f of ['cone.png','set.png','ornament.png'])assert.ok(html.includes(f));assert.match(html,/2魂/);assert.doesNotMatch(html,/装备资料未获取/)})
test('确实没有装备资料时明确显示缺失，不能静默留下空白',()=>{const map=ctx.resolve(player({}),[1310],characters),sections=[{key:'chaos',sub:'混沌回忆',star:0,tiles:[{nodeLabel:'节点1',avatars:[{id:1310,name:'流萤'}]}]}];const html=render('sr_all_abyss','all-abyss',{sections,avatars:map});assert.match(html,/装备资料未获取/);assert.doesNotMatch(html,/cone.png|set.png/)})
test('装备映射应用在渲染资料表，不会重写战报阵容ID',()=>{assert.match(app,/const avatarData = resolveAbyssAvatarData\(player, avatarIds\)/);assert.doesNotMatch(app,/a\.id\s*=\s*(?:Character\.)?getAltFormId/)})
