import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
for(const id of ['abyss_team','hard_team']) {
 const base=path.join(root,'modules',id),res=path.join(base,'files','resources',id);
 const html=fs.readFileSync(path.join(res,id+'.html'),'utf8'),css=fs.readFileSync(path.join(res,id+'.css'),'utf8');
 test(id+' 正式包完整且与白名单源码逐字节一致',()=>{
  const meta=JSON.parse(fs.readFileSync(path.join(base,'module.json'),'utf8'));
  const module=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8')).modules.find(m=>m.id===id);
  const pack=fs.readFileSync(path.join(root,module.package));assert.equal(hash(pack),module.sha256);assert.equal(pack.length,module.bytes);
  const raw=JSON.parse(zlib.gunzipSync(pack));assert.equal(raw.id,id);assert.equal(raw.version,module.version);
  assert.deepEqual(raw.files.map(f=>f.path).sort(),meta.sourceFiles.slice().sort());
  for(const f of raw.files){const b=Buffer.from(f.content,'base64');assert.deepEqual(b,fs.readFileSync(path.join(base,'files',f.path)));const info=module.files.find(i=>i.path===f.path);assert.equal(hash(b),info.sha256);assert.equal(b.length,info.size);}
 });
 test(id+' 角色、账号、期次、统计来源齐全',()=>{
  for(const field of ['qq','qqname','uid','hasCk','version','generatedAt','lastUpdate','bgImage','t.count','a.name','a.face','a.star','a.level','a.cons','a.owned','配队说明','提瓦特小助手','通用榜']) assert.ok(html.includes(field),field)
  assert.ok(html.includes('{{ppath}}'+id+'/'+id+'.css'))
  assert.doesNotMatch(css,/\/root\/|C:\\Users\\/)
 })
}
import {render} from './folio-render.mjs'
const party = prefix => Array.from({length:4}, (_, i) => ({ name:prefix+i, star:5, owned:i!==3, level:90, cons:0 }))
const team = { count:4, upCount:6, downCount:4, up:party('甲'), down:party('乙'), roles:party('丙') }
test('深渊每组实际渲染上下半各四人，两个半场出场次数独立',()=>{
 const out=render('abyss_team','abyss_team/abyss_team',{floors:[{floor:12,teams:[team]}],hasCk:true})
 assert.equal((out.match(/class="actor /g)||[]).length,8)
 for (const a of [...team.up,...team.down]) assert.ok(out.includes(a.name))
 assert.match(out.replace(/<[^>]*>/g, ''),/上半阵容[\s\S]*?出场 6 次[\s\S]*甲3[\s\S]*下半阵容[\s\S]*?出场 4 次[\s\S]*乙3/)
 assert.equal((out.match(/>未持有</g)||[]).length,2)
 assert.match(out,/>0命</)
})
test('危战通用榜按分区展示四人，不标记未持有',()=>{
 const out=render('hard_team','hard_team/hard_team',{sections:[{label:'上半区',cls:'up',size:4,teams:[team]}],tips:'有效样本 3 份',hasCk:false})
 assert.equal((out.match(/class="actor /g)||[]).length,4)
 for (const word of ['上半区','丙3','通用榜','有效样本 3 份']) assert.ok(out.includes(word),word)
 assert.doesNotMatch(out,/>未持有<|>0命</)
})
