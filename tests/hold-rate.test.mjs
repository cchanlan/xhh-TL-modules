import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=path.join(root,'modules','hold_rate');
const res=path.join(base,'files','resources','hold_rate');
const html=fs.readFileSync(path.join(res,'hold_rate.html'),'utf8');
const css=fs.readFileSync(path.join(res,'hold_rate.css'),'utf8');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
test('持有率正式包与清单及源码逐字节一致',()=>{
 const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
 const m=catalog.modules.find(m=>m.id==='hold_rate'),meta=JSON.parse(fs.readFileSync(path.join(base,'module.json'),'utf8'));
 const bytes=fs.readFileSync(path.join(root,m.package));assert.equal(hash(bytes),m.sha256);assert.equal(bytes.length,m.bytes);
 const raw=JSON.parse(zlib.gunzipSync(bytes));assert.equal(raw.id,m.id);assert.equal(raw.version,m.version);assert.deepEqual(raw.files.map(f=>f.path).sort(),meta.sourceFiles.slice().sort());
 for(const f of raw.files){const b=Buffer.from(f.content,'base64');assert.deepEqual(b,fs.readFileSync(path.join(base,'files',f.path)));const info=m.files.find(i=>i.path===f.path);assert.equal(hash(b),info.sha256);assert.equal(b.length,info.size);}
});

import { render, source } from './folio-render.mjs'
const chars = [{name:'甲',rate:100.5,rateText:'100.50',owned:true},{name:'乙',rate:-1,rateText:'-1.00',owned:false}]
const chart = hasCk => render('hold_rate','hold_rate/hold_rate',{groups:[{star:5,chars,count:2}],hasCk})
test('持有率按深渊样本分组，保留账号、来源、版本与更新时间',()=>{
 for(const key of ['qq','qqname','uid','hasCk','version','generatedAt','lastUpdate','深渊统计','提瓦特小助手','持有率降序','each groups g','g.count','each g.chars a','a.name','a.face','a.star','a.rateText','a.owned']) assert.ok(html.includes(key),key)
 const app=source('hold_rate','apps/holdRate.js')
 assert.ok(app.includes('built.total - ownedCount'))
 assert.ok(app.includes('hasCk ? ownedCount'))
})
test('无绑定时为通用榜，个人榜单独标记持有状态',()=>{
 const out=chart(false)
 assert.match(out,/通用榜/)
 assert.doesNotMatch(out,/class="(?:absent-mark|check)"/)
 assert.match(chart(true),/class="check"[\s\S]*class="absent-mark">未持有/)
})
test('只限制进度条宽度，原百分比和精度保留',()=>{
 const out=chart(true)
 assert.match(out,/100\.50[\s\S]*width:100%[\s\S]*-1\.00[\s\S]*width:0%/)
 assert.doesNotMatch(css,/\.absent\s*\{[^}]*opacity:/)
})
