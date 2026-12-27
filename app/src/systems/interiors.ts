/**
 * 可進室內空間規則（2026-12-26，GTA 對標明確缺口「沒有室內空間」）。
 *
 * 做法：無縫進出，不傳送。三間英雄建築（超商／廟殿／小吃店）一樓
 * 挖空，門在南牆（+z），玩家用身體走進去；進去後屋頂掀開成娃娃屋
 * 視角（手機鏡頭看得進去），家具可跳上站，店員在櫃台後招呼。
 * 室內是玩法不是佈景：買罐頭叼走送人、吃東西補幸福、洗碗打工賺
 * 罐蓋、拜拜抽籤；被通緝躲進室內不是洗星捷徑：店員/主持人在場
 * 會目擊（超商阿珠立刻目擊，廟公伯/阿嬤約 8 秒後察覺），目擊後
 * 衰減不加速（45 秒/筆同室外）。短暫鑽進去甩開警車視線可以，
 * 長躲洗白不行——換哪間躲都一樣。
 *
 * 本模組是純規則層（零 import，可單檔編譯給 live）：佈局/碰撞盒/
 * 活動冷卻/獎勵在這裡，渲染與膠水由 live 負責。座標皆為室內局部
 * 座標（原點=建築中心，門在 +z 牆），live 以 placement 平移。
 */

export type InteriorKind = 'store' | 'temple' | 'eatery';

export interface FurnitureBox {
  /** 家具種類（live 決定長相與站上反應）。 */
  kind: string;
  x: number;
  z: number;
  /** 半寬（x）/半深（z）。 */
  hw: number;
  hd: number;
  /** 頂面高度：可跳上站（貨架/櫃台/桌子/供桌）。 */
  top: number;
  color: number;
}

export interface InteriorSpot {
  id: string;
  /** 互動按鈕標籤。 */
  label: string;
  x: number;
  z: number;
  /** 花費罐蓋（0=免費）。 */
  cost: number;
  /** 完成獎勵罐蓋（打工/撿到；與 cost 擇一為主）。 */
  caps: number;
  happiness: number;
  /** 冷卻秒數：防退化刷（免費獎勵冷卻必須長）。 */
  cooldown: number;
  /** 買到叼走的東西（'can'=罐頭，送市民用）。 */
  carry?: 'can' | undefined;
  /** 成功時店員/焗米台詞（依 roll 輪替）。 */
  lines: readonly string[];
  /** 冷卻中再按的台詞。 */
  cooldownLine: string;
}

export interface InteriorDef {
  kind: InteriorKind;
  name: string;
  sign: string;
  clerk: string;
  clerkColor: number;
  clerkHat: number;
  /** 建築外尺寸與牆高。 */
  w: number;
  d: number;
  wallH: number;
  wallColor: number;
  floorColor: number;
  roofColor: number;
  /** 門在南牆的 x 偏移與門寬（貓+市民都過得去，車過不去）。 */
  doorX: number;
  doorW: number;
  /** 店員站位（櫃台後）。 */
  clerkAt: { x: number; z: number };
  greet: readonly string[];
  /** 通緝中進門店員的反應（依星數）。 */
  wantedGreet: string;
  furniture: readonly FurnitureBox[];
  spots: readonly InteriorSpot[];
}

const F = (
  kind: string,
  x: number,
  z: number,
  hw: number,
  hd: number,
  top: number,
  color: number,
): FurnitureBox => ({ kind, x, z, hw, hd, top, color });

export const INTERIORS: readonly InteriorDef[] = [
  {
    kind: 'store',
    name: '焗米超商',
    sign: '🏪 焗米超商',
    clerk: '阿珠',
    clerkColor: 0x2ea86a,
    clerkHat: 0xf2f2f2,
    w: 15,
    d: 11,
    wallH: 4.6,
    wallColor: 0xe8f0e4,
    floorColor: 0xb8c8b0,
    roofColor: 0x2ea86a,
    doorX: -3.4,
    doorW: 3.4,
    clerkAt: { x: 4.6, z: -3.9 },
    greet: [
      '市長來啦！罐頭在櫃台，叼一個送市民吧',
      '歡迎光臨～貨架不要跳上去喔（跳了也沒關係）',
      '今天的罐頭很新鮮喵',
    ],
    wantedGreet: '市長……外面警車在找你，先躲貨架後面啦',
    furniture: [
      F('counter', 4.6, -3.1, 2.6, 0.55, 1.55, 0x8a6a4a),
      F('shelf', -4.6, -1.6, 0.55, 2.6, 2.3, 0xd8e4d0),
      F('shelf', -1.2, -1.6, 0.55, 2.6, 2.3, 0xd8e4d0),
      F('shelf', 2.2, -1.6, 0.55, 2.6, 2.3, 0xd8e4d0),
      F('fridge', -5.6, -4.7, 1.7, 0.5, 2.9, 0xbfe0ea),
      F('fridge', -1.8, -4.7, 1.7, 0.5, 2.9, 0xbfe0ea),
      F('table', 5.2, 2.6, 1.5, 0.8, 1.25, 0xc9a86a),
      F('cushion', -5.8, 3.4, 1.1, 1.1, 0.45, 0xff9db0),
      F('crate', 6.4, -4.6, 0.8, 0.8, 1.5, 0xc98a4a),
    ],
    spots: [
      {
        id: 'buy-can',
        label: '🥫 買罐頭（2罐蓋）',
        x: 4.6,
        z: -1.6,
        cost: 2, // 比直接給市民扣 3 便宜:先買好叼著是規劃獎勵
        caps: 0,
        happiness: 1,
        cooldown: 0,
        carry: 'can',
        lines: ['叼好囉！拿去送市民，市長最暖', '謝謝惠顧，罐頭是貓城的貨幣'],
        cooldownLine: '嘴裡已經叼一個了啦',
      },
      {
        id: 'eat-corner',
        label: '🍙 吃三角飯糰（4罐蓋）',
        x: 5.2,
        z: 3.9,
        cost: 4,
        caps: 0,
        happiness: 5,
        cooldown: 45,
        lines: ['鮪魚口味！市長吃飽才有力氣巡城', '慢慢吃，窗邊位置留給你'],
        cooldownLine: '剛吃完啦，肚子圓滾滾了',
      },
      {
        id: 'browse',
        label: '👀 逛貨架',
        x: -2.9,
        z: 0.6,
        cost: 0,
        caps: 2,
        happiness: 1,
        cooldown: 240,
        lines: ['貨架縫裡掉了一個罐蓋，撿到！', '逛一逛，順手把歪掉的罐頭排好'],
        cooldownLine: '貨架逛過了，沒新東西啦',
      },
      {
        id: 'rest',
        label: '💤 窩墊子休息',
        x: -5.8,
        z: 3.4,
        cost: 0,
        caps: 0,
        happiness: 3,
        cooldown: 90,
        lines: ['呼嚕呼嚕……超商的墊子是全城最軟的'],
        cooldownLine: '睡夠了啦，起來巡城',
      },
    ],
  },
  {
    kind: 'temple',
    name: '土地公廟殿',
    sign: '⛩️ 土地公廟',
    clerk: '廟公伯',
    clerkColor: 0x8a4630,
    clerkHat: 0x5a3428,
    w: 14,
    d: 11,
    wallH: 5.2,
    wallColor: 0xe8d8b8,
    floorColor: 0x9a7a5a,
    roofColor: 0xb84a3a,
    doorX: 0,
    doorW: 3.6,
    clerkAt: { x: 4.8, z: -3.4 },
    greet: [
      '市長來拜拜啊，土地公等你很久了',
      '進廟慢慢走，香爐在中間',
      '拜完吃平安餅，保佑貓城平安',
    ],
    wantedGreet: '土地公面前不抓人……先坐下喝杯茶，警車走了再說',
    furniture: [
      F('altar', 0, -4.2, 3.2, 0.8, 1.9, 0x7a3b2e),
      F('incense', 0, -1.8, 0.9, 0.9, 1.6, 0x8a7434),
      F('table', 4.8, -2.6, 1.6, 0.6, 1.35, 0x6e4a30),
      F('cushion', -2.2, 0.8, 1.0, 1.0, 0.4, 0xc93a2e),
      F('cushion', 2.2, 0.8, 1.0, 1.0, 0.4, 0xc93a2e),
      F('shelf', -5.9, -2.4, 0.5, 2.2, 2.4, 0xa87a4a),
      F('crate', 5.9, 3.6, 0.85, 0.85, 1.4, 0xc98a4a),
      F('crate', -5.9, 3.6, 0.85, 0.85, 1.4, 0xc98a4a),
    ],
    spots: [
      {
        id: 'pray',
        label: '🙏 拜土地公',
        x: 0,
        z: -0.2,
        cost: 0,
        caps: 0,
        happiness: 4,
        cooldown: 150,
        lines: ['土地公保佑貓城平安，市民都吃飽', '拜一拜，心就靜下來了'],
        cooldownLine: '剛拜過啦，土地公都記得',
      },
      {
        id: 'fortune',
        label: '🎋 抽一支籤',
        x: 4.8,
        z: -1.2,
        cost: 0,
        caps: 1,
        happiness: 2,
        cooldown: 300,
        lines: [
          '籤詩：橘貓巡城，罐蓋自來（+1）',
          '籤詩：霧眼看路，心比眼睛亮（+1）',
          '籤詩：今日宜蹭人，忌衝撞（+1）',
        ],
        cooldownLine: '籤筒說：一天一支，貪心不靈',
      },
      {
        id: 'peace-cake',
        label: '🍪 吃平安餅',
        x: -4.4,
        z: 2.2,
        cost: 0,
        caps: 0,
        happiness: 3,
        cooldown: 240,
        lines: ['平安餅甜甜的，廟公伯特地留的'],
        cooldownLine: '平安餅吃過了，留給其他市民啦',
      },
    ],
  },
  {
    kind: 'eatery',
    name: '阿嬤小吃店',
    sign: '🍜 阿嬤小吃店',
    clerk: '阿嬤',
    clerkColor: 0xe05a2e,
    clerkHat: 0xf2e6cc,
    w: 15,
    d: 11,
    wallH: 4.6,
    wallColor: 0xf2e2c8,
    floorColor: 0xc4a878,
    roofColor: 0xe05a2e,
    doorX: 3.4,
    doorW: 3.4,
    clerkAt: { x: -4.4, z: -3.9 },
    greet: ['焗米來啦！今天滷肉飯有加蛋喔', '坐坐坐，阿嬤給你盛大碗的', '吃飽才有力氣當市長啦'],
    wantedGreet: '外面吵什麼？先吃碗麵，警車等等就走了',
    furniture: [
      F('counter', -4.4, -3.1, 2.8, 0.55, 1.55, 0x9a6a42),
      F('stove', -6.2, -4.6, 1.0, 0.6, 1.7, 0x6a6a72),
      F('table', 0.6, -0.6, 1.4, 0.9, 1.25, 0xd8b878),
      F('table', 4.6, -0.6, 1.4, 0.9, 1.25, 0xd8b878),
      F('table', 0.6, 2.8, 1.4, 0.9, 1.25, 0xd8b878),
      F('table', 4.6, 2.8, 1.4, 0.9, 1.25, 0xd8b878),
      F('shelf', 6.7, -3.2, 0.5, 1.8, 2.3, 0xc9a86a),
      F('crate', -6.4, 3.8, 0.85, 0.85, 1.45, 0xc98a4a),
      F('cushion', -3.4, 3.8, 1.05, 1.05, 0.45, 0x57c98a),
    ],
    spots: [
      {
        id: 'eat-noodle',
        label: '🍜 吃滷肉飯（6罐蓋）',
        x: 2.6,
        z: 1.1,
        cost: 6,
        caps: 0,
        happiness: 7,
        cooldown: 60,
        lines: ['阿嬤的滷肉飯是全貓城第一名！', '加蛋加滷汁，市長專屬大碗'],
        cooldownLine: '才剛吃一大碗，肚子要爆啦',
      },
      {
        id: 'wash-dishes',
        label: '🧽 幫忙洗碗（打工）',
        x: -4.4,
        z: -1.7,
        cost: 0,
        caps: 6,
        happiness: 1,
        cooldown: 300,
        lines: ['洗得亮晶晶！阿嬤給工錢 +6 罐蓋', '市長洗碗，市民都看呆了 +6'],
        cooldownLine: '碗都洗完了啦，晚點再來幫忙',
      },
      {
        id: 'chat-granny',
        label: '💬 跟阿嬤聊天',
        x: -1.4,
        z: -1.7,
        cost: 0,
        caps: 0,
        happiness: 3,
        cooldown: 120,
        lines: ['阿嬤說：貓城以前啊，罐頭比現在還難找……', '聽阿嬤講古，心情都好了'],
        cooldownLine: '阿嬤去忙了，等等再聊',
      },
    ],
  },
];

export function interiorDef(kind: InteriorKind): InteriorDef {
  const def = INTERIORS.find((d) => d.kind === kind);
  if (!def) throw new Error(`unknown interior ${kind}`);
  return def;
}

/** 牆段 AABB（局部座標）：南牆留門洞，其餘三面整牆。 */
export interface WallBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  top: number;
}

export function wallBoxes(def: InteriorDef): WallBox[] {
  const t = 0.35; // 牆半厚
  const hw = def.w / 2;
  const hd = def.d / 2;
  const doorL = def.doorX - def.doorW / 2;
  const doorR = def.doorX + def.doorW / 2;
  const seg = (x0: number, x1: number): WallBox => ({
    x: (x0 + x1) / 2,
    z: hd,
    hw: (x1 - x0) / 2,
    hd: t,
    top: def.wallH,
  });
  return [
    { x: 0, z: -hd, hw, hd: t, top: def.wallH }, // 北牆
    { x: -hw, z: 0, hw: t, hd, top: def.wallH }, // 西牆
    { x: hw, z: 0, hw: t, hd, top: def.wallH }, // 東牆
    seg(-hw, doorL), // 南牆門左
    seg(doorR, hw), // 南牆門右
  ];
}

/** 玩家是否在室內（牆內側，含門洞通道不算進去）。 */
export function isInside(def: InteriorDef, lx: number, lz: number): boolean {
  return Math.abs(lx) < def.w / 2 - 0.2 && Math.abs(lz) < def.d / 2 - 0.2;
}

/** 門外落點（局部）：進出提示與市民路徑用。 */
export function doorPoint(def: InteriorDef): { x: number; z: number } {
  return { x: def.doorX, z: def.d / 2 + 2.2 };
}

export interface InteriorState {
  /** spotId（kind:id）→ 可再用時間（秒，遊戲時鐘）。 */
  readyAt: Record<string, number>;
  /** 已探索過的室內（首次進門幸福+2，鼓勵逛）。 */
  visited: InteriorKind[];
}

export function createInteriorState(): InteriorState {
  return { readyAt: {}, visited: [] };
}

export interface ActivityOutcome {
  ok: boolean;
  /** 失敗原因：cooldown / caps / carrying。 */
  reason?: 'cooldown' | 'caps' | 'carrying' | 'wanted';
  capsDelta: number;
  happiness: number;
  carry?: 'can' | undefined;
  line: string;
  /** 冷卻剩餘秒（失敗時）。 */
  waitSec: number;
}

/**
 * 室內活動判定（純規則）：檢查冷卻/罐蓋/叼物，成功寫入冷卻。
 * roll 0..1 選台詞。獎勵經濟：免費賺罐蓋的點冷卻 >=240 秒，
 * 全圖三間輪刷上限約 (2+1+6)/5 分鐘 ≈ 108 罐蓋/時，低於事件
 * 全勤 350/時（2026-12-25 模擬），室內是休息站不是印鈔機。
 */
export function decideActivity(
  def: InteriorDef,
  spot: InteriorSpot,
  state: InteriorState,
  now: number,
  caps: number,
  carrying: string | null,
  roll: number,
  stars = 0,
  /** 店員記憶價格（shop.ts priceFor：常客折扣/通緝加價）；未給用定價。 */
  costOverride?: number,
): ActivityOutcome {
  const cost = costOverride ?? spot.cost;
  // 紅隊審(2026-12-26):躲藏不是領獎門票。2 星以上店員拒絕買賣/打工,
  // 只能安靜休息/拜拜躲著;洗星期間不能順手刷點。
  if (stars >= 2 && (spot.caps > 0 || spot.cost > 0)) {
    return {
      ok: false,
      reason: 'wanted',
      capsDelta: 0,
      happiness: 0,
      line: '市長外面警車在找你啦……先躲好，不要連累小店',
      waitSec: 0,
    };
  }
  const key = `${def.kind}:${spot.id}`;
  const ready = state.readyAt[key] ?? 0;
  if (now < ready) {
    return {
      ok: false,
      reason: 'cooldown',
      capsDelta: 0,
      happiness: 0,
      line: spot.cooldownLine,
      waitSec: Math.ceil(ready - now),
    };
  }
  if (spot.carry !== undefined && carrying !== null) {
    return {
      ok: false,
      reason: 'carrying',
      capsDelta: 0,
      happiness: 0,
      line: spot.cooldownLine,
      waitSec: 0,
    };
  }
  if (caps < cost) {
    return {
      ok: false,
      reason: 'caps',
      capsDelta: 0,
      happiness: 0,
      line: `罐蓋不夠啦，要 ${String(cost)} 個（現有 ${String(caps)}）`,
      waitSec: 0,
    };
  }
  if (spot.cooldown > 0) state.readyAt[key] = now + spot.cooldown;
  const line = spot.lines[Math.floor(roll * spot.lines.length) % spot.lines.length];
  return {
    ok: true,
    capsDelta: spot.caps - cost,
    happiness: spot.happiness,
    carry: spot.carry,
    line: line ?? spot.label,
    waitSec: 0,
  };
}

/** 首次進門探索獎勵（每間一次）。回傳幸福增量。 */
export function markVisited(state: InteriorState, kind: InteriorKind): number {
  if (state.visited.includes(kind)) return 0;
  state.visited.push(kind);
  return 2;
}

/**
 * 躲室內通緝衰減：每消一筆 offense 的秒數。
 * 室外 45 秒（現行）；室內未被目擊的短窗口 1 星 15 秒、2 星 22 秒、
 * 3 星 30 秒。witnessed 含警車看見進門、阿珠/客人目擊、廟公伯/
 * 阿嬤察覺——目擊後 45 秒同室外，躲藏不加速。
 */
export function wantedDecaySec(inside: boolean, stars: number, witnessed = false): number {
  if (!inside || witnessed) return 45;
  return stars >= 3 ? 30 : stars === 2 ? 22 : 15;
}

/**
 * 店員/主持人目擊延遲（秒）：超商阿珠面對門口立刻目擊（0）；
 * 廟公伯/阿嬤忙自己的事，通緝玩家躲約 8 秒後察覺——短鑽有
 * 風險窗口，長躲必被目擊，堵住換間躲的最優解。
 */
export function clerkWitnessDelaySec(kind: InteriorKind): number {
  return kind === 'store' ? 0 : 8;
}

/** 通緝玩家在室內連續躲 secondsInside 秒，是否已被店員目擊。 */
export function hideWitnessedByClerk(
  kind: InteriorKind,
  stars: number,
  secondsInside: number,
): boolean {
  return stars >= 1 && secondsInside >= clerkWitnessDelaySec(kind);
}
