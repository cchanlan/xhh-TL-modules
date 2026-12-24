import { queryMention } from '../utils/userAvatar.js';
import { eventBot } from '../utils/qqbotImage.js';
/**
 * 全部深渊功能：混沌回忆、虚构叙事、末日幻影、异相仲裁四模式渲染
 * 使用方法：发送 *全部深渊 或 深渊总览 等指令
 * 兼容：原版 miao-plugin 和 ccxhan 分支版本
 */

import moment from 'moment';
import lodash from 'lodash';

import { prepareMysContext } from '../utils/runtimePatch.js';
import { config, pluginDir } from '../utils/pluginConfig.js'
import { renderTpl } from '../utils/render.js'

// miao-plugin 模块（动态导入）
let MysApi, Player, Character, Common;
let miaoLoaded = false;

async function loadMiaoModules() {
  if (miaoLoaded) return true;
  try {
    const miaoModels = await import('../../miao-plugin/models/index.js');
    const miaoComponents = await import('../../miao-plugin/components/index.js');
    MysApi = miaoModels.MysApi;
    Player = miaoModels.Player;
    Character = miaoModels.Character;
    Common = miaoComponents.Common;
    miaoLoaded = true;
    return true;
  } catch (err) {
    console.error('[xhh-TL][allAbyss] 加载 miao-plugin 模块失败:', err);
    return false;
  }
}

/**
 * 兼容层：为原版 miao-plugin 补充星铁深渊 API
 * 原版只有 getSpiralAbyss，分支版本有 getChallengeChaos/Story/Boss
 */
function ensureChallengeMethods(mysInstance) {
  if (!mysInstance) return mysInstance;

  // 如果分支版本已有这些方法，直接返回
  if (mysInstance.getChallengeChaos && mysInstance.getChallengeStory && mysInstance.getChallengeBoss && mysInstance.getChallengePeak) {
    return mysInstance;
  }

  // 为原版 miao-plugin 添加兼容方法
  if (!mysInstance.getChallengeChaos) {
    mysInstance.getChallengeChaos = async function(type = 1) {
      return await this.getData('spiralAbyss', { schedule_type: type });
    };
  }

  if (!mysInstance.getChallengeStory) {
    mysInstance.getChallengeStory = async function(type = 1) {
      return await this.getData('challengeStory', { schedule_type: type });
    };
  }

  if (!mysInstance.getChallengeBoss) {
    mysInstance.getChallengeBoss = async function(type = 1) {
      return await this.getData('challengeBoss', { schedule_type: type });
    };
  }

  if (!mysInstance.getChallengePeak) {
    mysInstance.getChallengePeak = async function(type = 1) {
      return await this.getData('challengePeak', { schedule_type: type === 2 ? 3 : 1 });
    };
  }

  // 原版 miao-plugin 可能没有 checkCk 方法
  if (!mysInstance.checkCk) {
    mysInstance.checkCk = async function() {
      try {
        return !!(this.ck || this.ckInfo?.ck);
      } catch (_) {
        return false;
      }
    };
  }

  return mysInstance;
}

// 元素图标映射
function elemIcon(element) {
  const elemMap = {
    physical: 'elem-phy',
    fire: 'elem-fire',
    ice: 'elm-ice',
    lightning: 'elem-elec',
    wind: 'elem-wind',
    quantum: 'elem-auantum',
    imaginary: 'elem-imaginary'
  };
  return elemMap[element] ? `meta-sr/public/icons/${elemMap[element]}.webp` : '';
}

// 时间格式化
function timeCalc(t) {
  if (!t) return '';
  const date = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
  return `${date} ${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

// 格子里的时间省掉年份：格宽就那么点，年份每格都一样，留着只会把标题挤没
function shortTime(t) {
  if (!t) return '';
  return `${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')} ${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

// 处理深渊数据
function processChallengeData(res, tag, type) {
  if (!res || typeof res !== 'object') return null;

  const isStory = tag === 'story';
  const isBoss = tag === 'boss';
  const toNum = val => Number(val) || 0;

  let floors = Array.isArray(res?.all_floor_detail) ? res.all_floor_detail : [];
  logger.info(`[xhh-TL][allAbyss] ${tag} 原始楼层数据: ${floors.length} 个, 楼层: ${floors.map(f => f?.floor || f?.name || '未知').join(', ')}`);

  // 配置节点对象、默认0分和空阵容不是战绩。先按实际出战队伍过滤，再选已打最高难度。
  const playedNode = node => Array.isArray(node?.avatars) && node.avatars.some(a => Number(a?.id) > 0);
  floors = floors.filter(f => !f?.is_fast && [f?.node_1, f?.node_2, f?.node_3].some(playedNode));

  // 只留账号打到的最高难度：接口的 all_floor_detail 按难度降序（十二层→一层、难度04→01），
  // 滤掉没打的后取首个即可。层数/难度写死在代码里迟早会过期，按接口顺序取才跟得上版本。
  floors = floors.slice(0, 1);

  if (floors.length === 0) return null;

  const normalizeNode = (node) => {
    if (!playedNode(node)) return null;
    const avatars = lodash.map(node.avatars.filter(a => Number(a?.id) > 0), a => {
      if (!a?.id) return a;
      const char = Character.get(a.id, true);
      if (char) {
        a.name = a.name || char.name;
        a.abbr = a.abbr || char.abbr;
      }
      return a;
    });
    return { ...node, avatars, score: node.score || 0, time: shortTime(node.challenge_time) };
  };

  let group;
  if (tag === 'story') {
    group = res?.groups?.[type - 1];
  } else if (tag === 'boss') {
    group = res?.groups?.[0];
  } else {
    group = res?.groups?.[type - 1];
  }

  return {
    group: group || {},
    battleNum: res?.battle_num,
    totalStar: toNum(res?.star_num),
    extraStar: toNum(res?.extra_star_num),
    totalScore: res?.score || 0,
    bestFloor: res?.max_floor,
    floors: lodash.map(floors, floor => {
      const node1 = normalizeNode(floor?.node_1);
      const node2 = normalizeNode(floor?.node_2);
      const node3 = normalizeNode(floor?.node_3);
      const isFast = floor?.is_fast;
      const extraStar = toNum(floor?.extra_star_num);
      const score = isStory && isFast ? 0 : toNum(node1?.score) + toNum(node2?.score) + toNum(node3?.score);
      const star = toNum(floor?.star_num);
      return {
        ...floor,
        name: floor?.name || (tag === 'chaos' ? '混沌回忆' : tag === 'story' ? '虚构叙事' : '末日幻影'),
        star: Math.max(0, star - extraStar),
        extraStar,
        score,
        roundNum: isStory && isFast ? 0 : floor?.round_num,
        isFast,
        node1,
        node2,
        node3
      };
    })
  };
}

function peakBossTitle(bossInfo, hardMode) {
  const hardName = String(bossInfo?.hard_mode_name_mi18n || '').trim()
  const base = hardName.replace(/[\s·•・]*绝境$/u, '').trim() || '将杀王棋';
  if (!hardMode) return base;
  return /绝境$/.test(hardName) ? hardName : `${base}·绝境`;
}

// 处理异相仲裁数据
function processPeakData(res) {
  if (!res || typeof res !== 'object') return null;

  const record = res?.challenge_peak_records?.[0];
  if (!record?.has_challenge_record) return null;

  const recordBrief = res?.challenge_peak_best_record_brief || {};
  const bossInfo = record?.boss_info || {};
  const bossRecord = record?.boss_record || {};
  const mobInfos = record?.mob_infos || [];
  const mobRecords = record?.mob_records || [];

  const normalizeAvatars = (avatars) => {
    if (!avatars) return [];
    return lodash.map(Array.isArray(avatars) ? avatars.filter(a => Number(a?.id) > 0) : [], a => {
      const char = Character.get(a.id, true);
      if (char) {
        a.name = a.name || char.name;
        a.abbr = a.abbr || char.abbr;
      }
      return a;
    });
  };

  const hardMode = !!bossRecord?.hard_mode;
  return {
    nickname: res?.role?.nickname || '',
    bossName: peakBossTitle(bossInfo, hardMode),
    bossIcon: bossInfo.icon || '',
    bossStars: bossRecord?.star_num || 0,
    mobStars: recordBrief.mob_stars || 0,
    totalStars: (bossRecord?.star_num || 0) + (recordBrief.mob_stars || 0),
    bossRound: bossRecord?.round_num || 0,
    bossAvatars: normalizeAvatars(bossRecord?.avatars),
    bossBuff: pickBuff(bossRecord),
    battleNum: record?.battle_num || 0,
    group: record?.group || {},
    mobs: mobInfos.map((info, idx) => {
      const mobRecord = mobRecords[idx] || {};
      return {
        index: idx + 1,
        name: info.name || `关卡${idx + 1}`,
        monsterName: info.monster_name || '',
        icon: info.icon || info.monster_icon || '',
        round: mobRecord?.round_num || 0,
        stars: mobRecord?.star_num || 0,
        avatars: normalizeAvatars(mobRecord?.avatars)
      };
    })
  };
}

// 关卡名去掉「星启模式」后缀，后缀单独做角标
function splitFloorName(raw) {
  const name = String(raw || '')
  const m = name.match(/^(.*?)(星启模式)$/)
  return m ? { name: m[1], starMode: true } : { name, starMode: false }
}

function pickBuff(node) {
  const buff = node?.buff || node?.maze_buff || (Array.isArray(node?.buff_list) ? node.buff_list[0] : null)
  if (!buff) return null
  return {
    icon: buff.icon || '',
    name: buff.name_mi18n || buff.name || '关卡效果',
    desc: buff.desc_mi18n || buff.desc || ''
  }
}

// 一个模式的战绩格：来自 floors[].node1/2/3
function tilesFromFloors(data) {
  const tiles = []
  lodash.forEach(data?.floors || [], floor => {
    const { name, starMode } = splitFloorName(floor?.name)
    const nodes = [floor?.node1, floor?.node2, floor?.node3]
    const valid = nodes.filter(n => n?.avatars?.some(a => Number(a?.id) > 0))
    lodash.forEach(valid, (node, idx) => {
      tiles.push({
        floorName: name,
        starMode,
        floorStar: Number(floor?.star) || 0,
        floorExtraStar: Number(floor?.extraStar) || 0,
        nodeLabel: `节点${nodes.indexOf(node) + 1}`,
        first: idx === 0,
        nodeCount: valid.length,
        round: floor?.roundNum,
        isFast: !!floor?.isFast,
        score: Number(node?.score) || 0,
        time: node?.time || '',
        avatars: node.avatars,
        buff: pickBuff(node)
      })
    })
  })
  return tiles
}

// 异相仲裁：Boss 一格 + 每个精英怪一格
function tilesFromPeak(peak) {
  if (!peak) return []
  const tiles = []
  if (peak.bossAvatars?.some(a => Number(a?.id) > 0)) {
    tiles.push({
      floorName: peak.bossName || '将杀王棋',
      starMode: false,
      floorStar: Number(peak.bossStars) || 0,
      floorExtraStar: 0,
      nodeLabel: 'Boss',
      first: true,
      nodeCount: 1,
      round: peak.bossRound,
      score: 0,
      time: '',
      avatars: peak.bossAvatars,
      buff: null
    })
  }
  lodash.forEach(peak.mobs || [], mob => {
    if (!mob?.avatars?.some(a => Number(a?.id) > 0)) return
    tiles.push({
      floorName: mob.name,
      starMode: false,
      floorStar: Number(mob.stars) || 0,
      floorExtraStar: 0,
      nodeLabel: `关卡${mob.index}`,
      first: true,
      nodeCount: 1,
      round: mob.round,
      score: 0,
      time: '',
      avatars: mob.avatars,
      buff: null
    })
  })
  return tiles
}

export function buildSections({ chaosData, bossData, storyData, peakData }) {
  const raw = [
    { key: 'chaos', name: '忘却之庭', sub: '混沌回忆', data: chaosData },
    { key: 'boss', name: '末日幻影', sub: '末日幻影', data: bossData },
    { key: 'story', name: '虚构叙事', sub: '虚构叙事', data: storyData },
    { key: 'peak', name: '异相仲裁', sub: '异相仲裁', data: peakData }
  ]
  const sections = []
  for (const item of raw) {
    if (!item.data) continue
    const isPeak = item.key === 'peak'
    const tiles = isPeak ? tilesFromPeak(item.data) : tilesFromFloors(item.data)
    if (!tiles.length) continue
    const group = item.data?.group || {}
    // 以原始节点编号匹配，不能用过滤后的队列下标，否则缺一场就会错位。
    if (item.key === 'boss') {
      const bosses = { 节点1: group.upper_boss, 节点2: group.lower_boss, 节点3: group.tierce_boss }
      for (const tile of tiles) tile.bossIcon = bosses[tile.nodeLabel]?.icon || ''
    }
    const firstFloor = tiles[0]?.floorName
    // round_num是整关总轮数，每个节点复用它；不能按节点相加，否则会翻倍。
    const roundValue = item.data.floors?.find(f => splitFloorName(f?.name).name === firstFloor)?.roundNum
    const totalRounds = ['chaos', 'story'].includes(item.key) && roundValue !== undefined && roundValue !== null && roundValue !== '' && Number.isFinite(Number(roundValue)) && Number(roundValue) >= 0 ? Number(roundValue) : null
    sections.push({
      key: item.key,
      name: item.name,
      sub: item.sub,
      tiles,
      hasBuff: tiles.some(t => t.buff),
      star: isPeak ? (Number(item.data.totalStars) || 0) : (Number(item.data.totalStar) || 0),
      extraStar: isPeak ? 0 : (Number(item.data.extraStar) || 0),
      best: isPeak ? (item.data.bossName || '') : (item.data.bestFloor || ''),
      battle: isPeak ? null : item.data.battleNum,
      totalRounds,
      // 总分只算最高难度那一关，把低难度的旧场次也加进来没意义
      totalScore: isPeak ? 0 : lodash.sumBy(tiles.filter(t => t.floorName === firstFloor), t => t.score || 0),
      floorCount: isPeak ? tiles.length : (item.data.floors?.length || 0),
      en: { chaos: 'MEMORY OF CHAOS', boss: 'APOCALYPTIC SHADOW', story: 'PURE FICTION', peak: 'ANOMALY ARBITRATION' }[item.key],
      bossImg: isPeak ? (item.data.bossIcon || '') : '',
      bossStars: isPeak ? (Number(item.data.bossStars) || 0) : 0,
      period: [timeCalc(group.begin_time), timeCalc(group.end_time)].filter(Boolean).join('　—　'),
      mobStars: isPeak ? Number(item.data.mobStars) || 0 : 0,
    })
  }
  return sections
}

/**
 * 遍历四个模式里所有会出现在模板上的角色，逐个回调。
 *
 * 这是 role 数据的唯一收集入口：模板每个节点（含 node3）都会渲染角色卡，
 * 这里漏收一个，那张卡的天赋、光锥、遗器就会整片变成「暂无数据」。
 * 模板改了节点结构，这里必须跟着改。
 */
function eachAbyssAvatar({ chaosData, storyData, bossData, peakData }, fn) {
  const eachFloors = (floors) => {
    lodash.forEach(floors || [], floor => {
      lodash.forEach([floor?.node1, floor?.node2, floor?.node3], node => {
        if (node?.avatars) lodash.forEach(node.avatars, fn);
      });
    });
  };
  eachFloors(chaosData?.floors);
  eachFloors(storyData?.floors);
  eachFloors(bossData?.floors);
  lodash.forEach(peakData?.bossAvatars, fn);
  lodash.forEach(peakData?.mobs, mob => lodash.forEach(mob?.avatars, fn));
}

/** 战报普通形态与缓存加强形态可能使用不同ID；只回查宿主明确映射的同角色装备。 */
export function resolveAbyssAvatarData(player, ids, characters = Character) {
  const requested = [...new Set(ids.map(String))]
  let cached = {}
  try { cached = player.getAvatarData(ids) || {} } catch (_) {}
  const lookup = (data, id) => Array.isArray(data) ? data.find(a => String(a?.id) === id) : data?.[id]
  const read = id => {
    try { return lookup(player.getAvatarData([id]) || {}, id) } catch (_) { return null }
  }
  const weaponImage = row => row?.weapon?.img || row?.weapon?.icon || row?.weapon?.imgs?.icon || ''
  const relicImages = row => Array.isArray(row?.artisSet?.imgs) ? row.artisSet.imgs.filter(Boolean) : []
  const result = {}
  for (const id of requested) {
    const found = lookup(cached, id) || read(id)
    const exact = found && (!found.id || String(found.id) === id) ? found : null
    const row = { ...(exact || {}), id: Number(id) || id }
    // 不从前缀或相似角色名推断形态，不复制另一形态的天赋、命座、头像或战报身份。
    if ((!weaponImage(row) || !relicImages(row).length) && typeof characters?.getAltFormId === 'function') {
      try {
        const alternative = String(characters.getAltFormId(Number(id), 'sr') || '')
        const reversible = alternative !== id && /^\d+$/.test(alternative) && String(characters.getAltFormId(Number(alternative), 'sr')) === id
        if (reversible) {
          const sameRole = read(alternative)
          if (sameRole && String(sameRole.id) === alternative) {
            const sources = {}
            if (!weaponImage(row) && weaponImage(sameRole)) { row.weapon = { ...sameRole.weapon, img: weaponImage(sameRole) }; sources.weapon = alternative }
            if (!relicImages(row).length && relicImages(sameRole).length) { row.artisSet = { ...sameRole.artisSet, imgs: [...relicImages(sameRole)] }; sources.relics = alternative }
            if (Object.keys(sources).length) row.equipmentSources = sources
          }
        }
      } catch (_) { /* 宿主不支持或映射不完整时不猜，保留已有信息。 */ }
    }
    if (row.weapon && weaponImage(row)) row.weapon = { ...row.weapon, img: weaponImage(row) }
    row.equipmentMissing = !weaponImage(row) && !relicImages(row).length
    // 显示键始终是请求的战报ID，绝不把1310阵容改成2310。
    result[id] = row
  }
  return result
}

// 处理开拓者ID兼容
function matchTrailblazerId(playerAvatarIds, apiId) {
  let id = apiId * 1;
  let baseId = id % 2 === 0 ? id - 1 : id;
  return [baseId, baseId + 1].find(i => playerAvatarIds.includes(i + "")) || apiId;
}

// 全部深渊功能：混沌、虚构、末日、异相四合一
export async function allAbyss(e) {
    try {
      // 锅巴开关：关闭则不响应（与 gsAllAbyss/hardTeam/holdRate 一致）
      if (config().all_abyss === false) return false;

      // 加载 miao-plugin 模块
      const loaded = await loadMiaoModules();
      if (!loaded || !MysApi || !Common) {
        e.reply('已知问题，稍后重试');
        return false;
      }

      // Keep query account aligned with @ target, without altering event sender.
      const targetQq=queryMention(e);
      if(targetQq)e.at=String(targetQq);
      const qq=String(targetQq||e.user_id||'');
      let qqname=qq===String(e.user_id)?(e.sender?.card||e.sender?.nickname||qq):qq;
      if(targetQq&&e.group){try{const member=e.group.pickMember?.(targetQq);qqname=member?.card||member?.nickname||qqname;}catch(_){} }
      if(targetQq&&qqname===qq){try{const bot=eventBot(e);const info=await bot?.getGroupMemberInfo?.(String(e.group_id),qq);qqname=info?.card||info?.nickname||qqname;}catch(_){} }

      // 初始化 MysApi
      e.isSr = true;
      await prepareMysContext(e, 'sr');
      let mys = await MysApi.init(e, 'all');
      if (!mys || !await mys.checkCk()) {
        e.reply(mys ? `UID: ${mys.uid} 登录暂时无法自动恢复，请稍后重试；持续失败请【#扫码登录】` : '请先【#扫码登录】或绑定 CK 后再使用 *全部深渊');
        return false;
      }

      // 兼容原版 miao-plugin（补充星铁深渊 API）
      mys = ensureChallengeMethods(mys);

      const uid = mys.uid;
      const type = /上期/.test(e.original_msg || e.msg || '') ? 2 : 1;
      const player = Player.create(e);

      // 从锅巴配置读取渲染模式
      const renderMode = config().all_abyss_render_mode || 'desktop';
      const isMobile = renderMode === 'mobile';
      // 获取背景图路径
      const msg = e.original_msg || e.msg || '';
      const bgImageMatch = msg.match(/背景[：:]?\s*(.+)/);
      const bgImage = bgImageMatch ? bgImageMatch[1].trim() : '';

      // 获取四个深渊模式的数据
      let chaosRes, storyRes, bossRes, peakRes;
      try {
        [chaosRes, storyRes, bossRes, peakRes] = await Promise.all([
          mys.getChallengeChaos(type),
          mys.getChallengeStory(type),
          mys.getChallengeBoss(type),
          mys.getChallengePeak(type)
        ]);
      } catch (err) {
        logger.error('[xhh-TL][allAbyss] 获取深渊数据失败:', err);
        e.reply('获取深渊数据失败，请稍后重试');
        return false;
      }

      // 处理混沌回忆数据
      const chaosData = processChallengeData(chaosRes, 'chaos', type);
      // 处理虚构叙事数据
      const storyData = processChallengeData(storyRes, 'story', type);
      // 处理末日幻影数据
      const bossData = processChallengeData(bossRes, 'boss', type);
      // 处理异相仲裁数据
      const peakData = processPeakData(peakRes);

      // 检查是否有数据
      if (!chaosData && !storyData && !bossData && !peakData) {
        e.reply(`暂未获得${type === 2 ? '上期' : '本期'}深渊挑战数据...`);
        return false;
      }

      const sections = buildSections({ chaosData, bossData, storyData, peakData });
      if (!sections.length) return e.reply('暂无可展示的深渊挑战记录');

      // 收集所有角色ID
      const avatarIds = [];
      const playerAvatarIds = player.getAvatarIds();
      const addAvatarId = (a) => {
        if (!a?.id) return a;
        // 开拓者 id 跟着命途走（8001~8010），对齐账号实际拥有的那个
        if (a.id > 8000) a.id = matchTrailblazerId(playerAvatarIds, a.id);
        if (!avatarIds.includes(a.id)) avatarIds.push(a.id);
        const char = Character.get(a.id, true);
        if (char) {
          a.name = a.name || char.name;
          a.abbr = a.abbr || char.abbr;
        }
        return a;
      };
      eachAbyssAvatar({ chaosData, storyData, bossData, peakData }, addAvatarId);

      // 刷新角色天赋
      try {
        if (!mys.isSelfCookie) {
          const _mys = await MysApi.init(e, 'cookie');
          if (_mys && await _mys.checkCk()) {
            await player.refreshProfile(2, true);
          }
        } else {
          await player.refreshProfile(2, true);
        }
        await player.refreshTalent(avatarIds);
      } catch (err) {
        logger.debug('[xhh-TL][allAbyss] 刷新角色信息失败:', err.message);
      }

      const avatarData = resolveAbyssAvatarData(player, avatarIds);
      lodash.forEach(avatarData, (av) => {
        if (!av?.talent) return;
        av.talentCount = Object.keys(av.talent).length;
        lodash.forEach(av.talent, (t, key) => {
          const talentMaxMap = { a: 7, e: 12, q: 12, t: 12, me: 7, mt: 7, j: 12 };
          t.max = talentMaxMap[key] || 12;
        });
      });

      const templateName = isMobile ? 'all-abyss-mobile' : 'all-abyss';
      const tplFile = pluginDir + `/resources/${templateName}.html`;
      const renderData = {
        qq,
        qqname,
        theme:String(config().gs_all_abyss_theme||'light').toLowerCase()==='dark'?'dark':'light',
        bgImage,
        generatedAt:moment().format('MM-DD HH:mm'),
        sections,
        mobile: isMobile,
        avatars: avatarData,
        save_id: uid,
        uid,
        type,
        nickname: player.name || '开拓者',
        mysFailed: false,
        Array: (num) => num ? Array(num) : [],
        elemIcon,
        timeCalc
      };
      return renderTpl(e, {
        tpl: templateName,
        tplFile,
        saveId: templateName,
        data: renderData,
        baseScale: isMobile ? 1.25 : 1,
        rem: true,
      });
    } catch (err) {
      console.error('[xhh-TL][allAbyss] error:', err);
      e.reply('深渊查询出现错误，请稍后重试');
      return false;
    }
}
