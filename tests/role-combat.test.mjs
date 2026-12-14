import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const resources=path.join(root,'modules','role_combat','files','resources','role_combat');
const html=fs.readFileSync(path.join(resources,'role_combat.html'),'utf8');
const css=fs.readFileSync(path.join(resources,'role_combat.css'),'utf8');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
test('幻想角色正式包与白名单源码字节和哈希一致',()=>{
 const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
 const m=catalog.modules.find(m=>m.id==='role_combat');
 const bytes=fs.readFileSync(path.join(root,m.package));
 assert.equal(hash(bytes),m.sha256);assert.equal(bytes.length,m.bytes);
 const raw=JSON.parse(zlib.gunzipSync(bytes));
 assert.equal(raw.id,m.id);assert.equal(raw.version,m.version);
 const meta=JSON.parse(fs.readFileSync(path.join(root,'modules','role_combat','module.json'),'utf8'));
 assert.deepEqual(raw.files.map(f=>f.path).sort(),meta.sourceFiles.slice().sort());
 for(const f of raw.files){
  const content=Buffer.from(f.content,'base64');
  assert.deepEqual(content,fs.readFileSync(path.join(root,'modules','role_combat','files',f.path)));
  const info=m.files.find(item=>item.path===f.path);assert.equal(hash(content),info.sha256);assert.equal(content.length,info.size);
 }
});

import { render, source } from './folio-render.mjs'
const cast = {month:'2026-10',elements:['hydro'],elementNames:{hydro:'水'},opening:[],invite:[],available:[],roster:[],rosterCount:0,monsters:[]}
const show = data => render('role_combat','role_combat/role_combat',{...cast,...data})
test('幻想角色未登录与指定月份无数据有明确提示',()=>{
 const out=show({ckMissing:true,requestedMonth:'2026-11',fallback:true})
 for(const word of ['2026-11','暂无数据','#扫码登录','暂无符合条件的角色','Alioth.wiki']) assert.ok(out.includes(word),word)
 for(const key of ['queryUser','queryUid','version','generatedAt','m.stage','m.enemies','en.name','c.name','c.face','c.elemName','c.star']) assert.ok(html.includes(key),key)
})
test('开幕试用、特邀名单与限制元素名册独立展示',()=>{
 const trial={id:1,name:'试演者',trial:true,level:80,elem:'hydro',star:5}
 const out=show({opening:[trial],invite:[{...trial,id:2,name:'客人',trial:false}],filterApplied:true,roster:[{elem:'hydro',label:'水',members:[trial]}],rosterCount:1})
 assert.match(out,/开幕角色[\s\S]*>试用<[\s\S]*客人[\s\S]*限制元素名册[\s\S]*试演者/)
 assert.doesNotMatch(out.split('限制元素名册').at(-1),/特邀|客人/)
 const app=source('role_combat','apps/role_combat.js')
 for(const key of ['userChar.elem === c.elem','level >= 70','data.elements.map','filteredAvailable.filter(c => c.elem === elem)','own.level < 80']) assert.ok(app.includes(key),key)
})
test('小幻想优先完整立绘，助演不借用本人装备',()=>{
 const actor={id:1,type:1,name:'甲',weapon:{img:'icon.png'},art:{img:'full.webp',tilt:true},star:4,cons:0}
 const out=render('role_combat','role_combat/mini_role_combat',{stages:[{avatars:[actor,{...actor,typeLabel:'助演',type:3}],enemies:[]}]})
 assert.equal((out.match(/full\.webp/g)||[]).length,1)
 assert.doesNotMatch(out,/icon\.png/)
 assert.match(out,/助演/)
 assert.match(source('role_combat','resources/role_combat/mini_role_combat.css'),/img\.weapon\{object-fit:contain/)
})
