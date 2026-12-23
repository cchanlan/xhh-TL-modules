import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {resolveWikiName} from '../modules/gs_wiki/files/utils/gsWikiNames.js'
const root=fileURLToPath(new URL('../',import.meta.url))
const source=fs.readFileSync(path.join(root,'modules/gs_wiki/files/utils/gsWikiClient.js'),'utf8')
const bundled=JSON.parse(fs.readFileSync(path.join(root,'modules/gs_wiki/files/resources/gs_wiki/index.json'),'utf8'))
function client({saved,bundle=bundled,remote=bundled,badBundle=false}={}) {
 let cache=saved,requests=0
 const js=source.replace(/^import .*\n/gm,'').replace(/^export /gm,'').replace("new URL('../resources/gs_wiki/index.json', import.meta.url)","'bundled-index'")
 const build=new Function('fs','config','fetch','cacheEpoch','cacheName','readCache','writeCache',js+';return {selectWikiIndex,getWikiIndex,refreshWikiIndex}')
 const api=build({readFile:async()=>badBundle?'bad-json':JSON.stringify(bundle)},()=>({}),async()=>{requests++;const bytes=Buffer.from(JSON.stringify(remote));return {ok:true,status:200,arrayBuffer:async()=>bytes}},()=>0,()=>'',async()=>structuredClone(cache),async(_,value)=>{cache=structuredClone(value)})
 return {...api,requests:()=>requests,cache:()=>cache}
}
const revision=(at,extra={})=>({...bundled,updatedAt:at,...extra})
for(const [title,base,saved,expected] of [
 ['旧磁盘缓存不能覆盖新内置目录',revision(20),revision(10),20],
 ['较新下载目录不被较旧内置目录盖掉',revision(20),revision(30),30],
 ['同修订保留下载标记',revision(20),revision(20,{repositoryFetchedAt:99}),20],
 ['损坏缓存回退内置目录',revision(20),{entries:[]},20],
 ['无效内置目录仍可使用有效缓存',null,revision(30),30],
])test(title,()=>{const api=client();const selected=api.selectWikiIndex(base,saved);assert.equal(selected.updatedAt,expected);if(saved?.repositoryFetchedAt)assert.equal(selected.repositoryFetchedAt,99)})
test('两个目录均无效时明确失败',()=>assert.throws(()=>client().selectWikiIndex(null,{}),/Invalid bundled wiki index/))
test('真实加载流程优先新内置目录，纯本地解析不访问网络',async()=>{const api=client({saved:revision(1),bundle:revision(2)});assert.equal((await api.getWikiIndex(true)).updatedAt,2);assert.equal(api.requests(),0)})
test('内置JSON损坏时保留有效磁盘目录',async()=>{const api=client({saved:revision(3),badBundle:true});assert.equal((await api.getWikiIndex(true)).updatedAt,3)})
test('旧远程修订不能回滚新内置目录和查询别名',async()=>{const api=client({saved:revision(1),bundle:revision(3),remote:revision(2,{entries:[bundled.entries[0]]})});const result=await api.refreshWikiIndex();assert.equal(result.updatedAt,3);assert.equal(result.entries.length,bundled.entries.length);assert.equal(api.cache().updatedAt,3);assert.equal(api.requests(),1)})
test('较新远程修订可更新并持久化且不修改原对象',async()=>{const remote=revision(4);const before=JSON.stringify(remote);const api=client({bundle:revision(3),remote});assert.equal((await api.refreshWikiIndex()).updatedAt,4);assert.equal(api.cache().updatedAt,4);assert.equal(JSON.stringify(remote),before)})
test('坏远程目录不覆盖已有有效目录',async()=>{const api=client({saved:revision(5),remote:{schema:1}});await assert.rejects(api.refreshWikiIndex(),/Invalid resource repository index/);assert.equal(api.cache().updatedAt,5)})
test('7.3的三个武器与两套圣遗物解除未实装并使用正式路径',()=>{for(const id of ['weapon-12438','weapon-12517','weapon-15517','artifact-15049','artifact-15050']){const row=bundled.entries.find(e=>e.id===id);assert.ok(row,id);assert.equal(row.unreleased,false,id);assert.equal(row.version,'7.3',id)}})
test('两把新长柄保留未实装和暂名，不捏造源站正式名称',()=>{for(const id of ['weapon-13518','weapon-13519']){const row=bundled.entries.find(e=>e.id===id);assert.equal(row.unreleased,true);assert.equal(row.version,'7.3.50');assert.equal(row.provisionalName,true);assert.equal(row.raw.zh,'武器-长柄');assert.match(row.name,/（暂名）$/);assert.equal(row.raw.type,'WEAPON_POLE')}})
for(const [name,id] of [['萍末专武','weapon-13518'],['钟离新专武','weapon-13519']])test(name+'能唯一定位且带武器分类仍可查询',async()=>{for(const category of ['', '武器'])assert.deepEqual((await resolveWikiName(bundled,name,category)).map(e=>e.id),[id])})
test('钟离原专武与女皇专武不被新增条目覆盖',async()=>{assert.equal((await resolveWikiName(bundled,'钟离专武'))[0]?.name,'贯虹之槊');assert.equal((await resolveWikiName(bundled,'女皇专武'))[0]?.name,'银昼')})
test('目录没有重复编号，武器数与实际一致',()=>{assert.equal(new Set(bundled.entries.map(e=>e.id)).size,bundled.entries.length);assert.equal(bundled.categories.find(c=>c.id==='5').count,bundled.entries.filter(e=>e.categories.includes('5')).length)})
test('新增查询同步目录提示及两仓README，帮助由同源清单生成',()=>{const app=fs.readFileSync(path.join(root,'modules/gs_wiki/files/apps/gsWiki.js'),'utf8'),readme=fs.readFileSync(path.join(root,'README.md'),'utf8');for(const name of ['萍末专武','钟离新专武']){assert.ok(app.includes('#'+name));assert.ok(readme.includes('#'+name))}})

test('7.3.51 两名淋蚀魔物与两条 7.3 正式敌人可唯一定位',async()=>{
  for(const [name,id,unreleased,version] of [
    ['淋蚀侵吞兽','monster-22160101',true,'7.3.51'],
    ['淋蚀噬灭兽','monster-22170101',true,'7.3.51'],
    ['永恒超验统辖矩阵','monster-29170101',false,'7.3'],
    ['嵌合海盘兽','monster-26311001',false,'7.3'],
  ]){
    const row=bundled.entries.find(e=>e.id===id);
    assert.ok(row,name);
    assert.equal(row.name,name);
    assert.equal(row.unreleased,unreleased);
    assert.equal(row.version,version);
    assert.deepEqual((await resolveWikiName(bundled,name,'敌人')).map(e=>e.id),[id]);
  }
  assert.equal(bundled.categories.find(c=>c.id==='6').count,bundled.entries.filter(e=>e.categories.includes('6')).length);
})
