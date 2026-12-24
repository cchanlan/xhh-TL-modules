import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'modules/solver/files/apps/solverDeploy.js'), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')

const validFiles = {
  'server.py': '"""geetest solver"""\nfrom http.server import ThreadingHTTPServer\n',
  'w.py': 'def generate_w():\n    return "w"\n',
  'start.sh': '#!/bin/bash\nexec python3 server.py\n',
  'requirements.txt': 'bili-ticket-gt-python==0.2.5\npycryptodome>=3.19\n',
}

function harness(t, { execFile: execImpl, fetch: fetchImpl, files } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xhh-solver-fallback-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  if (files) {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(dir, rel)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content)
    }
  }
  const execCalls = []
  const fetched = []
  const ctx = {
    fs, path, Buffer, URL, URLSearchParams, AbortController, AbortSignal, setTimeout, clearTimeout,
    process: { ...process, cwd: () => dir },
    pluginDir: dir,
    console,
    logger: { mark() {}, error() {} },
    plugin: class {},
    guardModule() {},
    quoteEnabled: () => true,
    config: () => ({ auto_verify_addr: 'https://mys.zvmiy.top/solve', auto_verify_token: 'public-token' }),
    patchUserConfig() {},
    pm2: async () => ({ ok: true, out: '' }),
    pm2Jlist: async () => [],
    hasPm2: async () => true,
    ensurePm2: async () => ({ ok: true }),
    pm2HasProcess: async () => false,
    launcherInfo: () => ({ kind: 'pm2', isolated: false }),
    isPublicSolverAddr: () => true,
    solverSettings: (c) => ({ address: c.auto_verify_addr, token: c.auto_verify_token }),
    solverRequest: (s, _p, method, url) => ({ url, options: { method, headers: s.token ? { Authorization: `Bearer ${s.token}` } : {} } }),
    promisify: (fn) => fn,
    execFile: async (cmd, args, opts) => {
      execCalls.push({ cmd, args, opts })
      if (execImpl) return execImpl(cmd, args, opts, execCalls)
      throw new Error('unexpected exec ' + cmd)
    },
    fetch: async (url, opts) => {
      fetched.push({ url: String(url), opts })
      if (fetchImpl) return fetchImpl(String(url), opts)
      return { ok: false, status: 404, text: async () => '', json: async () => null }
    },
  }
  vm.createContext(ctx)
  vm.runInContext(source + ';globalThis.api={fetchSolver,downloadSolverFiles,isOwnGitRepo,validSolverFiles}', ctx)
  return { ...ctx.api, api: ctx.api, dir, execCalls, fetched }
}

test('插件没有自己的 .git 时不查 git remote，避免把宿主仓库 origin 当插件 remote', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xhh-host-repo-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, '.git'))
  const plugin = path.join(dir, 'plugins', 'xhh-TL')
  fs.mkdirSync(plugin, { recursive: true })
  // 把插件目录换成宿主仓库里的子目录
  const ctx = vm.createContext({
    fs, path, Buffer, URL, URLSearchParams, AbortController, AbortSignal, setTimeout, clearTimeout,
    process, pluginDir: plugin, console, logger: { mark() {}, error() {} }, plugin: class {}, guardModule() {},
    config: () => ({}), promisify: (fn) => fn, execFile: async () => assert.fail('不应执行 git'),
    fetch: async () => assert.fail('不应发请求'), isPublicSolverAddr: () => true,
    solverSettings: () => ({}), solverRequest: () => ({ url: '', options: {} }),
  })
  vm.runInContext(source + ';globalThis.api={fetchSolver,isOwnGitRepo}', ctx)
  assert.equal(await ctx.api.isOwnGitRepo(), false)
  const result = await ctx.api.fetchSolver()
  assert.equal(result.ok, false)
  assert.equal(result.msg, '插件目录不是 git 仓库（插件市场/ZIP 安装）')
})

test('独立 git 仓库 remote 没有 solver 分支时给出明确原因并保留 refspec', async (t) => {
  const h = harness(t, {
    execFile: async (cmd, args) => {
      if (args.includes('--show-toplevel')) return { stdout: h.dir + '\n', stderr: '' }
      if (args[0] === 'remote') return { stdout: 'origin\n', stderr: '' }
      if (args[0] === 'fetch') {
        const err = new Error('Command failed: git fetch')
        err.stderr = 'fatal: couldn\'t find remote ref solver\n'
        throw err
      }
      throw new Error('unexpected git ' + args.join(' '))
    },
  })
  fs.mkdirSync(path.join(h.dir, '.git'))
  assert.equal(await h.api.isOwnGitRepo(), true)
  const r = await h.api.fetchSolver()
  assert.equal(r.ok, false)
  assert.match(r.msg, /origin（没有 solver 分支）/)
  const fetchCall = h.execCalls.find(c => c.args[0] === 'fetch')
  assert.deepEqual([...fetchCall.args], ['fetch', '--depth=1', 'origin', 'solver:refs/remotes/origin/solver'])
})

test('git 不可用时通过官方直链下载 solver 文件并写出', async (t) => {
  const h = harness(t, {
    fetch: async (url) => {
      const file = Object.keys(validFiles).find((f) => url.endsWith('/' + f) || url.endsWith('/' + f + '?ref=solver'))
      if (!url.includes('gitee.com') || !file) return { ok: false, status: 404, text: async () => '', json: async () => null }
      return { ok: true, status: 200, text: async () => validFiles[file], json: async () => null }
    },
  })
  const first = await h.api.downloadSolverFiles()
  assert.equal(first.ok, true)
  assert.equal(first.source, 'Gitee')
  assert.equal(first.changed, true)
  for (const [file, content] of Object.entries(validFiles)) {
    assert.equal(fs.readFileSync(path.join(h.dir, 'service', 'geetest', file), 'utf8'), content)
  }
  assert.equal(h.fetched.length, 4)
  const second = await h.api.downloadSolverFiles()
  assert.equal(second.ok, true)
  assert.equal(second.changed, false)
})

test('直链返回 HTML 或坏文件时自动换下一个源，并支持 GitCode base64 接口', async (t) => {
  const h = harness(t, {
    fetch: async (url) => {
      if (url.includes('gitee.com') || url.includes('raw.githubusercontent.com')) {
        return { ok: true, status: 200, text: async () => '<!DOCTYPE html><html>blocked</html>', json: async () => null }
      }
      if (url.includes('api.gitcode.com')) {
        const file = Object.keys(validFiles).find((f) => url.includes('/' + f + '?ref=solver'))
        if (!file) return { ok: false, status: 404, json: async () => null, text: async () => '' }
        return {
          ok: true,
          status: 200,
          json: async () => ({ encoding: 'base64', content: Buffer.from(validFiles[file]).toString('base64') }),
          text: async () => '',
        }
      }
      return { ok: false, status: 404, json: async () => null, text: async () => '' }
    },
  })
  const r = await h.api.downloadSolverFiles()
  assert.equal(r.ok, true)
  assert.equal(r.source, 'GitCode')
  assert.equal(r.changed, true)
  assert.match(fs.readFileSync(path.join(h.dir, 'service', 'geetest', 'server.py'), 'utf8'), /ThreadingHTTPServer/)
})
