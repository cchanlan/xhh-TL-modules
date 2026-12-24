import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import lodash from 'lodash'
import { buildView } from '../modules/sr_all_abyss/files/apps/srModeView.js'

const time = { year: 2026, month: 12, day: 24, hour: 2, minute: 34 }
const makeRecord = (hardMode) => ({
  has_challenge_record: true,
  battle_num: 1,
  group: { game_version: '4.8', end_time: time },
  boss_info: { name_mi18n: '贪欢的神颅', hard_mode_name_mi18n: '将杀王棋•绝境' },
  boss_record: {
    has_challenge_record: true,
    hard_mode: hardMode,
    round_num: 0,
    star_num: 3,
    challenge_time: time,
    avatars: [{ id: 1001, name: '测试角色' }],
  },
  mob_infos: [],
  mob_records: [],
})

const singleData = (hardMode) => ({
  record: makeRecord(hardMode),
  brief: { boss_stars: 3, mob_stars: 0, total_battle_num: 1 },
})

test('异相单模式按 hard_mode 选择王棋名称', () => {
  const normal = buildView('peak', singleData(false), 1)
  assert.equal(normal.boss.name, '贪欢的神颅')
  assert.equal(normal.boss.hardMode, false)

  const hard = buildView('peak', singleData(true), 1)
  assert.equal(hard.boss.name, '将杀王棋•绝境')
  assert.equal(hard.boss.hardMode, true)
})

const allSource = fs.readFileSync(new URL('../modules/sr_all_abyss/files/apps/allAbyssModule.js', import.meta.url), 'utf8')
const allContext = vm.createContext({ lodash, Character: { get: () => null } })
const start = allSource.indexOf('function processPeakData')
const end = allSource.indexOf('export function buildSections')
if (start < 0 || end < 0) throw new Error('未找到全部深渊异相处理函数')
vm.runInContext(`${allSource.slice(start, end)}\nthis.processPeakData = processPeakData;`, allContext)

const abyssData = (hardMode) => ({
  role: { nickname: '测试' },
  challenge_peak_records: [makeRecord(hardMode)],
  challenge_peak_best_record_brief: { mob_stars: 0 },
})

test('全部深渊按 hard_mode 选择王棋名称', () => {
  assert.equal(allContext.processPeakData(abyssData(false)).bossName, '贪欢的神颅')
  assert.equal(allContext.processPeakData(abyssData(true)).bossName, '将杀王棋•绝境')
})
