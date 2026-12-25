import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const src = fs.readFileSync(new URL('../modules/shared_account/files/utils/runtimePatch.js', import.meta.url), 'utf8')
const code = src
  .replace(/^import .*$/gm, '')
  .replace(/^export async function /gm, 'async function ')
  .replace(/^export \{.*\}$/gm, '')
  .replace(/^export default .*$/gm, '') +
  '\nglobalThis.__runtimePatchTest = { ensureRuntime }'

function load() {
  const context = {
    console,
    queryMention: () => null,
    createUser: async () => ({ getUid: async () => '100' }),
    hasRuntimeBinding: async () => false,
    LiteMysApi: class {},
    getServer: () => ({}),
    resolveGame: () => 'gs',
    cookiePart: () => '',
    stokenToCookie: async () => '',
    findStokenEntry: () => null,
  }
  vm.createContext(context)
  vm.runInContext(code, context, { filename: 'runtimePatch.js' })
  return context.__runtimePatchTest
}

test('Elia 的 Runtime 原型只读 getter 下 ensureRuntime 仍能覆盖 getMysApi/getMysInfo', async () => {
  class RuntimeLike {
    constructor() {
      this._svc = new Map()
      this.MysInfo = { init() {} }
    }
    get getMysInfo() { return async () => ({ uid: '100', ckInfo: { ck: 'ck' } }) }
    get getUid() { return async () => '100' }
    get getMysApi() { return async () => 'system' }
    get createMysApi() { return () => 'system' }
  }
  const { ensureRuntime } = load()
  const runtime = new RuntimeLike()
  const e = { runtime, user: { getUid: async () => '100' }, isSr: false }
  const out = await ensureRuntime(e, { game: 'gs' })
  assert.equal(out, runtime)
  assert.equal(typeof runtime.getMysApi, 'function')
  assert.equal(typeof runtime.createMysApi, 'function')
  assert.equal(typeof runtime.getMysInfo, 'function')
  assert.equal(typeof runtime.getUid, 'function')
  const fn = runtime.getMysApi
  await ensureRuntime(e, { game: 'gs' })
  assert.equal(runtime.getMysApi, fn)
})

test('没有 Elia getter 的普通 Runtime 仍然照常补丁', async () => {
  const { ensureRuntime } = load()
  const runtime = { MysInfo: { init() {} } }
  const e = { runtime, user: { getUid: async () => '100' } }
  await ensureRuntime(e, { game: 'gs' })
  assert.equal(typeof runtime.getMysApi, 'function')
  assert.equal(typeof runtime.createMysApi, 'function')
})
