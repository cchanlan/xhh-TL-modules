import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
import { source } from './folio-render.mjs'
const base = source('shared_gs', 'resources/folio/base.css')
const sheets = ['role_combat', 'mini_role_combat', 'abyss_team', 'hard_team', 'hold_rate', 'gs_all_abyss', 'team_damage', 'team_damage_help']
for (const name of sheets) test(name + ' 引用公共图鉴布局并继承原神主题和自选背景', () => {
  const mod = name === 'mini_role_combat' ? 'role_combat' : name === 'team_damage_help' ? 'team_damage' : name
  const html = source(mod, `resources/${mod}/${name}.html`)
  const css = source(mod, `resources/${mod}/${name === 'team_damage_help' ? mod : name}.css`)
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'modules', mod, 'module.json')))
  assert.ok(meta.dependencies.includes('shared_gs'))
  if (mod === 'gs_all_abyss') assert.match(css, /body\.theme-dark\{--ink:/)
  else assert.ok(html.includes('{{ppath}}folio/base.css'))
  for (const key of ['folio/sky.html', 'theme-{{theme', 'bgImage', '{{ppath}}'+mod+'/']) assert.ok(html.includes(key), key)
  for (const text of [html, css, base]) assert.doesNotMatch(text, /file:\/\/\/|[A-Z]:\\Users\\|\/root\/|\b\d{9,12}\b/)
})
test('图鉴底色与深色主题、天空岛渐隐和背景层完整', () => {
  assert.match(base, /body\.theme-dark\{--ink:/)
  assert.match(base, /\.theme-dark main\{background:/)
  assert.match(base, /\.theme-dark \.scene\{opacity:/)
  assert.match(base, /\.scene[^}]*mask-image:/)
  assert.match(base, /main\{[^}]*overflow:hidden/)
})
import zlib from 'node:zlib';
import crypto from 'node:crypto';
for(const id of ['shared_gs','abyss_team','gs_all_abyss','hard_team','hold_rate','role_combat','sr_all_abyss','team_damage'])test(id+' 图鉴正式包与源码完全一致',()=>{
 const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8')),m=catalog.modules.find(m=>m.id===id),meta=JSON.parse(fs.readFileSync(path.join(root,'modules',id,'module.json'),'utf8'));const b=fs.readFileSync(path.join(root,m.package));assert.equal(crypto.createHash('sha256').update(b).digest('hex'),m.sha256);assert.equal(b.length,m.bytes);const pack=JSON.parse(zlib.gunzipSync(b));assert.equal(pack.version,m.version);assert.equal(pack.id,id);assert.deepEqual(pack.files.map(f=>f.path).sort(),meta.sourceFiles.slice().sort());for(const f of pack.files){const bytes=Buffer.from(f.content,'base64');assert.deepEqual(bytes,fs.readFileSync(path.join(root,'modules',id,'files',f.path)));const entry=m.files.find(e=>e.path===f.path);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),entry.sha256);}
});
