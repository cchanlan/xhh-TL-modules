import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const css=fs.readFileSync(path.join(root,'modules/sr_all_abyss/files/resources/sr_all_abyss.css'),'utf8');

test('星轨桌面随实有节点数排成一行，角色保持四列',()=>{
 assert.match(css,/\.nodes\{display:grid;grid-template-columns:repeat\(var\(--cols\),minmax\(0,1fr\)\)/)
 assert.match(css,/\.party\{display:grid;grid-template-columns:repeat\(4,/)
 assert.match(css,/body\{width:2400rem/)
})
test('手机战绩逐节点纵排，仲裁也使用单列',()=>{
 assert.match(css,/body\.sr-mobile\{width:960rem/)
 assert.match(css,/\.sr-mobile \.nodes,\.sr-mobile #peak \.nodes\{grid-template-columns:1fr/)
})
