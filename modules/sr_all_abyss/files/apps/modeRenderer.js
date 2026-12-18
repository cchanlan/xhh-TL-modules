/**
 * 星铁单模式战绩：出图入口。
 * 视觉沿用「星铁图鉴」的深空底色、金色标签、无外框卡片和星轨页眉，
 * 只借排版语言，不复制图鉴字段；星启模式单独角标。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { pluginDir } from '../utils/pluginConfig.js'
import { renderTpl } from '../utils/render.js'
import { buildView, elemIcon, timeCalc } from './srModeView.js'

export {
  MODE_CONFIG,
  elemIcon,
  timeCalc,
  splitFloorName,
  pickFloors,
  peakPayload,
  collectAvatars,
  buildView,
} from './srModeView.js'

export async function renderMode(e, { tag, type, data, avatars, uid, nickname, qqname, mysFailed }) {
  const view = buildView(tag, data, type)
  const tplName = 'sr_mode/sr_mode'
  const tplFile = `${pluginDir}/resources/${tplName}.html`
  const renderData = {
    ...view,
    avatars,
    uid,
    nickname,
    qqname,
    mysFailed,
    save_id: `${tag}_${uid}`,
    Array: (num) => (num ? Array(num) : []),
    elemIcon,
    timeCalc,
    // 头像/光锥/遗器在 miao-plugin/resources；绝对 file URL 不依赖宿主临时目录层级。
    _miao_path: pathToFileURL(path.resolve(pluginDir, '..', 'miao-plugin', 'resources') + path.sep).href,
  }
  return renderTpl(e, {
    tpl: tplName,
    tplFile,
    saveId: `sr_mode_${tag}_${uid}`,
    data: renderData,
    baseScale: 1.4,
  })
}