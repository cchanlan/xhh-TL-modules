import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'modules/sr_gacha/files/apps/srGachaLog.js'), 'utf8')
const code = source.replace(/^import .*$/gm, '').replace('export class srGachaLog', 'class srGachaLog') +
  '\nglobalThis.apiTest = { srGachaLog, poolFailureScope, allPoolsFailedError };'

function harness(t, fetchImpl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xhh-sr-gacha-pool-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const calls = []
  const context = {
    fs, path, crypto, md5: () => '', AbortController, AbortSignal, URL, URLSearchParams, Buffer,
    setTimeout, clearTimeout, process: { cwd: () => dir }, pluginDir: dir,
    moment: () => ({ format: () => '2026-12-24 00:00:00' }),
    plugin: class { constructor(config) { this.config = config } },
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    guardModule() {}, ensureRuntime: async () => {},
    getstoken: async () => '', findStokenEntry: () => ({}), loadStokenYaml: () => ({}),
    stokenToCookie: async () => '', cookiePart: () => '', createUser: async () => ({}),
    fetch: async (url, init) => {
      calls.push({ url: String(url), init })
      return fetchImpl(String(url), init, calls)
    },
  }
  vm.createContext(context)
  vm.runInContext(code, context, { filename: 'srGachaLog.js' })
  const app = new context.apiTest.srGachaLog()
  app.e = { user_id: 'unit-user' }
  return { app, calls, dir, api: context.apiTest }
}

test('所有池都提示请从游戏内打开时给出明确指引并停止后续请求', async (t) => {
  const h = harness(t, async () => ({
    ok: true, status: 200,
    json: async () => ({ retcode: -100, message: '请从游戏内打开参与活动' }),
    headers: { raw: () => ({}) },
  }))
  await assert.rejects(
    h.app.runUpdate('100000001', 'account_id=1;cookie_token=x'),
    e => e.code === 'XHH_GACHA_AUTH' && /游戏内打开/.test(e.message),
  )
  assert.equal(h.calls.length, 1)
})

test('首池就限流时不再连打后续池并提示稍后再试', async (t) => {
  const h = harness(t, async () => ({
    ok: true, status: 200,
    json: async () => ({ retcode: -100, message: '请求过于频繁，请稍后再试' }),
    headers: { raw: () => ({}) },
  }))
  await assert.rejects(
    h.app.runUpdate('100000001', 'account_id=1;cookie_token=x'),
    e => e.code === 'XHH_GACHA_BUSY' && /限流/.test(e.message),
  )
  assert.equal(h.calls.length, 1)
})

test('单池整体鉴权失败时保留已成功数据并不再请求后面的池', async (t) => {
  const h = harness(t, async (url) => {
    if (url.includes('pool_stat')) {
      return { ok: true, status: 200, json: async () => ({ retcode: 0, data: { cards: [] } }), headers: { raw: () => ({}) } }
    }
    if (url.includes('GachaType_AvatarUp')) {
      return { ok: true, status: 200, json: async () => ({ retcode: 0, data: { list: [], has_more: false } }), headers: { raw: () => ({}) } }
    }
    return {
      ok: true, status: 200,
      json: async () => ({ retcode: -100, message: '登录状态失效' }),
      headers: { raw: () => ({}) },
    }
  })
  const result = await h.app.runUpdate('100000001', 'account_id=1;cookie_token=x')
  assert.equal(result.pools.length, 1)
  assert.equal(result.failed, 1)
  assert.equal(h.calls.length, 3)
})

test('网络超时归为稍后重试，不误导用户重新扫码', async (t) => {
  const h = harness(t, async () => {
    const err = new Error('request failed, reason: connect ETIMEDOUT')
    err.name = 'FetchError'
    throw err
  })
  await assert.rejects(
    h.app.runUpdate('100000001', 'account_id=1;cookie_token=x'),
    e => e.code === 'XHH_GACHA_BUSY' && /连不上/.test(e.message),
  )
  assert.equal(h.calls.length, 1)
})

test('未知故障不把底层细节交给用户', async (t) => {
  const h = harness(t, async () => ({
    ok: true, status: 200,
    json: async () => ({ retcode: -502, message: 'internal-secret-detail' }),
    headers: { raw: () => ({}) },
  }))
  await assert.rejects(
    h.app.runUpdate('100000001', 'account_id=1;cookie_token=x'),
    e => !e.code && /所有卡池都拉取失败/.test(e.message),
  )
})
