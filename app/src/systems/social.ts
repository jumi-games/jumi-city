/**
 * 市民社交與危機落點規則（2026-12-23 使用者親玩批評後新增）。
 *
 * 批評原話：「實際上遊玩視角根本不會看到有東西掉下來，通知無法回到
 * 遊戲體驗，NPC 互動性很差，效果顆粒太大。」
 *
 * 本模組是純規則層（零 import，可單檔編譯給 live）：
 * - 市民個性台詞：靠近招呼 / 被蹭 / 記仇罵人 / 看到危機喊叫，
 *   六種 persona 各有差異，資訊進世界（頭上泡泡）不進 HUD。
 * - 互動決策：記仇者躲罵、跟隨中給罐頭、冷卻好可蹭升好感。
 * - 危機落點：多數落在玩家前方視野內（看得到預警圈才有得玩），
 *   少數遠處事件由呼叫端改派市民喊叫 + 光柱，不靠通知。
 * - 粒子尺度常數：單顆小、數量補，顆粒跟世界尺度合（市民高 ~3）。
 */

export type Persona = 'foodie' | 'grumpy' | 'dancer' | 'timid' | 'showoff' | 'sleepy';

export type Relation = 'hostile' | 'warm' | 'neutral';

export interface RelationInput {
  hearts: number;
  grudge: number;
  grateful: number;
}

export function relationOf(r: RelationInput): Relation {
  if (r.grudge > r.grateful + 1 || r.hearts <= 1) return 'hostile';
  if (r.hearts >= 4 || r.grateful > r.grudge + 1) return 'warm';
  return 'neutral';
}

type LineKind = 'greet' | 'rub' | 'scold' | 'crisis' | 'can';

const LINES: Record<Persona, Record<LineKind, readonly string[]>> = {
  foodie: {
    greet: ['焗米！聞到罐頭味沒？', '市長，今天市場有好料喔'],
    rub: ['嘿嘿，蹭得我都餓了', '好啦好啦，分你一口'],
    scold: ['你炸我家還敢來蹭？', '走開！我的攤位都被你震翻了'],
    crisis: ['天上掉東西！我的菜啊！', '快跑！別砸到吃的！'],
    can: ['罐頭！你居然記得我愛吃', '這罐我收下，欠你一頓'],
  },
  grumpy: {
    greet: ['哼，市長又來巡街了', '別擋路，我忙得很'],
    rub: ['……只准蹭一下', '煩死了，手還挺暖'],
    scold: ['你還有臉來？賠我房子！', '滾遠點，炸房子的貓'],
    crisis: ['又來？這城遲早被砸平', '閃開！天上那顆要下來了'],
    can: ['哼，算你有良心', '罐頭收下，仇先記著'],
  },
  dancer: {
    greet: ['焗米！跟我一起搖～', '市長的尾巴今天很有節奏'],
    rub: ['蹭出節拍了，再來！', '嘿，這下我能跳一整晚'],
    scold: ['你把我的舞台炸了！', '不跳了，看到你就生氣'],
    crisis: ['哇——天上掉下來了！', '快閃！這節拍我跟不上'],
    can: ['罐頭當鼓，敲給你聽', '收下啦，今晚為你跳'],
  },
  timid: {
    greet: ['焗、焗米市長好……', '你、你不會炸我吧？'],
    rub: ['嗚……其實有點舒服', '好、好啦，不怕你了'],
    scold: ['別過來！你上次炸到我', '嗚嗚，我要躲起來'],
    crisis: ['救命！天上掉東西！', '焗米快救我——'],
    can: ['給、給我的？謝謝你', '我會好好藏起來的'],
  },
  showoff: {
    greet: ['市長！看我新造型', '焗米，快看我站多挺'],
    rub: ['蹭我？眼光不錯嘛', '大家都看到了吧！'],
    scold: ['你毀了我的風頭！', '哼，我才不理炸房貓'],
    crisis: ['天上那顆搶我鏡頭！', '快跑快跑，形象要緊'],
    can: ['罐頭配我，剛剛好', '收下！這是榮耀的象徵'],
  },
  sleepy: {
    greet: ['哈啊……市長早……', '焗米，你也想睡午覺嗎'],
    rub: ['嗯……蹭得好想睡', '再蹭五分鐘就好……'],
    scold: ['吵我睡覺還炸我家……', '走開啦，我要補眠'],
    crisis: ['哈啊？天上掉什麼……', '快跑……跑完再睡'],
    can: ['罐頭……當枕頭剛好', '謝啦，我先睡再吃'],
  },
};

/** 依 persona + 情境 + 種子挑一句（種子讓同市民不每次同句）。 */
export function personaLine(persona: Persona, kind: LineKind, seed: number): string {
  const arr = LINES[persona][kind];
  const idx = Math.abs(Math.floor(seed)) % arr.length;
  return arr[idx] ?? arr[0] ?? '';
}

export type InteractAction = 'scold' | 'give-can' | 'rub' | 'chat';

export interface InteractInput extends RelationInput {
  caps: number;
  following: boolean;
  rubReady: boolean;
}

/**
 * 互動鍵對市民的真效果決策：
 * 記仇 → 躲開罵人；跟隨中且罐蓋夠 → 給罐頭；冷卻好 → 蹭升好感；
 * 其餘 → 聊天（個性台詞，不刷好感）。
 */
export function decideInteract(i: InteractInput): InteractAction {
  if (relationOf(i) === 'hostile') return 'scold';
  if (i.following && i.caps >= 3) return 'give-can';
  if (i.rubReady) return 'rub';
  return 'chat';
}

export interface CrisisSpot {
  x: number;
  z: number;
  /** true = 落在玩家前方視野帶，預警圈玩家看得到。 */
  nearPlayer: boolean;
}

/**
 * 危機落點：78% 落在玩家前方 34–64 單位、朝向 ±0.55 弧度的視野帶內，
 * 第三人稱鏡頭看得到地面預警圈與掉落物；其餘回 null，呼叫端走遠處
 * 事件（市民喊叫 + 光柱 + 箭頭），不假裝玩家看得到。
 * r1/r2/r3 為 [0,1) 隨機數，由呼叫端注入（可測）。
 */
export function crisisSpot(
  px: number,
  pz: number,
  heading: number,
  r1: number,
  r2: number,
  r3: number,
): CrisisSpot | null {
  if (r1 >= 0.78) return null;
  const ang = heading + (r2 - 0.5) * 1.1;
  const dist = 34 + r3 * 30;
  return {
    x: px + Math.sin(ang) * dist,
    z: pz + Math.cos(ang) * dist,
    nearPlayer: true,
  };
}

/**
 * 粒子尺度（世界單位；市民高 ~3、貓身長 ~2.4）。
 * 舊版 size 2.1 的顆粒比市民頭還大；改小顆粒、數量乘 2.4 補密度，
 * 碎屑塊縮到 0.16–0.46，危機光暈從 30 縮到 8。
 */
export const PARTICLE = {
  size: 0.55,
  countMul: 2.4,
  pool: 2400,
  debrisMin: 0.16,
  debrisMax: 0.46,
  crisisGlow: 8,
} as const;
