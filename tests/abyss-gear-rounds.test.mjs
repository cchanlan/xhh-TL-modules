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
for(const [name,css] of [['全部深渊',gsCss],['小幻想',miniCss]])test(name+'武器与双套装独立加框且横向不换行',()=>{
 assert.match(css,/\.gear\{height:80rem;gap:4rem;flex-wrap:nowrap\}/);assert.match(css,/\.gear \.gear-frame\{[^}]*border:1rem solid/);
 assert.match(css,/\.gear \.gear-frame\{[^}]*width:50rem;height:50rem/);assert.doesNotMatch(css,/\.gear\.gear-double[^}]*width:/);
 assert.ok(50*3+4*2 <= (664-10*3)/4);assert.match(css,/transform:none/);
});
test('武器优先裁切图标，图标缺失回退立绘，试用助演不借自身装备',()=>{
 const a={id:1,name:'测试',type:1,level:90,star:5,cons:0,art:{img:'full.webp',tilt:true},weapon:{img:'icon.webp'},artis:{imgs:['artifact.webp']}}
 const data={stages:[{key:'r3',title:'第3幕',kind:'room',avatars:[a],enemies:[]}],month:12,medal:0,medalTotal:1,stageCount:1}
 const own=render('role_combat','role_combat/mini_role_combat',data);assert.match(own,/icon.webp/);assert.doesNotMatch(own,/full.webp/);
 const fallback=render('role_combat','role_combat/mini_role_combat',{...data,stages:[{...data.stages[0],avatars:[{...a,weapon:{img:''}}]}]});assert.match(fallback,/full.webp/)
 const guest=render('role_combat','role_combat/mini_role_combat',{...data,stages:[{...data.stages[0],avatars:[{...a,typeLabel:'助演',type:3}]}]});assert.doesNotMatch(guest,/full.webp|icon.webp|artifact.webp/);assert.match(guest,/助演角色/)
})

for(const id of ['role_combat','gs_all_abyss'])test(id+'武器按自身星级着色且所有遗物为金底',()=>{
 const html=source(id,id==='role_combat'?'resources/role_combat/mini_role_combat.html':'resources/gs_all_abyss/char-mcard.html');
 assert.match(html,/weapon-frame rarity-{{a.weapon.star \|\| 0}}/);
 const css=id==='role_combat'?miniCss:gsCss;
 assert.match(css,/weapon-frame\.rarity-5,\.gear \.gear-frame\.relic-frame\{[^}]*background:linear-gradient/);
 assert.match(css,/weapon-frame\.rarity-4\{[^}]*background:linear-gradient/);
});

for(const [name,css] of [['全部深渊',gsCss],['小幻想',miniCss]])test(name+'只放大并裁切武器，不改变框和圣遗物大小',()=>{
 assert.match(css,/\.gear \.gear-frame\.weapon-frame\{overflow:hidden\}/);
 assert.match(css,/\.gear \.gear-frame\.weapon-frame img\{width:68rem;height:68rem/);
 assert.match(css,/\.gear \.gear-frame img,[^}]*width:44rem;height:44rem/);
});

for(const id of ['role_combat','gs_all_abyss'])test(id+'双套装共用一框并斜向叠放，单套装保持原样且无缓存文案',()=>{
 const a={id:1,name:'测试',type:1,level:90,star:5,cons:0,detailSource:'cached',cachedArtis:true,weapon:{img:'weapon.webp',star:4},artis:{imgs:['set-a.webp','set-b.webp']}};
 const draw=avatar=>render(id,id==='role_combat'?'role_combat/mini_role_combat':'gs_all_abyss/char-mcard',{a:avatar,stages:[{key:'r3',title:'第3幕',kind:'room',avatars:[avatar],enemies:[]}],stageCount:1});
 const out=draw(a);assert.equal((out.match(/relic-frame/g)||[]).length,1);assert.match(out,/relic-pair/);assert.match(out,/set-a.webp/);assert.match(out,/set-b.webp/);assert.doesNotMatch(out,/含本地缓存|class="source"/);
 const single=draw({...a,artis:{imgs:['set-a.webp']}});assert.equal((single.match(/relic-frame/g)||[]).length,1);assert.doesNotMatch(single,/relic-pair/);
 const guest=draw({...a,type:3,typeLabel:'助演'});assert.doesNotMatch(guest,/set-a.webp|set-b.webp|relic-frame/);
 const css=id==='role_combat'?miniCss:gsCss;assert.match(css,/relic-pair img\{[^}]*width:36rem;height:36rem;left:0;top:0/);assert.match(css,/relic-pair img:nth-child\(2\)\{[^}]*right:0;bottom:0/);
});
