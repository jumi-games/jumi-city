/**
 * 阿嬤小吃店活人循環（2026-12-30，里程碑佇列「推廣小吃店/廟」第一片）。
 *
 * 超商的社會規則是排隊結帳；小吃店不是換皮超商，它的規則是
 * 併桌與記口味：四張桌子八個位子，客滿就跟陌生人併桌（膽小
 * 的不併、熟客桌友優先併），併桌聊天補耐心、記住上次跟誰坐；
 * 阿嬤記得每個具名市民愛吃什麼——點過兩次的菜變「老樣子」，
 * 常客自動加蛋不加價；廚房一次只煮一道，尖峰要等，等太久
 * 會怒離且一段時間不回來。真市民本人進店坐下點餐等菜吃完
 * 付錢離店，玩家不在也跑；吃一頓解的飢餓比超商買罐頭多，
 * 但要花時間等——兩間店是兩種生活節奏，不是同一個販賣機。
 *
 * 純規則層（零 import，可單檔編譯給 live）：座位/併桌/口味帳本/
 * 廚房佇列/耐心在這裡；市民身體移動與渲染由 live 膠水負責，
 * 身體走到路徑點時呼叫 arriveDiner。座標為小吃店局部座標
 * （原點=建築中心，門在 +z 牆），佈局數字與 interiors.ts 的
 * eatery def 對齊（測試交叉驗證，改佈局要兩邊一起改）。
 */

export const EATERY = {
  /** 同時在店內+路上食客上限（四桌八位，廚房是瓶頸不是位子）。 */
  maxDiners: 7,
  spawnIntervalMin: 11,
  spawnIntervalMax: 17,
  /** 等菜耐心（坐下起算）：廚房一次一道，排第三個約等 30 秒。 */
  patienceMin: 42,
  patienceMax: 68,
  /** 吃飯時間：坐下來慢慢吃，不是結帳就走。 */
  eatMin: 30,
  eatMax: 48,
  /** 常客門檻（帳本 visits）：阿嬤叫得出名字、自動加蛋。 */
  regularVisits: 3,
  /** 點過幾次的菜變老樣子。 */
  favoriteCount: 2,
  /** 記仇到門檻的人不進這間店（淨恩怨，餵食可贖回）。 */
  avoidGrudge: 4,
  angryCooldownSec: 120,
  scaredCooldownSec: 90,
  /** 吃飽後暫時不回來（同一位市民不該每幾分鐘吃一頓）。 */
  satietyCooldownSec: 240,
  /** 併桌聊天給的耐心（社交不是貨幣：不給感恩/罐蓋）。 */
  chatPatienceBonus: 6,
  /** 食客互動半徑（幫忙端菜/蹭）：貼身距離。 */
  dinerInteractRadius: 3.4,
  bumpCooldownSec: 6,
  /** 玩家坐下併桌：聊天節奏與耐心（坐著陪等菜不是免費感恩）。 */
  playerChatIntervalSec: 12,
  playerJoinPatience: 8,
  /** 請客補的耐心：花罐蓋買的是關係，不是加速廚房。 */
  treatPatience: 20,
} as const;

/** 小吃店局部佈局（對齊 interiors.ts eatery：門 x=3.4、櫃台 x=-4.4、
 *  四張桌子 (0.6,-0.6)/(4.6,-0.6)/(0.6,2.8)/(4.6,2.8)，半寬 1.4 半深 0.9）。
 *  每桌南北兩位面對面；中央走道 x=2.6 在兩排桌子之間。 */
export const EATERY_LAYOUT = {
  doorX: 3.4,
  doorZ: 5.5,
  stagingOut: { x: 3.4, z: 10.5 },
  doorInside: { x: 3.4, z: 4.2 },
  aisleX: 2.6,
  counter: { x: -4.4, z: -3.1 },
  tables: [
    { x: 0.6, z: -0.6 },
    { x: 4.6, z: -0.6 },
    { x: 0.6, z: 2.8 },
    { x: 4.6, z: 2.8 },
  ],
  /** 座位離桌心的 z 距離（桌半深 0.9 + 椅子空隙）。 */
  seatOffset: 1.55,
} as const;

export interface EateryPoint {
  x: number;
  z: number;
  tag?: 'staging' | 'door' | 'aisle' | 'seat' | 'exit';
}

export type DinerPhase = 'approach' | 'waiting' | 'eating' | 'leave' | 'done';
export type DinerPersona = 'foodie' | 'grumpy' | 'dancer' | 'timid' | 'showoff' | 'sleepy';
/** 這趟來吃飯的原因：live 依市民飢餓/作息判定。 */
export type DinerNeed = 'hungry' | 'after-work' | 'treat';

export type DishId = 'lu-rou' | 'dry-noodle' | 'greens' | 'soup';
export interface Dish {
  id: DishId;
  name: string;
  price: number;
  cookSec: number;
  /** 吃完解多少飢餓（0..1）：坐下來吃一頓 > 超商買一罐。 */
  hungerClear: number;
}
export const DISHES: readonly Dish[] = [
  { id: 'lu-rou', name: '滷肉飯', price: 6, cookSec: 16, hungerClear: 0.85 },
  { id: 'dry-noodle', name: '乾麵', price: 5, cookSec: 12, hungerClear: 0.7 },
  { id: 'greens', name: '燙青菜', price: 4, cookSec: 9, hungerClear: 0.45 },
  { id: 'soup', name: '貢丸湯', price: 4, cookSec: 10, hungerClear: 0.5 },
];
export function dishById(id: DishId): Dish {
  const d = DISHES.find((o) => o.id === id);
  if (!d) throw new Error(`unknown dish ${id}`);
  return d;
}

export interface DinerIdentity {
  key: string;
  name: string;
  persona: DinerPersona;
  grudge: number;
  grateful: number;
  need?: DinerNeed;
  hunger?: number;
}

/** 上次來店結局：下次進門自己講出來（帳本要被讀）。 */
export type DinerOutcome =
  'none' | 'served' | 'shared' | 'helped' | 'treated' | 'bumped' | 'angry' | 'scared';

/** 食客帳本：阿嬤記得誰愛吃什麼、跟誰併過桌——跨場次存檔。 */
export interface DinerBookEntry {
  visits: number;
  /** 真的吃完付錢的次數：常客身分看這個，進門被嚇跑不算。 */
  servedVisits: number;
  totalSpend: number;
  dishCounts: Record<DishId, number>;
  sharedTables: number;
  angryLeaves: number;
  scaredLeaves: number;
  lastOutcome: DinerOutcome;
  /** 上次併桌的桌友名字（下次同桌有熟人台詞、膽小也願意併）。 */
  lastTablemate: string;
  cooldownRemainSec: number;
  chats: number;
  /** 玩家請過幾次、上一道請的是什麼（下次進門講出來）。 */
  playerTreats: number;
  lastTreatedDish: DishId | '';
  /** 跟玩家同桌聊過幾次（膽小熟了以後台詞不同）。 */
  playerChats: number;
}

export interface Diner {
  id: number;
  identity: DinerIdentity | null;
  persona: DinerPersona;
  mood: number;
  phase: DinerPhase;
  path: EateryPoint[];
  /** 預約的桌與位（0=北位面南、1=南位面北）；離店釋放。 */
  table: number;
  seat: number;
  /** 這桌是不是跟陌生人併的（進門時另一位已在）。 */
  shared: boolean;
  dish: DishId;
  /** 阿嬤記得的老樣子（點餐時判定）。 */
  usual: boolean;
  /** 常客加蛋（不加價，解更多飢餓）。 */
  egg: boolean;
  need: DinerNeed;
  hunger: number;
  patienceT: number;
  eatT: number;
  phaseT: number;
  arrived: boolean;
  entered: boolean;
  helped: boolean;
  /** 這趟的菜玩家請了：付錢時不再跟食客收第二次。 */
  treatedByPlayer: boolean;
  /** 請客已入帳（菜真的上桌）：等待期被嚇跑/怒離要退錢不記感恩。 */
  treatCredited: boolean;
  /** 玩家這趟坐過對面了：離桌再坐不重複給耐心（防刷）。 */
  playerJoined: boolean;
  bumpCdT: number;
  rubCdT: number;
  chatCdT: number;
  chattedWith: number[];
}

/** 玩家坐下併桌的位子：佔位擋新食客預約，桌友離席就結束。 */
export interface PlayerTableSession {
  table: number;
  seat: number;
  dinerId: number;
  chatT: number;
  chats: number;
}

export interface EateryState {
  diners: Diner[];
  playerTable: PlayerTableSession | null;
  spawnT: number;
  nextId: number;
  /** 廚房佇列（diner id，[0]=正在煮）與目前這道剩餘秒。 */
  kitchen: number[];
  cookT: number;
  /** 通緝玩家在店內星數（tick 同步）：>=1 食客目擊，>=2 嚇跑清場。 */
  wantedInsideStars: number;
  wantedAtDoorStars: number;
  witnessNotified: boolean;
  book: Record<string, DinerBookEntry>;
  stats: {
    spawned: number;
    served: number;
    sharedChats: number;
    usualOrders: number;
    eggs: number;
    leftAngry: number;
    scared: number;
    dineDash: number;
    stuck: number;
    till: number;
    playerJoins: number;
    playerTreats: number;
    playerTreatSpend: number;
    playerChats: number;
  };
}

export interface EateryEvent {
  type:
    | 'want-diner'
    | 'entered'
    | 'seated'
    | 'order-line'
    | 'dish-served'
    | 'paid'
    | 'left-angry'
    | 'scared'
    | 'witnessed'
    | 'diner-memory-line'
    | 'table-chat'
    | 'player-table-chat'
    | 'player-table-ended'
    | 'stuck'
    | 'done';
  dinerId?: number | undefined;
  line?: string | undefined;
  spend?: number | undefined;
  citizenKey?: string | undefined;
  name?: string | undefined;
  grudgeDelta?: number | undefined;
  gratefulDelta?: number | undefined;
  /** 吃完解的飢餓（live 寫回市民）。 */
  hungerClear?: number | undefined;
  /** 請客的菜沒上桌就離店：退還玩家罐蓋（live 加回錢包）。 */
  capsRefund?: number | undefined;
  dish?: DishId | undefined;
  need?: DinerNeed | undefined;
}

export function createEateryState(): EateryState {
  return {
    diners: [],
    playerTable: null,
    spawnT: 3,
    nextId: 1,
    kitchen: [],
    cookT: 0,
    wantedInsideStars: 0,
    wantedAtDoorStars: 0,
    witnessNotified: false,
    book: {},
    stats: {
      spawned: 0,
      served: 0,
      sharedChats: 0,
      usualOrders: 0,
      eggs: 0,
      leftAngry: 0,
      scared: 0,
      dineDash: 0,
      stuck: 0,
      till: 0,
      playerJoins: 0,
      playerTreats: 0,
      playerTreatSpend: 0,
      playerChats: 0,
    },
  };
}

const pt = (p: { x: number; z: number }, tag?: EateryPoint['tag']): EateryPoint =>
  tag ? { x: p.x, z: p.z, tag } : { x: p.x, z: p.z };

export function seatPoint(table: number, seat: number): EateryPoint {
  const t = EATERY_LAYOUT.tables[table] ?? EATERY_LAYOUT.tables[0];
  return pt(
    { x: t.x, z: t.z + (seat === 0 ? -EATERY_LAYOUT.seatOffset : EATERY_LAYOUT.seatOffset) },
    'seat',
  );
}

/** 在店內（已進門未離開）的食客數。 */
export function dinersInside(state: EateryState): number {
  return state.diners.filter(
    (d) => d.entered && (d.phase === 'waiting' || d.phase === 'eating' || d.phase === 'approach'),
  ).length;
}

export function dinerById(state: EateryState, id: number): Diner | undefined {
  return state.diners.find((d) => d.id === id);
}

export function dinerBookEntry(state: EateryState, key: string): DinerBookEntry {
  let e = state.book[key];
  if (!e) {
    e = {
      visits: 0,
      servedVisits: 0,
      totalSpend: 0,
      dishCounts: { 'lu-rou': 0, 'dry-noodle': 0, greens: 0, soup: 0 },
      sharedTables: 0,
      angryLeaves: 0,
      scaredLeaves: 0,
      lastOutcome: 'none',
      lastTablemate: '',
      cooldownRemainSec: 0,
      chats: 0,
      playerTreats: 0,
      lastTreatedDish: '',
      playerChats: 0,
    };
    state.book[key] = e;
  }
  return e;
}

/** 阿嬤記得的老樣子：點過 >= favoriteCount 次且最多次的菜。 */
export function favoriteDish(entry: DinerBookEntry | undefined): DishId | null {
  if (!entry) return null;
  let best: DishId | null = null;
  let bestN = 0;
  for (const d of DISHES) {
    const n = entry.dishCounts[d.id];
    if (n > bestN) {
      bestN = n;
      best = d.id;
    }
  }
  return bestN >= EATERY.favoriteCount ? best : null;
}

/** 這位市民現在會不會迴避這間店（淨記仇門檻或怒離/嚇跑冷卻）。 */
export function dinerAvoidsEatery(state: EateryState, identity: DinerIdentity): boolean {
  if (identity.grudge - identity.grateful >= EATERY.avoidGrudge) return true;
  return (state.book[identity.key]?.cooldownRemainSec ?? 0) > 0;
}

const PERSONA_PATIENCE: Record<DinerPersona, number> = {
  foodie: 1.15,
  grumpy: 0.6,
  dancer: 0.9,
  timid: 0.85,
  showoff: 1.0,
  sleepy: 1.3,
};
/** 人格口味權重（第一次來阿嬤還不認識你時照這個點）。 */
const PERSONA_TASTE: Record<DinerPersona, Record<DishId, number>> = {
  foodie: { 'lu-rou': 5, 'dry-noodle': 3, greens: 1, soup: 2 },
  grumpy: { 'lu-rou': 3, 'dry-noodle': 4, greens: 1, soup: 1 },
  dancer: { 'lu-rou': 2, 'dry-noodle': 2, greens: 4, soup: 2 },
  timid: { 'lu-rou': 2, 'dry-noodle': 2, greens: 2, soup: 4 },
  showoff: { 'lu-rou': 5, 'dry-noodle': 2, greens: 1, soup: 1 },
  sleepy: { 'lu-rou': 3, 'dry-noodle': 2, greens: 1, soup: 3 },
};
const NEED_LINES: Record<DinerNeed, readonly string[]> = {
  hungry: ['餓扁了，阿嬤快上菜', '肚子叫整路了，就等這一碗'],
  'after-work': ['下班來吃碗熱的，慰勞自己', '今天累死了，阿嬤的飯最療癒'],
  treat: ['今天想吃點好的，來阿嬤這就對了', '犒賞自己，坐下來慢慢吃'],
};
const SCARED_LINES: readonly string[] = [
  '市長被通緝還敢來吃飯？！我先走了',
  '警車在外面啦！這碗我不吃了',
  '阿嬤我改天再來，今天太刺激了',
];
const ANGRY_LINES: readonly string[] = [
  '等太久了啦，阿嬤我改天再來',
  '菜還沒好？我肚子都餓過頭了',
  '尖峰時段等不起，先走了啦',
];
const pick = <T>(arr: readonly T[], roll: number): T =>
  arr[Math.min(arr.length - 1, Math.floor(roll * arr.length))] as T;
const displayName = (d: Diner): string => d.identity?.name ?? '客人';

/** 願不願意跟這位桌友併桌：膽小只跟熟桌友併，暴躁會併但抱怨。 */
function willingToShare(
  state: EateryState,
  identity: DinerIdentity | null,
  persona: DinerPersona,
  mate: Diner,
): boolean {
  if (persona !== 'timid') return true;
  if (!identity || !mate.identity) return false;
  return state.book[identity.key]?.lastTablemate === mate.identity.name;
}

export interface SeatChoice {
  table: number;
  seat: number;
  shared: boolean;
  mateId: number | null;
}

/**
 * 選位子：有空桌先坐空桌；但跟上次併桌聊得來的熟桌友在場時，
 * 社交型人格會主動併過去。沒空桌才併陌生人（膽小拒併回 null，
 * live 改徵別人或等位子空出來——併桌是社會規則不是硬塞）。
 */
export function chooseSeat(
  state: EateryState,
  identity: DinerIdentity | null,
  persona: DinerPersona,
  rng: () => number,
): SeatChoice | null {
  const occupied = new Map<number, Diner>();
  for (const d of state.diners) {
    // leave 的人還在桌邊起身走，座位不立刻釋放給下一個預約
    if (d.phase === 'done') continue;
    occupied.set(d.table * 2 + d.seat, d);
  }
  // 玩家坐著的位子同樣佔位：新食客不能預約到市長屁股底下
  const playerSeatKey = state.playerTable
    ? state.playerTable.table * 2 + state.playerTable.seat
    : -1;
  const emptyTables: number[] = [];
  const shareOptions: SeatChoice[] = [];
  for (let t = 0; t < EATERY_LAYOUT.tables.length; t++) {
    const a = occupied.get(t * 2);
    const b = occupied.get(t * 2 + 1);
    const playerHere = playerSeatKey === t * 2 || playerSeatKey === t * 2 + 1;
    if (!a && !b && !playerHere) emptyTables.push(t);
    else if (a && !b && playerSeatKey !== t * 2 + 1) {
      if (willingToShare(state, identity, persona, a))
        shareOptions.push({ table: t, seat: 1, shared: true, mateId: a.id });
    } else if (!a && b && playerSeatKey !== t * 2) {
      if (willingToShare(state, identity, persona, b))
        shareOptions.push({ table: t, seat: 0, shared: true, mateId: b.id });
    }
  }
  // 熟桌友在場：社交型主動併過去（關係延續，不是每次重抽陌生人）
  const knownMate =
    identity && persona !== 'timid' && persona !== 'grumpy'
      ? shareOptions.find((o) => {
          const mate = o.mateId !== null ? dinerById(state, o.mateId) : undefined;
          return (
            mate?.identity !== undefined &&
            mate.identity !== null &&
            state.book[identity.key]?.lastTablemate === mate.identity.name
          );
        })
      : undefined;
  if (knownMate && rng() < 0.8) return knownMate;
  if (emptyTables.length > 0) {
    const table = pick(emptyTables, rng());
    return { table, seat: rng() < 0.5 ? 0 : 1, shared: false, mateId: null };
  }
  if (shareOptions.length > 0) return pick(shareOptions, rng());
  return null;
}

function chooseDish(
  state: EateryState,
  identity: DinerIdentity | null,
  persona: DinerPersona,
  rng: () => number,
): { dish: DishId; usual: boolean } {
  const fav = identity ? favoriteDish(state.book[identity.key]) : null;
  if (fav && rng() < 0.75) return { dish: fav, usual: true };
  const weights = PERSONA_TASTE[persona];
  const total = DISHES.reduce((s, d) => s + weights[d.id], 0);
  let roll = rng() * total;
  for (const d of DISHES) {
    roll -= weights[d.id];
    if (roll <= 0) return { dish: d.id, usual: false };
  }
  return { dish: 'lu-rou', usual: false };
}

const OUTCOME_PRIORITY: Record<DinerOutcome, number> = {
  none: 0,
  served: 1,
  shared: 2,
  helped: 2,
  treated: 3, // 請客記憶不被同趟併桌聊天/被撞覆寫，怒離嚇跑(3)仍可蓋
  bumped: 2,
  angry: 3,
  scared: 3,
};
function noteOutcome(state: EateryState, d: Diner, outcome: DinerOutcome, cooldownSec = 0): void {
  if (!d.identity) return;
  const entry = dinerBookEntry(state, d.identity.key);
  if (OUTCOME_PRIORITY[outcome] >= OUTCOME_PRIORITY[entry.lastOutcome]) entry.lastOutcome = outcome;
  if (cooldownSec > 0) entry.cooldownRemainSec = Math.max(entry.cooldownRemainSec, cooldownSec);
}

/** 請客入帳：菜真的上桌才記感恩/帳本（沒吃到不算請過）。 */
function creditTreat(state: EateryState, d: Diner): number {
  if (!d.treatedByPlayer || d.treatCredited) return 0;
  d.treatCredited = true;
  noteOutcome(state, d, 'treated');
  if (d.identity) {
    const entry = dinerBookEntry(state, d.identity.key);
    entry.playerTreats++;
    entry.lastTreatedDish = d.dish;
    return 1;
  }
  return 0;
}

/** 請客退款：菜還沒上桌食客就離店，錢退玩家、帳本不記。 */
function refundTreat(state: EateryState, d: Diner): number {
  if (!d.treatedByPlayer || d.treatCredited) return 0;
  const price = dishById(d.dish).price;
  d.treatedByPlayer = false;
  state.stats.till -= price;
  state.stats.playerTreats--;
  state.stats.playerTreatSpend -= price;
  return price;
}

function memoryLine(state: EateryState, d: Diner): string | null {
  if (!d.identity) return null;
  const entry = state.book[d.identity.key];
  if (!entry || entry.visits === 0) return null;
  const name = d.identity.name;
  switch (entry.lastOutcome) {
    case 'bumped':
      return `${name}：上次市長撞翻我的湯，這次坐遠一點`;
    case 'angry':
      return `${name}：上次等太久先走了，阿嬤今天快一點喔`;
    case 'scared':
      return `${name}：上次市長被通緝嚇到我，今天應該沒事吧`;
    case 'shared':
      return entry.lastTablemate
        ? `${name}：上次跟${entry.lastTablemate}併桌聊得很開心`
        : `${name}：上次併桌認識新朋友，不錯`;
    case 'helped':
      return `${name}：上次市長幫我端菜，謝謝啦`;
    case 'treated':
      return entry.lastTreatedDish
        ? `${name}：上次市長請我吃${dishById(entry.lastTreatedDish).name}，謝謝啦`
        : `${name}：上次市長請客，記在心裡啦`;
    case 'served': {
      const fav = favoriteDish(entry);
      return fav && entry.visits % 4 === 0
        ? `${name}：阿嬤的${dishById(fav).name}我吃不膩啦`
        : null;
    }
    default:
      return null;
  }
}

/**
 * 生成一位食客（live 已徵用到真市民身體時呼叫）。沒位子/膽小
 * 拒併/迴避中回 null，live 改徵別人或延後。座位在生成時預約，
 * 併桌判定以當下佔位為準。
 */
export function spawnDiner(
  state: EateryState,
  rng: () => number,
  identity: DinerIdentity | null = null,
): Diner | null {
  if (state.diners.length >= EATERY.maxDiners) return null;
  if (identity && state.diners.some((o) => o.identity?.key === identity.key)) return null;
  if (identity && dinerAvoidsEatery(state, identity)) return null;
  const personas: DinerPersona[] = ['foodie', 'grumpy', 'dancer', 'timid', 'showoff', 'sleepy'];
  const persona = identity?.persona ?? pick(personas, rng());
  const choice = chooseSeat(state, identity, persona, rng);
  if (!choice) return null;
  const book = identity ? state.book[identity.key] : undefined;
  const regular = (book?.servedVisits ?? 0) >= EATERY.regularVisits;
  const hostile = identity !== null && identity.grudge >= 3 && identity.grudge > identity.grateful;
  const hunger = Math.max(0, Math.min(1, identity?.hunger ?? 0.4 + rng() * 0.5));
  const need: DinerNeed =
    identity?.need ?? (hunger >= 0.65 ? 'hungry' : rng() < 0.6 ? 'after-work' : 'treat');
  const { dish, usual } = chooseDish(state, identity, persona, rng);
  const seat = seatPoint(choice.table, choice.seat);
  const d: Diner = {
    id: state.nextId++,
    identity,
    persona,
    mood: hostile ? -1 : regular ? 1 : 0,
    phase: 'approach',
    path: [
      pt(EATERY_LAYOUT.stagingOut, 'staging'),
      pt(EATERY_LAYOUT.doorInside, 'door'),
      pt({ x: EATERY_LAYOUT.aisleX, z: EATERY_LAYOUT.doorInside.z }, 'aisle'),
      pt({ x: EATERY_LAYOUT.aisleX, z: seat.z }, 'aisle'),
      seat,
    ],
    table: choice.table,
    seat: choice.seat,
    shared: choice.shared,
    dish,
    usual,
    egg: regular,
    need,
    hunger,
    patienceT:
      (EATERY.patienceMin + rng() * (EATERY.patienceMax - EATERY.patienceMin)) *
        PERSONA_PATIENCE[persona] *
        (hostile ? 0.7 : 1) *
        (1 - hunger * 0.12) +
      (regular ? 10 : 0),
    eatT: 0,
    phaseT: 0,
    arrived: false,
    entered: false,
    helped: false,
    treatedByPlayer: false,
    treatCredited: false,
    playerJoined: false,
    bumpCdT: 0,
    rubCdT: 0,
    chatCdT: 3 + rng() * 6,
    chattedWith: [],
  };
  state.diners.push(d);
  state.stats.spawned++;
  state.spawnT =
    EATERY.spawnIntervalMin + rng() * (EATERY.spawnIntervalMax - EATERY.spawnIntervalMin);
  return d;
}

/** live 徵不到市民時延後再試。 */
export function deferDinerSpawn(state: EateryState, sec: number): void {
  state.spawnT = Math.max(state.spawnT, sec);
}

function leavePath(d: Diner): EateryPoint[] {
  const seat = seatPoint(d.table, d.seat);
  return [
    pt({ x: EATERY_LAYOUT.aisleX, z: seat.z }, 'aisle'),
    pt({ x: EATERY_LAYOUT.aisleX, z: EATERY_LAYOUT.doorInside.z }, 'aisle'),
    pt(EATERY_LAYOUT.doorInside, 'door'),
    pt(EATERY_LAYOUT.stagingOut, 'exit'),
  ];
}

function startLeave(state: EateryState, d: Diner): void {
  // 隊首離開要重置煮菜計時，下一位不繼承殘餘秒數
  if (state.kitchen[0] === d.id) state.cookT = 0;
  state.kitchen = state.kitchen.filter((id) => id !== d.id);
  d.phase = 'leave';
  d.phaseT = 0;
  d.arrived = false;
  d.path = leavePath(d);
}

/** 身體走到 path[0] 時 live 呼叫；回傳要呈現的事件。 */
export function arriveDiner(state: EateryState, id: number, rng: () => number): EateryEvent[] {
  const d = dinerById(state, id);
  if (!d || d.path.length === 0) return [];
  const events: EateryEvent[] = [];
  const reached = d.path.shift();
  if (reached?.tag === 'door' && d.phase === 'approach' && !d.entered) {
    d.entered = true;
    events.push({
      type: 'entered',
      dinerId: id,
      citizenKey: d.identity?.key,
      name: d.identity?.name,
    });
    if (d.identity) {
      const memLine = memoryLine(state, d);
      if (memLine !== null) {
        dinerBookEntry(state, d.identity.key).lastOutcome = 'none';
        events.push({
          type: 'diner-memory-line',
          dinerId: id,
          citizenKey: d.identity.key,
          name: d.identity.name,
          line: memLine,
        });
      }
      const entry = dinerBookEntry(state, d.identity.key);
      entry.visits++;
      if (d.mood < 0) {
        events.push({
          type: 'order-line',
          dinerId: id,
          citizenKey: d.identity.key,
          name: d.identity.name,
          line: `阿嬤：${d.identity.name}來啦……跟市長的事阿嬤都聽說了，先吃飯`,
        });
      } else if (d.egg) {
        // 台詞由這趟實際點的菜與加蛋衍生，不先宣布再被客人打臉
        events.push({
          type: 'order-line',
          dinerId: id,
          citizenKey: d.identity.key,
          name: d.identity.name,
          line: `阿嬤：${d.identity.name}來啦！${dishById(d.dish).name}${d.usual ? '老樣子' : ''}加蛋，阿嬤記得`,
        });
      } else if (entry.servedVisits >= EATERY.regularVisits - 1 && entry.servedVisits > 0) {
        events.push({
          type: 'order-line',
          dinerId: id,
          citizenKey: d.identity.key,
          name: d.identity.name,
          line: `阿嬤：${d.identity.name}來啦，阿嬤記住你了`,
        });
      }
    }
    if (state.wantedInsideStars >= 1 || state.wantedAtDoorStars >= 2) {
      events.push({ type: 'witnessed', dinerId: id });
      if (state.wantedInsideStars >= 2 || state.wantedAtDoorStars >= 2) {
        events.push(...scareOne(state, d, rng));
        return events;
      }
    }
  }
  if (d.path.length > 0) return events;
  d.arrived = true;
  d.phaseT = 0;
  if (d.phase === 'approach') {
    // 坐下點餐：進廚房佇列，阿嬤一道一道煮
    d.phase = 'waiting';
    state.kitchen.push(d.id);
    if (d.usual) state.stats.usualOrders++;
    if (d.egg) state.stats.eggs++;
    const dish = dishById(d.dish);
    // 併桌以坐下當下真的有人在桌邊為準（預約時的人可能還沒到/已走）
    const mate = state.diners.find(
      (o) =>
        o.id !== d.id &&
        o.table === d.table &&
        o.entered &&
        o.phase !== 'leave' &&
        o.phase !== 'done',
    );
    d.shared = mate !== undefined;
    events.push({
      type: 'seated',
      dinerId: id,
      citizenKey: d.identity?.key,
      name: d.identity?.name,
      dish: d.dish,
      need: d.need,
      line:
        d.shared && mate
          ? `${displayName(d)}：不好意思併桌喔，我點${dish.name}${d.usual ? '，老樣子' : ''}`
          : `${displayName(d)}：阿嬤，${dish.name}${d.usual ? '老樣子' : '一份'}${d.egg ? '，謝謝加蛋' : ''}。${pick(NEED_LINES[d.need], rng())}`,
    });
    // 桌友記憶等真的聊過天才寫（坐下就寫會讓第一次併桌講成「又併到」）
  } else if (d.phase === 'leave') {
    d.phase = 'done';
    events.push({ type: 'done', dinerId: id, need: d.need });
  }
  return events;
}

function scareOne(state: EateryState, d: Diner, rng: () => number): EateryEvent[] {
  const wasEating = d.phase === 'eating';
  const paidByPlayer = d.treatedByPlayer && d.treatCredited;
  const refund = refundTreat(state, d);
  startLeave(state, d);
  state.stats.scared++;
  if (wasEating && !paidByPlayer) state.stats.dineDash++; // 吃到一半跑掉沒付錢（玩家請的不算霸王餐）
  if (d.identity) dinerBookEntry(state, d.identity.key).scaredLeaves++;
  noteOutcome(state, d, 'scared', EATERY.scaredCooldownSec);
  return [
    {
      type: 'scared',
      capsRefund: refund || undefined,
      dinerId: d.id,
      line: `${displayName(d)}：${pick(SCARED_LINES, rng())}`,
      citizenKey: d.identity?.key,
      name: d.identity?.name,
      grudgeDelta: d.identity ? 1 : undefined,
    },
  ];
}

/**
 * 通緝玩家（>=2 星）在店內：食客嚇跑清場，廚房佇列清空；
 * 還沒進門的就地取消不記仇（沒看見玩家）。
 */
export function scareDiners(state: EateryState, rng: () => number): EateryEvent[] {
  const events: EateryEvent[] = [];
  for (const d of [...state.diners]) {
    if (d.phase === 'leave' || d.phase === 'done') continue;
    if (d.phase === 'approach' && !d.entered) {
      d.phase = 'done';
      d.path = [];
      state.stats.scared++;
      events.push({ type: 'done', dinerId: d.id });
      continue;
    }
    events.push(...scareOne(state, d, rng));
  }
  state.kitchen = [];
  state.cookT = 0;
  return events;
}

export interface EateryTickCtx {
  stars: number;
  /** 玩家在店內時的星數（不在店內傳 0）。 */
  playerInsideStars?: number;
  /** 玩家在門口半徑內的星數：>=2 擋新客生成、進門者嚇退。 */
  playerAtDoorStars?: number;
}

const PHASE_TIMEOUT: Partial<Record<DinerPhase, number>> = {
  approach: 80,
  leave: 45,
};

/**
 * 推進一幀規則：生成節奏、廚房佇列、等菜耐心、吃飯計時付錢、
 * 併桌聊天、卡死保險。玩家不在附近時食客照常循環。
 */
export function tickEatery(
  state: EateryState,
  dt: number,
  ctx: EateryTickCtx,
  rng: () => number,
): EateryEvent[] {
  const events: EateryEvent[] = [];
  const insideStars = ctx.playerInsideStars ?? 0;
  state.wantedInsideStars = insideStars;
  state.wantedAtDoorStars = ctx.playerAtDoorStars ?? 0;
  if (insideStars >= 1) {
    if (!state.witnessNotified && dinersInside(state) > 0) {
      state.witnessNotified = true;
      events.push({ type: 'witnessed' });
    }
    if (insideStars >= 2) events.push(...scareDiners(state, rng));
  } else {
    state.witnessNotified = false;
  }

  for (const d of state.diners) {
    if (d.bumpCdT > 0) d.bumpCdT -= dt;
    if (d.rubCdT > 0) d.rubCdT -= dt;
    if (d.chatCdT > 0) d.chatCdT -= dt;
  }
  for (const entry of Object.values(state.book))
    if (entry.cooldownRemainSec > 0)
      entry.cooldownRemainSec = Math.max(0, entry.cooldownRemainSec - dt);

  state.spawnT -= dt;
  if (
    state.spawnT <= 0 &&
    state.diners.length < EATERY.maxDiners &&
    insideStars < 2 &&
    state.wantedAtDoorStars < 2
  ) {
    events.push({ type: 'want-diner' });
    state.spawnT = 1.5;
  }

  // 廚房：一次只煮一道（阿嬤一個人），煮好喊名字上菜
  if (state.kitchen.length > 0) {
    const head = dinerById(state, state.kitchen[0] ?? -1);
    if (head?.phase !== 'waiting') {
      state.kitchen.shift();
      state.cookT = 0;
    } else {
      if (state.cookT <= 0) state.cookT = dishById(head.dish).cookSec;
      state.cookT -= dt;
      if (state.cookT <= 0) {
        state.kitchen.shift();
        head.phase = 'eating';
        head.phaseT = 0;
        head.eatT =
          (EATERY.eatMin + rng() * (EATERY.eatMax - EATERY.eatMin)) *
          (head.persona === 'foodie' ? 0.8 : head.persona === 'sleepy' ? 1.25 : 1);
        const dish = dishById(head.dish);
        events.push({
          type: 'dish-served',
          dinerId: head.id,
          citizenKey: head.identity?.key,
          name: head.identity?.name,
          dish: head.dish,
          gratefulDelta: creditTreat(state, head) || undefined,
          line: `阿嬤：${displayName(head)}，你的${dish.name}${head.egg ? '加蛋' : ''}好囉，趁熱吃`,
        });
        state.cookT = 0;
      }
    }
  }

  for (const d of [...state.diners]) {
    d.phaseT += dt;
    const timeout = PHASE_TIMEOUT[d.phase];
    if (timeout !== undefined && d.phaseT > timeout && !d.arrived) {
      state.kitchen = state.kitchen.filter((id) => id !== d.id);
      state.diners = state.diners.filter((o) => o.id !== d.id);
      state.stats.stuck++;
      events.push({ type: 'stuck', dinerId: d.id });
      continue;
    }
    if (d.phase === 'waiting') {
      d.patienceT -= dt;
      if (d.patienceT <= 0) {
        state.stats.leftAngry++;
        if (d.identity) dinerBookEntry(state, d.identity.key).angryLeaves++;
        noteOutcome(state, d, 'angry', EATERY.angryCooldownSec);
        events.push({
          type: 'left-angry',
          capsRefund: refundTreat(state, d) || undefined,
          dinerId: d.id,
          line: `${displayName(d)}：${pick(ANGRY_LINES, rng())}`,
          citizenKey: d.identity?.key,
          name: d.identity?.name,
        });
        startLeave(state, d);
      }
    } else if (d.phase === 'eating') {
      d.eatT -= dt;
      if (d.eatT <= 0) {
        const dish = dishById(d.dish);
        state.stats.served++;
        // 玩家請的這碗在請客當下已進 till，食客不再付第二次
        if (!d.treatedByPlayer) state.stats.till += dish.price;
        const sharedChat = d.chattedWith.length > 0;
        noteOutcome(state, d, sharedChat ? 'shared' : 'served');
        if (d.identity) {
          const entry = dinerBookEntry(state, d.identity.key);
          if (!d.treatedByPlayer) entry.totalSpend += dish.price;
          entry.dishCounts[d.dish]++;
          entry.servedVisits++;
          entry.cooldownRemainSec = Math.max(entry.cooldownRemainSec, EATERY.satietyCooldownSec);
        }
        events.push({
          type: 'paid',
          dinerId: d.id,
          citizenKey: d.identity?.key,
          name: d.identity?.name,
          dish: d.dish,
          need: d.need,
          spend: d.treatedByPlayer ? 0 : dish.price,
          hungerClear: Math.min(1, dish.hungerClear + (d.egg ? 0.1 : 0)),
          line: d.treatedByPlayer
            ? d.identity
              ? `${displayName(d)}：吃飽了，市長這碗我記住了`
              : `${displayName(d)}：吃飽了，謝謝市長招待`
            : `${displayName(d)}：吃飽了，阿嬤的手藝沒話說，錢放桌上囉`,
          grudgeDelta: d.identity && d.mood >= 0 && d.identity.grudge > 0 ? -1 : undefined,
        });
        startLeave(state, d);
      }
    }
  }
  state.diners = state.diners.filter((d) => d.phase !== 'done');

  /* 併桌聊天：同桌兩位都坐定才聊，每對每趟一次，補耐心不給貨幣。
   * 熟桌友台詞不同——關係有延續，不是每次重抽陌生人。 */
  for (const a of state.diners) {
    if (!a.entered || !a.arrived || a.chatCdT > 0) continue;
    if (a.phase !== 'waiting' && a.phase !== 'eating') continue;
    const b = state.diners.find(
      (o) =>
        o.id !== a.id &&
        o.table === a.table &&
        o.entered &&
        o.arrived &&
        (o.phase === 'waiting' || o.phase === 'eating') &&
        !a.chattedWith.includes(o.id),
    );
    if (!b || rng() >= dt * 0.05) continue;
    a.chattedWith.push(b.id);
    b.chattedWith.push(a.id);
    a.chatCdT = 30;
    b.chatCdT = 30;
    a.patienceT += EATERY.chatPatienceBonus;
    b.patienceT += EATERY.chatPatienceBonus;
    if (a.mood < 2) a.mood++;
    if (b.mood < 2) b.mood++;
    if (a.identity) dinerBookEntry(state, a.identity.key).chats++;
    if (b.identity) dinerBookEntry(state, b.identity.key).chats++;
    if (a.identity && b.identity) {
      const ea = dinerBookEntry(state, a.identity.key);
      const eb = dinerBookEntry(state, b.identity.key);
      ea.sharedTables++;
      eb.sharedTables++;
      ea.lastTablemate = b.identity.name;
      eb.lastTablemate = a.identity.name;
    }
    state.stats.sharedChats++;
    const known =
      a.identity !== null &&
      b.identity !== null &&
      state.book[a.identity.key]?.lastTablemate === b.identity.name;
    events.push({
      type: 'table-chat',
      dinerId: a.id,
      citizenKey: a.identity?.key,
      name: a.identity?.name,
      line: known
        ? `${displayName(a)}：${displayName(b)}又併到同一桌啦，你也點${dishById(b.dish).name}喔`
        : `${displayName(a)}：${displayName(b)}你常來喔？阿嬤的${dishById(a.dish).name}真的好吃`,
    });
  }

  /* 玩家同桌：坐著陪等菜會聊天補耐心；桌友離席（付錢/怒離/
   * 嚇跑）session 結束，位子釋放。聊天不給貨幣，感恩只來自
   * 真的掏罐蓋請客——坐著蹭不能刷關係。 */
  if (state.playerTable) {
    const mate = dinerById(state, state.playerTable.dinerId);
    if (!mate || (mate.phase !== 'waiting' && mate.phase !== 'eating')) {
      events.push({
        type: 'player-table-ended',
        dinerId: state.playerTable.dinerId,
        citizenKey: mate?.identity?.key,
        name: mate?.identity?.name,
      });
      state.playerTable = null;
    } else {
      state.playerTable.chatT -= dt;
      if (state.playerTable.chatT <= 0) {
        state.playerTable.chatT = EATERY.playerChatIntervalSec;
        state.playerTable.chats++;
        state.stats.playerChats++;
        mate.shared = true; // 真的聊過才算併桌，坐下立刻走不算
        if (mate.phase === 'waiting') mate.patienceT += 3;
        if (mate.mood < 2) mate.mood++;
        if (mate.identity) dinerBookEntry(state, mate.identity.key).playerChats++;
        const lines = PLAYER_TABLE_LINES[mate.persona];
        events.push({
          type: 'player-table-chat',
          dinerId: mate.id,
          citizenKey: mate.identity?.key,
          name: mate.identity?.name,
          line: `${displayName(mate)}：${lines[(state.playerTable.chats - 1) % lines.length]}`,
        });
      }
    }
  }
  return events;
}

const PLAYER_TABLE_LINES: Record<DinerPersona, readonly string[]> = {
  foodie: ['市長你也懂吃，這家滷汁是全城第一', '等菜的時候最香了，你聞到沒'],
  grumpy: ['坐就坐，不要搶我的蛋', '哼，市長陪等菜……還算有誠意'],
  dancer: ['吃飽要去廣場跳舞，市長一起？', '這家的節奏跟音樂一樣好'],
  timid: ['市長坐對面……我慢慢吃就好', '謝謝你陪我等，不那麼緊張了'],
  showoff: ['大家看，我跟市長同桌吃飯', '這桌今天最有面子啦'],
  sleepy: ['吃飽想睡……市長不要吵我', '暖暖的湯，眼睛要閉起來了'],
};

/* ---------------- 玩家併桌請客（2026-12-31） ----------------
 * 紅隊主判：小吃店是活人模擬，玩家沒有決定可做。玩家現在能
 * 坐到食客對面（佔位、聊天陪等菜），再決定要不要掏罐蓋請他
 * 這碗：請客換感恩+帳本記憶，坐著蹭只補耐心不給關係；
 * 記仇的人會拒絕同桌——關係差不是按鈕能跳過的。 */
export type PlayerTableReason =
  | 'ok'
  | 'no-diner'
  | 'not-seated'
  | 'seat-taken'
  | 'refused'
  | 'already'
  | 'caps'
  | 'already-treated'
  | 'no-session';

export interface PlayerTableResult {
  ok: boolean;
  reason: PlayerTableReason;
  line: string;
  /** 請客成本（罐蓋），live 扣錢；坐下本身免費。 */
  cost: number;
  gratefulDelta: number;
  table: number;
  seat: number;
  seatPoint: EateryPoint | null;
}

const JOIN_LINES: Record<DinerPersona, string> = {
  foodie: '市長坐！我跟你說這家要怎麼點',
  grumpy: '……坐吧，不要一直看我的碗',
  dancer: '市長一起吃！這桌熱鬧起來了',
  timid: '市、市長坐對面嗎……好、好喔',
  showoff: '市長選我這桌！大家有看到嗎',
  sleepy: '嗯……市長坐，菜來了叫我',
};
const TREAT_LINES: Record<DinerPersona, string> = {
  foodie: '市長請客？！那我再加一顆蛋……開玩笑的，謝謝啦',
  grumpy: '哼……這碗算你有誠意，我記住了',
  dancer: '市長請客！吃飽我跳一支給你看',
  timid: '謝、謝謝市長，我會慢慢吃完的',
  showoff: '市長請我吃飯！這事我要講一個禮拜',
  sleepy: '謝謝……吃飽睡得更香了',
};

function playerTableFail(reason: PlayerTableReason, line = ''): PlayerTableResult {
  return {
    ok: false,
    reason,
    line,
    cost: 0,
    gratefulDelta: 0,
    table: -1,
    seat: -1,
    seatPoint: null,
  };
}

/** 這位食客對面現在坐不坐得下玩家（live 標籤與規則共用判定）。 */
export function canJoinPlayerTable(state: EateryState, id: number): boolean {
  const d = dinerById(state, id);
  if (!d || !d.arrived || (d.phase !== 'waiting' && d.phase !== 'eating')) return false;
  if (state.playerTable?.dinerId === id) return false; // 已同桌，標籤不重複承諾坐下
  if (state.wantedInsideStars >= 1) return false; // 通緝中沒人跟市長同桌
  if (d.identity && d.identity.grudge - d.identity.grateful >= 3) return false; // 記仇拒絕，標籤先講清
  const opposite = 1 - d.seat;
  return !state.diners.some(
    (o) => o.id !== d.id && o.table === d.table && o.seat === opposite && o.phase !== 'done',
  );
}

export function joinPlayerTable(state: EateryState, id: number): PlayerTableResult {
  const d = dinerById(state, id);
  if (!d) return playerTableFail('no-diner');
  if (!d.arrived || (d.phase !== 'waiting' && d.phase !== 'eating'))
    return playerTableFail('not-seated');
  if (state.playerTable?.dinerId === id) {
    return {
      ok: true,
      reason: 'already',
      line: '',
      cost: 0,
      gratefulDelta: 0,
      table: d.table,
      seat: 1 - d.seat,
      seatPoint: seatPoint(d.table, 1 - d.seat),
    };
  }
  if (d.identity && d.identity.grudge - d.identity.grateful >= 3) {
    return playerTableFail('refused', `${displayName(d)}：不要跟我同桌，市長你先想想自己做過什麼`);
  }
  if (!canJoinPlayerTable(state, id))
    return playerTableFail('seat-taken', `${displayName(d)}：這桌滿啦，市長坐別桌啦`);
  state.playerTable = {
    table: d.table,
    seat: 1 - d.seat,
    dinerId: d.id,
    chatT: EATERY.playerChatIntervalSec,
    chats: 0,
  };
  state.stats.playerJoins++;
  if (!d.playerJoined) {
    d.playerJoined = true;
    if (d.phase === 'waiting') d.patienceT += EATERY.playerJoinPatience;
    if (d.mood < 2) d.mood++;
  }
  const familiar = d.identity !== null && (state.book[d.identity.key]?.playerChats ?? 0) >= 3;
  return {
    ok: true,
    reason: 'ok',
    line: familiar
      ? `${displayName(d)}：市長又來坐我對面啦，老位子`
      : `${displayName(d)}：${JOIN_LINES[d.persona]}`,
    cost: 0,
    gratefulDelta: 0,
    table: d.table,
    seat: 1 - d.seat,
    seatPoint: seatPoint(d.table, 1 - d.seat),
  };
}

/** 玩家離桌（走開/離店）：位子釋放，不罰。 */
export function leavePlayerTable(state: EateryState): boolean {
  if (!state.playerTable) return false;
  state.playerTable = null;
  return true;
}

/**
 * 請同桌食客這碗：花罐蓋（菜價）換感恩與帳本記憶，每趟一次。
 * 錢進 till、食客付錢時不再收第二次；罐蓋不夠就只是坐著聊。
 */
export function treatTablemate(state: EateryState, caps: number): PlayerTableResult {
  const session = state.playerTable;
  if (!session) return playerTableFail('no-session');
  const d = dinerById(state, session.dinerId);
  if (!d || (d.phase !== 'waiting' && d.phase !== 'eating')) return playerTableFail('not-seated');
  if (state.wantedInsideStars >= 1)
    return playerTableFail('refused', `${displayName(d)}：市長被通緝還請客？！我先走了`);
  if (d.treatedByPlayer) return playerTableFail('already-treated');
  const dish = dishById(d.dish);
  if (caps < dish.price)
    return playerTableFail('caps', `阿嬤：市長罐蓋不夠啦，這碗${String(dish.price)}個`);
  d.treatedByPlayer = true;
  d.mood = 2;
  if (d.phase === 'waiting') d.patienceT += EATERY.treatPatience;
  state.stats.till += dish.price;
  state.stats.playerTreats++;
  state.stats.playerTreatSpend += dish.price;
  // 等待期先不入帳：菜上桌（dish-served）才記感恩，沒吃到退錢
  const gratefulDelta = d.phase === 'eating' ? creditTreat(state, d) : 0;
  return {
    ok: true,
    reason: 'ok',
    line: `${displayName(d)}：${TREAT_LINES[d.persona]}`,
    cost: dish.price,
    gratefulDelta,
    table: d.table,
    seat: session.seat,
    seatPoint: seatPoint(session.table, session.seat),
  };
}

/* ---------------- 食客是人：互動與後果 ----------------
 * 幫忙端菜（只在他的菜正在煮時有效，加速上菜、零成本所以
 * 不給感恩）、蹭（補耐心）、衝撞（等菜時記仇扣耐心；吃飯時
 * 撞翻湯直接怒離+記仇——餐桌禮儀有後果）。 */
export type DinerAction = 'help-serve' | 'rub' | 'bump';

export interface DinerInteractResult {
  ok: boolean;
  line: string;
  grudgeDelta: number;
  gratefulDelta: number;
  left: boolean;
  capsRefund: number;
}

const HELP_LINES: Record<DinerPersona, string> = {
  foodie: '市長幫我端菜？那我不客氣開動啦',
  grumpy: '動作快一點啦……謝了',
  dancer: '市長端菜都有節奏感',
  timid: '謝、謝謝市長，剛才等得好緊張',
  showoff: '大家看，市長親自幫我上菜',
  sleepy: '菜來了？那我吃完再睡……謝謝',
};
const RUB_LINES: Record<DinerPersona, string> = {
  foodie: '市長也想吃嗎？分你一口……就一口',
  grumpy: '蹭什麼蹭，湯要灑了……好啦',
  dancer: '市長坐這桌一起吃啊',
  timid: '市長好乖，不吵我吃飯',
  showoff: '市長最喜歡跟我同桌了',
  sleepy: '暖暖的……吃飽想睡……',
};
const BUMP_LINES: Record<DinerPersona, string> = {
  foodie: '欸！我的飯差點翻啦！',
  grumpy: '走路不看路喔市長！',
  dancer: '哎呀，筷子都掉了',
  timid: '嗚……不要撞桌子啦……',
  showoff: '市長！大家都在看欸！',
  sleepy: '……被撞醒了啦',
};

export function interactDiner(
  state: EateryState,
  id: number,
  action: DinerAction,
): DinerInteractResult {
  const fail: DinerInteractResult = {
    ok: false,
    line: '',
    grudgeDelta: 0,
    gratefulDelta: 0,
    left: false,
    capsRefund: 0,
  };
  const d = dinerById(state, id);
  if (!d || d.phase === 'leave' || d.phase === 'done') return fail;
  if (d.phase === 'approach' && !d.entered) return fail;
  if (action === 'help-serve') {
    // 只有他的菜正在煮時幫得上忙（端菜加速），每趟一次
    if (d.helped || d.phase !== 'waiting' || state.kitchen[0] !== d.id) return fail;
    d.helped = true;
    noteOutcome(state, d, 'helped');
    d.mood = Math.min(2, d.mood + 1);
    d.patienceT += 12;
    state.cookT *= 0.35;
    return {
      ok: true,
      line: `${displayName(d)}：${HELP_LINES[d.persona]}`,
      grudgeDelta: 0,
      gratefulDelta: 0,
      left: false,
      capsRefund: 0,
    };
  }
  if (action === 'rub') {
    if (d.rubCdT > 0) return fail;
    d.rubCdT = 10;
    d.patienceT += 4;
    if (d.mood < 0) d.mood++;
    return {
      ok: true,
      line: `${displayName(d)}：${RUB_LINES[d.persona]}`,
      grudgeDelta: 0,
      gratefulDelta: 0,
      left: false,
      capsRefund: 0,
    };
  }
  // bump
  if (d.bumpCdT > 0) return fail;
  d.bumpCdT = EATERY.bumpCooldownSec;
  const spilled = d.phase === 'eating';
  d.mood = Math.max(-2, d.mood - (spilled ? 2 : 1));
  d.patienceT -= d.persona === 'timid' ? 14 : d.persona === 'grumpy' ? 10 : 8;
  const left = spilled || d.mood <= -2 || d.patienceT <= 0;
  // 撞自己桌友：同桌立刻結束，剛撞完人不能坐對面聊天
  if (state.playerTable?.dinerId === d.id) state.playerTable = null;
  const capsRefund = left ? refundTreat(state, d) : 0;
  noteOutcome(state, d, left ? 'angry' : 'bumped', left ? EATERY.angryCooldownSec : 0);
  if (left) {
    state.stats.leftAngry++;
    if (d.identity) dinerBookEntry(state, d.identity.key).angryLeaves++;
    startLeave(state, d);
  }
  return {
    ok: true,
    line: left
      ? spilled
        ? `${displayName(d)}：湯都翻了啦！市長你給我記住！`
        : `${displayName(d)}：不吃了啦！市長你給我記住！`
      : `${displayName(d)}：${BUMP_LINES[d.persona]}`,
    grudgeDelta: d.identity ? 1 : 0,
    gratefulDelta: 0,
    left,
    capsRefund,
  };
}

/* 食客帳本存檔（live store JSON；壞存檔不炸、欄位夾值）。 */
export interface EateryBookSave {
  book: Record<string, DinerBookEntry>;
}

export function serializeEateryBook(state: EateryState): EateryBookSave {
  return { book: JSON.parse(JSON.stringify(state.book)) as typeof state.book };
}

export function restoreEateryBook(state: EateryState, saved: unknown): boolean {
  if (typeof saved !== 'object' || saved === null) return false;
  const s = saved as { book?: unknown };
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  if (typeof s.book === 'object' && s.book !== null) {
    state.book = {};
    const outcomes: DinerOutcome[] = [
      'none',
      'served',
      'shared',
      'helped',
      'treated',
      'bumped',
      'angry',
      'scared',
    ];
    for (const [key, raw] of Object.entries(s.book as Record<string, unknown>)) {
      if (typeof raw !== 'object' || raw === null) continue;
      const e = raw as Partial<Record<keyof DinerBookEntry, unknown>>;
      const dc =
        typeof e.dishCounts === 'object' && e.dishCounts !== null
          ? (e.dishCounts as Record<string, unknown>)
          : {};
      const dishTotal =
        num(dc['lu-rou']) + num(dc['dry-noodle']) + num(dc['greens']) + num(dc['soup']);
      state.book[key] = {
        visits: num(e.visits),
        servedVisits: Math.max(num(e.servedVisits), Math.min(num(e.visits), dishTotal)),
        totalSpend: num(e.totalSpend),
        dishCounts: {
          'lu-rou': num(dc['lu-rou']),
          'dry-noodle': num(dc['dry-noodle']),
          greens: num(dc['greens']),
          soup: num(dc['soup']),
        },
        sharedTables: num(e.sharedTables),
        angryLeaves: num(e.angryLeaves),
        scaredLeaves: num(e.scaredLeaves),
        lastOutcome: outcomes.includes(e.lastOutcome as DinerOutcome)
          ? (e.lastOutcome as DinerOutcome)
          : 'none',
        lastTablemate: typeof e.lastTablemate === 'string' ? e.lastTablemate.slice(0, 24) : '',
        cooldownRemainSec: Math.min(300, num(e.cooldownRemainSec)),
        chats: num(e.chats),
        playerTreats: num(e.playerTreats),
        lastTreatedDish: DISHES.some((d) => d.id === e.lastTreatedDish)
          ? (e.lastTreatedDish as DishId)
          : '',
        playerChats: num(e.playerChats),
      };
    }
  }
  return true;
}
