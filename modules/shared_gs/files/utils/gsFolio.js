import fs from 'node:fs'
import path from 'node:path'
import { pluginDir, toFileUrl } from './pluginConfig.js'

const weaponRoot = path.join(pluginDir, '..', 'miao-plugin', 'resources', 'meta-gs', 'weapon')
const weaponTypes = ['sword', 'claymore', 'bow', 'polearm', 'catalyst']

// 米游社图标会裁掉武器两端，优先用同名祈愿立绘；素材不全时保留原图。
export function weaponArt(name) {
  if (!name || typeof name !== 'string' || /[\\/:\0]/.test(name) || name === '..' || name === '.') return null
  for (const type of weaponTypes) {
    const file = path.join(weaponRoot, type, name, 'gacha.webp')
    if (fs.existsSync(file)) return { img: toFileUrl(file), tilt: type !== 'catalyst' }
  }
  return null
}

const number = n => Number.isFinite(n) ? n.toLocaleString('en-US') : '—'
export function teamMetrics(teams, isPair, hasCk, tips) {
  const groups = teams.map(t => isPair ? [...t.up, ...t.down] : t.roles)
  const names = new Set(groups.flat().map(a => a.id))
  const ready = groups.filter(group => group.length === (isPair ? 8 : 4) && group.every(a => a.owned)).length
  const sample = String(tips || '').match(/(?:总)?有效样本\s*[:：]?\s*([\d,]+)\s*份/)
  return [
    [isPair ? '双队方案' : '推荐阵容', teams.length, isPair ? '组' : '队'],
    ['涉及角色', names.size, '名'],
    hasCk ? [isPair ? '可组方案' : '可组队伍', ready, isPair ? '组' : '队'] : ['排序方式', '热度', ''],
    ['有效样本', sample ? number(Number(sample[1].replace(/,/g, ''))) : '—', sample ? '份' : ''],
  ]
}
