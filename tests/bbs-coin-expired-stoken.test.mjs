import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'modules/bbs_coin/files/utils/bbsCoinClient.js'), 'utf8')
const strip = value => value
  .replace(/^import[\s\S]*?from [^\n]+\n/gm, '')
  .replace(/^export default .*$/gm, '')
  .replace(/^export \{.*$/gm, '')
  .replace(/export (async )?function/g, '$1function')

function harness(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbs-expired-token-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  let createUserCalls = 0
  const files = options.files || []
  const state = options.state || (() => 'expired')
  const ctx = {
    fs,
    path,
    process,
    console,
    pluginDir: dir,
    YAML: { parse: text => JSON.parse(text), stringify: value => JSON.stringify(value) },
    logger: { mark() {}, error() {}, debug() {} },
    config: () => ({}),
    getStokenCandidateFiles: () => files,
    getStokenDirs: () => [],
    DEFAULT_GSUID_DB_CANDIDATES: [],
    resolveConfiguredPaths: () => [],
    withReadonlyDb: async () => [],
    getSqliteDriver: async () => ({ name: 'test' }),
    sqliteUnavailableMessage: () => 'sqlite not used',
    getDeletedMap: () => ({}),
    removeDeleted() {},
    fingerprintStoken: token => crypto.createHash('sha256').update(String(token)).digest('hex'),
    createUser: async () => { createUserCalls++; return { mysUsers: {} } },
    getAliveMysIds: async () => options.bind || { hasRow: false, ids: new Set() },
    hasRuntimeBinding: () => false,
    cookiePart(cookie = '', key) {
      const match = String(cookie).match(new RegExp(`(?:^|;)\\s*${key}=([^;]+)`))
      return match?.[1] || ''
    },
    fetch: async url => {
      const token = new URL(url).searchParams.get('stoken') || ''
      const result = state(token)
      if (result === 'expired') return { ok: true, json: async () => ({ retcode: -100, message: '登录状态失效' }) }
      if (result === 'live') return { ok: true, json: async () => ({ retcode: 0, message: 'OK' }) }
      return { ok: true, json: async () => ({ retcode: 12345, message: '暂时不可用' }) }
    },
    AbortSignal,
    URL,
    setTimeout,
  }
  vm.createContext(ctx)
  vm.runInContext(strip(source) + ';globalThis.api={expiredAccountResult,listBbsAccounts,readExpiredStokens};', ctx)
  return { ctx, api: ctx.api, dir, get createUserCalls() { return createUserCalls } }
}

const token = (value, sid = '11') => `stuid=${sid};stoken=v2_${value};mid=mid-${sid};`

test('只在所有候选均被 passport 明确判失效后持久排除，并仅保存指纹', async t => {
  const h = harness(t)
  const account = {
    stuid: '11', ownerQq: 'owner-a', owners: ['owner-a', 'owner-b'],
    cookie: token('dead-a'), alts: [{ cookie: token('dead-b') }],
  }
  const result = await h.api.expiredAccountResult(account, null, [account.cookie, ...account.alts.map(item => item.cookie)])
  assert.equal(result.authState, 'expired')
  assert.equal(result.cleanedStokens, 2)
  const saved = fs.readFileSync(path.join(h.dir, 'data', 'bbs_coin_expired_stokens.yaml'), 'utf8')
  assert.doesNotMatch(saved, /dead-a|dead-b/)
  for (const owner of ['owner-a', 'owner-b']) {
    const map = JSON.parse(saved)
    assert.equal(map[owner]['11'].length, 2)
  }
  assert.equal(fs.statSync(path.join(h.dir, 'data', 'bbs_coin_expired_stokens.yaml')).mode & 0o777, 0o600)
})

test('unknown/network state is retained and not marked expired', async t => {
  const h = harness(t, { state: () => 'unknown' })
  const account = { stuid: '11', ownerQq: 'owner', cookie: token('unknown'), alts: [] }
  const result = await h.api.expiredAccountResult(account, null, [account.cookie])
  assert.equal(result.authState, 'unknown')
  assert.equal(result.cleanedStokens, undefined)
  assert.equal(fs.existsSync(path.join(h.dir, 'data', 'bbs_coin_expired_stokens.yaml')), false)
})

test('清理清单损坏时保留原文件并明确报告未清理', async t => {
  const h = harness(t)
  const file = path.join(h.dir, 'data', 'bbs_coin_expired_stokens.yaml')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'malformed registry')
  const account = { stuid: '11', ownerQq: 'owner', cookie: token('dead'), alts: [] }
  const result = await h.api.expiredAccountResult(account, null, [account.cookie])
  assert.equal(result.cleanupFailed, true)
  assert.equal(result.cleanedStokens, undefined)
  assert.equal(fs.readFileSync(file, 'utf8'), 'malformed registry')
})

test('仍有效的候选令全账号保留，不会误清理其他失效候选', async t => {
  const h = harness(t, { state: value => value === 'v2_live-alt' ? 'live' : 'expired' })
  const account = { stuid: '11', ownerQq: 'owner', cookie: token('dead'), alts: [{ cookie: token('live-alt') }] }
  const result = await h.api.expiredAccountResult(account, null, [account.cookie, ...account.alts.map(item => item.cookie)])
  assert.equal(result.authState, 'scope')
  assert.equal(result.cleanedStokens, undefined)
  assert.equal(fs.existsSync(path.join(h.dir, 'data', 'bbs_coin_expired_stokens.yaml')), false)
})

test('签到候选排除已确认失效的 stoken，但新扫码凭据仍可用', async t => {
  const fileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbs-stoken-yaml-'))
  t.after(() => fs.rmSync(fileDir, { recursive: true }))
  const file = path.join(fileDir, 'owner.yaml')
  fs.writeFileSync(file, JSON.stringify({
    old: { stuid: '11', stoken: 'v2_dead', mid: 'mid-11' },
    fresh: { stuid: '11', stoken: 'v2_fresh', mid: 'mid-11' },
  }))
  const h = harness(t, { files: [file] })
  const result = await h.api.expiredAccountResult(
    { stuid: '11', ownerQq: 'owner', cookie: token('dead'), alts: [] }, null, [token('dead')],
  )
  assert.equal(result.cleanedStokens, 1)
  const accounts = await h.api.listBbsAccounts('owner', null, { mysUsers: {} })
  assert.equal(accounts.length, 1)
  assert.match(accounts[0].cookie, /stoken=v2_fresh/)
})

test('权威绑定库将解绑的 YAML 账号直接排除，复用绑定快照避免重复读取', async t => {
  const fileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbs-unbound-yaml-'))
  t.after(() => fs.rmSync(fileDir, { recursive: true }))
  const file = path.join(fileDir, 'owner.yaml')
  fs.writeFileSync(file, JSON.stringify({
    unbound: { stuid: '11', stoken: 'v2_unbound', mid: 'mid-11' },
    bound: { stuid: '22', stoken: 'v2_bound', mid: 'mid-22' },
  }))
  const h = harness(t, { files: [file], bind: { hasRow: true, ids: new Set(['22']) } })
  const accounts = await h.api.listBbsAccounts('owner', null, { mysUsers: {} })
  assert.equal(JSON.stringify(accounts.map(item => item.stuid)), JSON.stringify(['22']))
  assert.equal(h.createUserCalls, 0)
})
