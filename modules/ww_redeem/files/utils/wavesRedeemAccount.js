/** Read only the sender's current XutheringWavesUID binding; never substitute another UID. */
import fs from 'node:fs'
import { config, resolveConfiguredPaths, DEFAULT_GSUID_DB_CANDIDATES } from './pluginConfig.js'
import { withReadonlyDb, getSqliteDriver, sqliteUnavailableMessage } from './sqlite.js'

export async function getWavesRedeemAccount(owner, cfg = config()) {
  if (!await getSqliteDriver()) throw new Error(sqliteUnavailableMessage())
  const custom = String(cfg.waves_redeem_gsuid_db || '').trim() || String(cfg.waves_tl_gsuid_db || '').trim()
  const paths = resolveConfiguredPaths(custom, DEFAULT_GSUID_DB_CANDIDATES).filter(file => fs.existsSync(file))
  if (!paths.length) throw new Error('找不到早柚 xwuid 的 GsData.db，请管理员在锅巴配置「鸣潮兑换码数据库路径」。')
  for (const file of paths) {
    const account = await withReadonlyDb(file, async db => {
      const binds = await db.all('SELECT uid FROM wavesbind WHERE user_id = ? ORDER BY id DESC', [String(owner)])
      const uid = String(binds[0]?.uid || '').split('_').map(item => item.trim()).find(Boolean)
      if (!uid) return null
      if (!/^1\d{8,9}$/.test(uid)) throw new Error('鸣潮兑换码模块目前支持国服官服，请在早柚 xwuid 切换到对应账号。')
      const columns = new Set((await db.all('PRAGMA table_info(wavesuser)', [])).map(item => item.name))
      const order = ['is_login', 'last_used_time', 'id'].filter(item => columns.has(item)).map(item => `${item} DESC`).join(', ')
      const status = columns.has('status') ? ', status' : ''
      const rows = await db.all(`SELECT uid, cookie, did${status} FROM wavesuser WHERE user_id = ? AND uid = ? AND (game_id = 3 OR game_id IS NULL) AND COALESCE(cookie, '') <> '' AND COALESCE(did, '') <> ''${order ? ` ORDER BY ${order}` : ''}`, [String(owner), uid])
      const row = rows.find(item => String(item.status || '') !== '无效')
      if (!row) throw new Error(`当前鸣潮 UID ${uid} 没有有效 Token，请先通过早柚 xwuid「xw登录」登录此账号。`)
      return { uid, token: String(row.cookie), did: String(row.did), databasePath: file }
    })
    if (account) return account
  }
  throw new Error('请先安装并使用早柚 XutheringWavesUID（xwuid），发送 xw登录 完成鸣潮登录和绑定，再使用本指令。')
}
