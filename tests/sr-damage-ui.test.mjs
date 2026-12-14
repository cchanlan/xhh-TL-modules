import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),read=p=>fs.readFileSync(path.join(root,'modules',p),'utf8');const sr=read('sr_all_abyss/files/resources/all-abyss.html'),mobile=read('sr_all_abyss/files/resources/all-abyss-mobile.html'),damage=read('team_damage/files/resources/team_damage/team_damage.html'),help=read('team_damage/files/resources/team_damage/team_damage_help.html');
test('字体和新样式属于可独立安装的模块白名单',()=>{for(const id of ['sr_all_abyss','team_damage']){const meta=JSON.parse(read(id+'/module.json'));assert.ok(meta.dependencies.includes('shared_fonts'));for(const file of meta.sourceFiles)assert.ok(fs.existsSync(path.join(root,'modules',id,'files',file)));}assert.ok(JSON.parse(read('sr_all_abyss/module.json')).sourceFiles.includes('resources/sr_all_abyss.css'));});
test('渲染适配仅补账号背景主题，指令解析与帮助数据不改',()=>{const app=read('team_damage/files/apps/teamDamage.js'),srapp=read('sr_all_abyss/files/apps/allAbyssModule.js');assert.ok(app.includes("theme: String(config().gs_all_abyss_theme"));assert.ok(srapp.includes('if(targetQq)e.at=String(targetQq)'));assert.ok(srapp.includes('generatedAt:moment().format'));assert.ok(app.includes("const DAMAGE_LIMIT = 60"));assert.ok(app.includes('custom_combo = custom'));});
test('分发模板没有本机/服务器路径与测试身份硬编码',()=>{for(const s of [sr,mobile,damage,help])assert.ok(!/\/root\/JiuLi|C:\\Users\\|\b\d{9,12}\b/.test(s));});

import { render } from './folio-render.mjs'
test('手机入口将当前数据传给共用模板',()=>assert.ok(mobile.includes("'all-abyss.html') $data")))
const html=sr
test('星铁账号、节点成绩、星魂与装备及增益完整',()=>{
 for(const f of ['qqname','nickname','uid','sec.star','sec.extraStar','sec.best','sec.battle','sec.totalScore','sec.period','t.nodeLabel','t.floorStar','t.floorExtraStar','t.score','t.round','t.time','a.id','a.rank','av.cons','av.level','av.weapon.img','av.artisSet.imgs','t.buff.icon','t.buff.name','t.buff.desc']) assert.ok(html.includes(f),f)
 assert.ok(html.includes('sr_all_abyss.css'))
})
const data={metrics:[['每秒伤害',90,'DPS'],['总伤害',10,'万']],avatars:[{name:'甲',cp:0,cd:0,cons:0,weapon:{name:'甲武器'},sets:[],skills:[],mods:[],recharge:{pct:'0%',width:0,same:0,diff:0,none:0}}],rotation:[],pie:{gradient:'red',legend:[]},actions:[],modSummary:[],buffs:[],damages:[[1,'独立明细',0,'-',0]],damagesCut:2}
const show=page=>render('team_damage','team_damage/team_damage',{...data,page})
test('总览保留零暴击、面板与装备，明细另列逐击和截断数量',()=>{
 const main=show('result')
 assert.match(main,/未绑定[\s\S]*甲武器[\s\S]*暴击率<\/dt><dd>0%[\s\S]*暴击伤害<\/dt><dd>0%/)
 assert.doesNotMatch(main,/独立明细/)
 const detail=show('detail')
 assert.match(detail,/共 3 条[\s\S]*独立明细[\s\S]*末尾 2 条未展开/)
 assert.doesNotMatch(detail,/甲武器/)
 for (const key of ['rankTip','maxHit.value','maxHit.action','item.pct','item.text','a.level','a.star','a.keyProp','a.keyValue','a.weapon.icon','a.weapon.affix','a.recharge.same','a.recharge.diff','a.mods','each rotation g','each buffs row','each damages row']) assert.ok(damage.includes(key),key)
})
test('简版帮助与完整教程共用版式，指令、操作、换装和别名可读',()=>{
 const showHelp=data=>render('team_damage','team_damage/team_damage_help',data)
 const quick=showHelp({quick:[{title:'#队伍伤害 甲',desc:'例子',iconSrc:'icon.webp'}]})
 assert.match(quick,/指令速查[\s\S]*icon.webp[\s\S]*#队伍伤害 甲[\s\S]*例子/)
 assert.doesNotMatch(quick,/常见问题/)
 const out=showHelp({basics:[{cmd:'基础命令'}],actions:[{code:'战技',mean:'短按',tip:'技巧'}],mods:[{code:'换专武',mean:'专属武器'}]})
 for(const key of ['未绑定','基础命令','短按','技巧','专属武器','帮助别名','常见问题']) assert.ok(out.includes(key),key)
 for(const key of ['帮助','说明','教程','用法','怎么用','怎么玩']) assert.ok(help.includes(key),key)
})
