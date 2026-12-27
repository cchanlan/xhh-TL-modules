import test from 'node:test'
import assert from 'node:assert/strict'
import { peakPayload } from '../modules/sr_all_abyss/files/apps/srModeView.js'

const character = {
  get(id) {
    return Number(id) === 1306 ? { name: '花火', abbr: '花火' } : null
  },
}

function responseWithAvatar(avatar) {
  return {
    challenge_peak_records: [{
      has_challenge_record: true,
      boss_record: { avatars: [] },
      mob_infos: [{ name: '骑士（一）' }],
      mob_records: [{ avatars: [avatar] }],
    }],
    challenge_peak_best_record_brief: {},
  }
}

test('异相战报按角色 ID 补全未带名字的花火', () => {
  const payload = peakPayload(responseWithAvatar({ id: 1306, level: 80 }), character)
  assert.equal(payload.record.mob_records[0].avatars[0].name, '花火')
  assert.equal(payload.record.mob_records[0].avatars[0].abbr, '花火')
})

test('异相战报保留接口已有的角色名', () => {
  const payload = peakPayload(responseWithAvatar({ id: 1306, name: '花火Pro' }), character)
  assert.equal(payload.record.mob_records[0].avatars[0].name, '花火Pro')
})
