import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after } from 'node:test'
import template from 'art-template'

const modules = fileURLToPath(new URL('../modules/', import.meta.url))
// 模拟模块合并后的安装结构，用真实 include 和公共模板，不依赖机器人运行目录。
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-test-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))
export const source = (id, file) => fs.readFileSync(path.join(modules, id, 'files', file), 'utf8')
export function render(id, name, data = {}) {
  for (const mod of ['shared_gs', id]) {
    const dir = path.join(modules, mod, 'files/resources')
    for (const rel of JSON.parse(fs.readFileSync(path.join(modules, mod, 'module.json'))).sourceFiles) {
      if (!rel.startsWith('resources/') || !rel.endsWith('.html')) continue
      const target = path.join(root, rel)
      if (fs.existsSync(target)) continue
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(path.join(dir, rel.slice('resources/'.length)), target)
    }
  }
  const tplFile = path.join(root, 'resources', name + '.html')
  return template(tplFile, { scalePx: 1, theme: 'light', ppath: './', metrics: [], ...data, tplFile })
}
