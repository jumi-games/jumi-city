/**
 * 邀請型城市事件規則（2026-12-23 使用者裁決）。
 *
 * 原話：「掉落根本是在破壞遊戲體驗」「GTA 那這個為標準繼續修」。
 * 隨機掉落破壞危機整套移除：系統不再從天上懲罰玩家。事件改成
 * 邀請——市民喊話 + 光柱標記，玩家自願去，去了有獎勵與關係變化，
 * 不去也沒懲罰（過期就散場）。自由漫遊、世界持續活著。
 *
 * 本模組是純規則層（零 import，可單檔編譯給 live）：
 * 事件種類/台詞/獎勵/輪替規則在這裡，世界內呈現（光柱、泡泡、
 * 小地圖標記）由 live 膠水負責。
 */

export type CityEventKind =
  'delivery-help' | 'festival' | 'citizen-help' | 'market-rush' | 'shrine-birthday';

export interface CityEventDef {
  kind: CityEventKind;
  /** 事件名（小地圖/結算用）。 */
  title: string;
  /** 市民喊話邀請台詞。 */
  shout: string;
  /** 到場完成時的感謝台詞。 */
  thanks: string;
  /** 光柱顏色。 */
  color: number;
  /** 完成獎勵罐蓋。 */
  caps: number;
  /** 完成幸福變化。 */
  happiness: number;
  /** 邀請有效秒數，過期無懲罰散場。 */
  ttl: number;
}

export const CITY_EVENTS: readonly CityEventDef[] = [
  {
    kind: 'delivery-help',
    title: '送貨車卸貨',
    shout: '貨車到了！焗米來幫忙卸貨！',
    thanks: '卸完了！市長的手腳真俐落',
    color: 0xffb02e,
    caps: 10,
    happiness: 2,
    ttl: 110,
  },
  {
    kind: 'festival',
    title: '夜市慶典開鑼',
    shout: '夜市慶典開鑼啦！市長快來！',
    thanks: '慶典有焗米才熱鬧！',
    color: 0xff5a8a,
    caps: 12,
    happiness: 5,
    ttl: 120,
  },
  {
    kind: 'citizen-help',
    title: '市民求助',
    shout: '焗米！我東西不見了，幫我找！',
    thanks: '找到了！謝謝市長！',
    color: 0x4ac9e0,
    caps: 8,
    happiness: 3,
    ttl: 100,
  },
  {
    kind: 'market-rush',
    title: '市場搶購熱潮',
    shout: '市場大特價！人潮擠爆啦！',
    thanks: '市長坐鎮，搶購沒出亂子！',
    color: 0x57e6a9,
    caps: 10,
    happiness: 3,
    ttl: 100,
  },
  {
    kind: 'shrine-birthday',
    title: '土地公生日',
    shout: '土地公生日！來拜拜吃平安餅！',
    thanks: '土地公保佑，貓城平安！',
    color: 0xffd98a,
    caps: 8,
    happiness: 6,
    ttl: 120,
  },
];

export function eventDef(kind: CityEventKind): CityEventDef {
  const def = CITY_EVENTS.find((e) => e.kind === kind);
  if (!def) throw new Error(`unknown city event kind: ${kind}`);
  return def;
}

/**
 * 輪替挑下一個事件：roll 為 [0,1) 隨機數；不連續重複同一種，
 * 讓城市事件有變化。last 為 null 時直接依 roll 挑。
 */
export function pickEventKind(roll: number, last: CityEventKind | null): CityEventKind {
  const pool = CITY_EVENTS.filter((e) => e.kind !== last);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(roll * pool.length)));
  const picked = pool[idx];
  if (!picked) throw new Error('city event pool empty');
  return picked.kind;
}

/** 通緝星數：撞市民/炸市民累積，0–3 星；只影響市民反應，不扣分不結算。 */
export function wantedStars(offenses: number): number {
  if (offenses <= 0) return 0;
  if (offenses === 1) return 1;
  if (offenses <= 3) return 2;
  return 3;
}
