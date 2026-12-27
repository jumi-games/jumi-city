/**
 * 超商活人循環（2026-12-27，紅隊裁決：不要蓋第四間空店）。
 *
 * 昨日三間室內被判「技術是地基，玩法是佈景」：活動點是販賣機、
 * 幸福無 sink、躲藏洗星是最優解。本模組讓超商自己活著：真市民
 * 進店逛貨架、排隊、結帳、離店（玩家不在也跑，不是進門才生假人）；
 * 店員阿珠記得你（生客/常客/通緝犯三態：台詞、價格、訂單資格，
 * 記憶存檔跨場次）；櫃台偶爾喊訂單（叼罐頭給排隊市民/送包裹到
 * 門口），報酬校準「在超商打工」上限約 313 罐蓋/時（最快間隔
 * 80 秒+最短送達≈0.5 秒），低於事件全勤 350/時。
 * 一件事修三個洞：回訪（常客折扣+訂單）、躲藏目擊（阿珠本人與
 * 客人進門都目擊，通緝躲店衰減不加速、客人嚇跑且新客不進）、
 * 發現性（門口人流+訂單喊聲）。
 *
 * 純規則層（零 import，可單檔編譯給 live）：狀態機/佇列/耐心/
 * 店員記憶/訂單經濟在這裡；市民身體移動與渲染由 live 膠水負責，
 * 身體走到路徑點時呼叫 arriveCustomer。座標為超商局部座標
 * （原點=建築中心，門在 +z 牆），佈局數字與 interiors.ts 的
 * store def 對齊（測試交叉驗證，改佈局要兩邊一起改）。
 */

export const SHOP = {
  /** 同時在店內+路上顧客上限（身體由 live 徵用真市民）。 */
  maxCustomers: 6,
  /** 結帳佇列容量（含正在結帳者）。 */
  queueCapacity: 4,
  spawnIntervalMin: 8,
  spawnIntervalMax: 12,
  browseMin: 10,
  browseMax: 18,
  checkoutSec: 6.5,
  patienceMin: 26,
  patienceMax: 42,
  walkSpeed: 4.4,
  /** 訂單報酬與間隔：紅隊重算最短送達（櫃台→門口 12.2 距離/貓跑速
   *  11≈1.1 秒，排隊首位客人甚至貼櫃台≈0 秒），舊間隔 70 秒上限
   *  7/71*3600≈355/時破表。間隔拉到 80-100：上限 7/80.5*3600≈313/時，
   *  典型 7/(90+3)≈271/時。事件全勤 350/時仍是最佳賺法。 */
  orderReward: 7,
  orderIntervalMin: 80,
  orderIntervalMax: 100,
  /** 貓跑速（live 類比曲線推滿 11），最短送達時間計算用。 */
  catRunSpeed: 11,
  /** 訂單互動半徑：貼身距離，接單貼櫃台、交單貼客人身體。 */
  orderInteractRadius: 2.0,
  /** 來店計數冷卻：進出門舞蹈刷常客/禮物失效。 */
  visitCooldownSec: 120,
  /** 常客禮物門檻：累計消費每 40 或完成訂單每 5 次一份（綁消費不綁進門）。 */
  giftSpendStep: 40,
  giftOrderStep: 5,
  orderTimeoutSec: 75,
  /** 常客門檻：來店次數或累計消費任一達標。 */
  regularVisits: 3,
  regularSpent: 20,
  regularDiscount: 1,
  wantedSurcharge: 1,
  /** 店員目擊通緝後記仇秒數：期間無訂單、無折扣、價格+1。 */
  wantedMemorySec: 150,
} as const;

/** 超商局部佈局（對齊 interiors.ts store：門 x=-3.4、櫃台 x=4.6）。 */
export const SHOP_LAYOUT = {
  doorX: -3.4,
  doorZ: 5.5,
  /** 門外集結點（進店前先到這裡，對準門洞不穿牆）。 */
  stagingOut: { x: -3.4, z: 10.5 },
  /** 門內落點。 */
  doorInside: { x: -3.4, z: 3.4 },
  /** 貨架南端走廊 z（貨架 z 範圍 -4.2..1.0，走廊在 1.9）。 */
  corridorZ: 1.9,
  /** 排隊區入口（櫃台前走廊東端，避開桌子 x>=3.7,z>=1.8）。 */
  queueStaging: { x: 3.2, z: 1.9 },
  /** 逛貨架站位（走道中央，不埋進貨架盒）。 */
  browseSpots: [
    { x: -6.3, z: -1.6 },
    { x: -2.9, z: -2.6 },
    { x: 0.5, z: -1.6 },
    { x: -2.9, z: 0.4 },
  ],
  /** 結帳佇列站位（櫃台前 x=4.6 往南排，尾端彎向走廊）。 */
  queueSlots: [
    { x: 4.6, z: -1.7 },
    { x: 4.6, z: -0.35 },
    { x: 4.6, z: 1.0 },
    { x: 3.2, z: 1.9 },
  ],
  counter: { x: 4.6, z: -1.6 },
  doorDrop: { x: -3.4, z: 7.6 },
} as const;

export interface ShopPoint {
  x: number;
  z: number;
  tag?: 'staging' | 'door' | 'corridor' | 'browse' | 'slot' | 'exit';
}

export type CustomerPhase =
  'approach' | 'browse' | 'toQueue' | 'queue' | 'checkout' | 'leave' | 'done';

export interface ShopCustomer {
  id: number;
  phase: CustomerPhase;
  /** 待走路徑點（局部座標），live 身體走到 path[0] 呼叫 arrive。 */
  path: ShopPoint[];
  browseSpot: number;
  /** 本階段已耗秒數（卡死保險與計時）。 */
  phaseT: number;
  /** 逛貨架/結帳剩餘秒（到站後才開始扣）。 */
  timerT: number;
  arrived: boolean;
  patienceT: number;
  spend: number;
  entered: boolean;
}

export interface ClerkMemory {
  visitCount: number;
  totalSpent: number;
  ordersDone: number;
  giftsGiven: number;
  lastWantedAt: number | null;
  /** 上次「計數」來店時間（冷卻內進門不更新）。 */
  lastVisitAt: number | null;
}

export type ClerkRelation = 'stranger' | 'regular' | 'wanted';

export interface ShopOrder {
  kind: 'queue' | 'door';
  customerId: number | null;
  reward: number;
  state: 'offered' | 'carrying';
  expiresAt: number;
}

export interface ShopState {
  customers: ShopCustomer[];
  /** 結帳佇列（customer id，[0]=正在/即將結帳）。 */
  queue: number[];
  spawnT: number;
  nextId: number;
  memory: ClerkMemory;
  /** 通緝玩家目前在店內的星數（0=不在/無星），tick 每幀同步；
   *  >=1 阿珠+客人目擊，>=2 客人嚇跑且新客不生成。 */
  wantedInsideStars: number;
  witnessNotified: boolean;
  order: ShopOrder | null;
  orderT: number;
  stats: {
    spawned: number;
    served: number;
    leftAngry: number;
    scared: number;
    stuck: number;
    ordersDone: number;
    ordersExpired: number;
    till: number;
  };
}

export interface ShopEvent {
  type:
    | 'want-customer'
    | 'entered'
    | 'browse-line'
    | 'checkout'
    | 'left-angry'
    | 'scared'
    | 'witnessed'
    | 'stuck'
    | 'done'
    | 'order-offered'
    | 'order-expired'
    | 'order-target-gone';
  customerId?: number | undefined;
  line?: string | undefined;
  spend?: number | undefined;
}

export function createShopState(): ShopState {
  return {
    customers: [],
    queue: [],
    spawnT: 2,
    nextId: 1,
    memory: {
      visitCount: 0,
      totalSpent: 0,
      ordersDone: 0,
      giftsGiven: 0,
      lastWantedAt: null,
      lastVisitAt: null,
    },
    wantedInsideStars: 0,
    witnessNotified: false,
    order: null,
    orderT: 16,
    stats: {
      spawned: 0,
      served: 0,
      leftAngry: 0,
      scared: 0,
      stuck: 0,
      ordersDone: 0,
      ordersExpired: 0,
      till: 0,
    },
  };
}

/* ---------------- 店員記憶：生客 / 常客 / 通緝犯 ---------------- */

export function clerkRelation(mem: ClerkMemory, now: number, stars: number): ClerkRelation {
  if (stars >= 2) return 'wanted';
  if (mem.lastWantedAt !== null && now - mem.lastWantedAt < SHOP.wantedMemorySec) return 'wanted';
  if (mem.visitCount >= SHOP.regularVisits || mem.totalSpent >= SHOP.regularSpent) return 'regular';
  return 'stranger';
}

/** 付費活動點價格：常客 -1（最低 1），通緝犯記憶期 +1。 */
export function priceFor(cost: number, relation: ClerkRelation): number {
  if (cost <= 0) return cost;
  if (relation === 'regular') return Math.max(1, cost - SHOP.regularDiscount);
  if (relation === 'wanted') return cost + SHOP.wantedSurcharge;
  return cost;
}

const GREET: Record<ClerkRelation, readonly string[]> = {
  stranger: [
    '歡迎光臨～罐頭在櫃台，叼一個送市民吧',
    '市長第一次來？貨架隨便逛，不要跳上去喔（跳了也沒關係）',
    '今天的罐頭很新鮮喵',
  ],
  regular: [
    '市長又來啦！老樣子，常客價算你便宜一點',
    '阿珠都記得你愛吃鮪魚的，櫃台幫你留好了',
    '常客來囉～有訂單我第一個喊你幫忙',
  ],
  wanted: [
    '市長……你上次帶著警車進來，阿珠心臟還在跳啦',
    '先說好，這次不要連累小店，買完快走',
    '外面沒警車吧？阿珠先把門簾拉下來一半',
  ],
};

export function clerkGreetLine(
  mem: ClerkMemory,
  now: number,
  stars: number,
  roll: number,
): { relation: ClerkRelation; line: string } {
  const relation = clerkRelation(mem, now, stars);
  const pool = GREET[relation];
  const base = pool[Math.floor(roll * pool.length) % pool.length] ?? pool[0] ?? '';
  // 1 星不蓋掉三態台詞：阿珠不報警、但記住了（目擊機制照常生效）
  const line = stars === 1 ? `${base}（外面有警車？阿珠不報警，但阿珠記住了）` : base;
  return { relation, line };
}

/** 活動點按鈕標籤換成實際價格（常客價/通緝加價要看得見）。 */
export function spotLabelWithPrice(label: string, actualCost: number): string {
  return label.replace(/\d+罐蓋/, `${String(actualCost)}罐蓋`);
}

/**
 * 玩家進店：距上次計數 >=120 秒才算一次來店（進出門舞蹈刷不動）。
 * 通緝（>=1 星）進門阿珠本人目擊記仇，空店也算。
 */
export function notePlayerVisit(
  state: ShopState,
  now: number,
  stars: number,
): { relation: ClerkRelation; counted: boolean } {
  const mem = state.memory;
  const counted = mem.lastVisitAt === null || now - mem.lastVisitAt >= SHOP.visitCooldownSec;
  if (counted) {
    mem.visitCount++;
    mem.lastVisitAt = now;
  }
  if (stars >= 1) mem.lastWantedAt = now;
  return { relation: clerkRelation(mem, now, stars), counted };
}

/**
 * 常客小禮物（幸福）：綁累計消費/訂單完成，不綁進門次數。
 * 消費或交單後呼叫；達新門檻回 true 並記帳（進出門刷不到）。
 */
export function claimRegularGift(state: ShopState, now: number, stars: number): boolean {
  const mem = state.memory;
  if (clerkRelation(mem, now, stars) !== 'regular') return false;
  const due =
    Math.floor(mem.totalSpent / SHOP.giftSpendStep) +
    Math.floor(mem.ordersDone / SHOP.giftOrderStep);
  if (due <= mem.giftsGiven) return false;
  mem.giftsGiven++;
  return true;
}

/* 阿珠記憶存檔：比照具名市民 store 模式（live 用 store.get/set JSON）。
 * 時間欄位存「剩餘秒數」不存絕對時鐘——game.elapsed 每場重置，
 * 存絕對值會讓記仇/冷卻跨場次錯亂。 */
export interface ClerkMemorySave {
  visitCount: number;
  totalSpent: number;
  ordersDone: number;
  giftsGiven: number;
  wantedRemainSec: number;
  visitCooldownRemainSec: number;
}

export function serializeClerkMemory(mem: ClerkMemory, now: number): ClerkMemorySave {
  return {
    visitCount: mem.visitCount,
    totalSpent: mem.totalSpent,
    ordersDone: mem.ordersDone,
    giftsGiven: mem.giftsGiven,
    wantedRemainSec:
      mem.lastWantedAt === null ? 0 : Math.max(0, SHOP.wantedMemorySec - (now - mem.lastWantedAt)),
    visitCooldownRemainSec:
      mem.lastVisitAt === null ? 0 : Math.max(0, SHOP.visitCooldownSec - (now - mem.lastVisitAt)),
  };
}

export function restoreClerkMemory(state: ShopState, saved: unknown, now: number): boolean {
  if (typeof saved !== 'object' || saved === null) return false;
  const s = saved as Partial<Record<keyof ClerkMemorySave, unknown>>;
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  const mem = state.memory;
  mem.visitCount = num(s.visitCount);
  mem.totalSpent = num(s.totalSpent);
  mem.ordersDone = num(s.ordersDone);
  mem.giftsGiven = num(s.giftsGiven);
  const wantedRemain = num(s.wantedRemainSec);
  mem.lastWantedAt =
    wantedRemain > 0
      ? now - (SHOP.wantedMemorySec - Math.min(wantedRemain, SHOP.wantedMemorySec))
      : null;
  const cooldownRemain = num(s.visitCooldownRemainSec);
  mem.lastVisitAt =
    cooldownRemain > 0
      ? now - (SHOP.visitCooldownSec - Math.min(cooldownRemain, SHOP.visitCooldownSec))
      : null;
  return true;
}

export function notePlayerSpend(state: ShopState, amount: number): void {
  if (amount > 0) state.memory.totalSpent += amount;
}

export function noteWantedWitness(state: ShopState, now: number): void {
  state.memory.lastWantedAt = now;
}

/* ---------------- 顧客循環 ---------------- */

const BROWSE_LINES = [
  '這罐頭看起來不錯……',
  '阿珠，今天有新到的魚乾嗎？',
  '逛一逛，順便躲太陽',
  '市長的超商，東西就是齊',
] as const;
const CHECKOUT_LINES = ['結帳～謝謝阿珠', '就這些，罐蓋給你', '買好了，回家餵貓'] as const;
const ANGRY_LINES = [
  '排太久了啦，我去市場買',
  '隊伍都不動，算了算了',
  '等到肚子都餓了，不買了！',
] as const;
const SCARED_LINES = [
  '警車在找市長？！我先走了',
  '不要連累我，我什麼都沒看見',
  '快走快走！',
] as const;

const pick = (pool: readonly string[], roll: number): string =>
  pool[Math.floor(roll * pool.length) % pool.length] ?? pool[0] ?? '';

const pt = (p: { x: number; z: number }, tag?: ShopPoint['tag']): ShopPoint =>
  tag ? { x: p.x, z: p.z, tag } : { x: p.x, z: p.z };

function leavePath(): ShopPoint[] {
  return [
    pt(SHOP_LAYOUT.queueStaging, 'corridor'),
    pt(SHOP_LAYOUT.doorInside, 'corridor'),
    pt({ x: SHOP_LAYOUT.doorX, z: SHOP_LAYOUT.doorZ }, 'door'),
    pt({ x: SHOP_LAYOUT.doorX, z: 9.5 }, 'exit'),
  ];
}

function browseLeavePath(c: ShopCustomer): ShopPoint[] {
  const spot = SHOP_LAYOUT.browseSpots[c.browseSpot] ?? SHOP_LAYOUT.browseSpots[0];
  return [
    pt({ x: spot.x, z: SHOP_LAYOUT.corridorZ }, 'corridor'),
    pt(SHOP_LAYOUT.doorInside, 'corridor'),
    pt({ x: SHOP_LAYOUT.doorX, z: SHOP_LAYOUT.doorZ }, 'door'),
    pt({ x: SHOP_LAYOUT.doorX, z: 9.5 }, 'exit'),
  ];
}

export function customersInside(state: ShopState): number {
  return state.customers.filter(
    (c) =>
      c.phase === 'browse' ||
      c.phase === 'toQueue' ||
      c.phase === 'queue' ||
      c.phase === 'checkout',
  ).length;
}

export function customerById(state: ShopState, id: number): ShopCustomer | undefined {
  return state.customers.find((c) => c.id === id);
}

/**
 * 生成一位顧客（live 已徵用到真市民身體時呼叫，startLocal 是該市民
 * 現在的局部座標）。容量滿回 null。顧客獨立於玩家存在。
 */
export function spawnCustomer(
  state: ShopState,
  _startLocal: { x: number; z: number },
  rng: () => number,
): ShopCustomer | null {
  if (state.customers.length >= SHOP.maxCustomers) return null;
  const browseSpot = Math.floor(rng() * SHOP_LAYOUT.browseSpots.length);
  const spot = SHOP_LAYOUT.browseSpots[browseSpot] ?? SHOP_LAYOUT.browseSpots[0];
  const c: ShopCustomer = {
    id: state.nextId++,
    phase: 'approach',
    path: [
      pt(SHOP_LAYOUT.stagingOut, 'staging'),
      pt(SHOP_LAYOUT.doorInside, 'door'),
      pt({ x: spot.x, z: SHOP_LAYOUT.corridorZ }, 'corridor'),
      pt(spot, 'browse'),
    ],
    browseSpot,
    phaseT: 0,
    timerT: SHOP.browseMin + rng() * (SHOP.browseMax - SHOP.browseMin),
    arrived: false,
    patienceT: SHOP.patienceMin + rng() * (SHOP.patienceMax - SHOP.patienceMin),
    spend: 3 + Math.floor(rng() * 7),
    entered: false,
  };
  // 身體起點由 live 持有，規則只給路徑（_startLocal 供未來路徑規劃）
  state.customers.push(c);
  state.stats.spawned++;
  state.spawnT = SHOP.spawnIntervalMin + rng() * (SHOP.spawnIntervalMax - SHOP.spawnIntervalMin);
  return c;
}

/** live 徵不到市民時延後再試（不要每幀喊）。 */
export function deferSpawn(state: ShopState, sec: number): void {
  state.spawnT = Math.max(state.spawnT, sec);
}

function queueSlotPoint(state: ShopState, id: number): ShopPoint {
  const idx = Math.max(0, state.queue.indexOf(id));
  const slot = SHOP_LAYOUT.queueSlots[Math.min(idx, SHOP_LAYOUT.queueSlots.length - 1)];
  return pt(slot ?? SHOP_LAYOUT.queueSlots[0], 'slot');
}

/** 佇列變動後重排站位路徑（排隊的人往前挪）。 */
function refreshQueuePaths(state: ShopState): void {
  for (const id of state.queue) {
    const c = customerById(state, id);
    if (!c) continue;
    if (c.phase === 'queue') {
      c.path = [queueSlotPoint(state, id)];
      c.arrived = false;
    } else if (c.phase === 'toQueue') {
      const atStaging = c.path.length <= 1;
      c.path = atStaging
        ? [queueSlotPoint(state, id)]
        : [pt(SHOP_LAYOUT.queueStaging, 'corridor'), queueSlotPoint(state, id)];
      c.arrived = false;
    }
  }
}

function removeFromQueue(state: ShopState, id: number): void {
  const i = state.queue.indexOf(id);
  if (i >= 0) {
    state.queue.splice(i, 1);
    refreshQueuePaths(state);
  }
}

function startLeave(state: ShopState, c: ShopCustomer, fromBrowse: boolean): void {
  removeFromQueue(state, c.id);
  c.phase = 'leave';
  c.phaseT = 0;
  c.arrived = false;
  c.path = fromBrowse ? browseLeavePath(c) : leavePath();
}

/** 身體走到 path[0] 時 live 呼叫；回傳要呈現的事件。 */
export function arriveCustomer(state: ShopState, id: number, rng: () => number): ShopEvent[] {
  const c = customerById(state, id);
  if (!c || c.path.length === 0) return [];
  const events: ShopEvent[] = [];
  const reached = c.path.shift();
  if (reached?.tag === 'door' && c.phase === 'approach' && !c.entered) {
    c.entered = true;
    events.push({ type: 'entered', customerId: id });
    // 通緝玩家在店內：新進門客人即目擊（不因已目擊過就放行 calm 逛貨架）
    if (state.wantedInsideStars >= 1) {
      events.push({ type: 'witnessed', customerId: id });
      if (state.wantedInsideStars >= 2) {
        startLeave(state, c, true);
        state.stats.scared++;
        events.push({ type: 'scared', customerId: id, line: pick(SCARED_LINES, rng()) });
        return events;
      }
    }
  }
  if (c.path.length > 0) return events;
  c.arrived = true;
  c.phaseT = 0;
  if (c.phase === 'approach') {
    c.phase = 'browse';
    if (rng() < 0.55)
      events.push({ type: 'browse-line', customerId: id, line: pick(BROWSE_LINES, rng()) });
  } else if (c.phase === 'toQueue') {
    c.phase = 'queue';
  } else if (c.phase === 'leave') {
    c.phase = 'done';
    events.push({ type: 'done', customerId: id });
  }
  return events;
}

/**
 * 通緝玩家（>=2 星）在店內：店內客人嚇跑，連正在進門/路上的
 * approach 客人也轉身離開（嚇跑清場後不准新客 calm 進來逛）。
 * 佇列清空。已在 leave 的不重複嚇。
 */
export function scareCustomers(state: ShopState, rng: () => number): ShopEvent[] {
  const events: ShopEvent[] = [];
  for (const c of [...state.customers]) {
    if (c.phase === 'leave' || c.phase === 'done') continue;
    if (c.phase === 'browse' || (c.phase === 'approach' && c.entered)) {
      startLeave(state, c, true);
    } else if (c.phase === 'approach') {
      // 還沒進門：直接轉身走人，不進店
      removeFromQueue(state, c.id);
      c.phase = 'leave';
      c.phaseT = 0;
      c.arrived = false;
      c.path = [pt({ x: SHOP_LAYOUT.doorX, z: 9.5 }, 'exit')];
    } else {
      startLeave(state, c, false);
    }
    state.stats.scared++;
    events.push({ type: 'scared', customerId: c.id, line: pick(SCARED_LINES, rng()) });
  }
  state.queue = [];
  return events;
}

export interface ShopTickCtx {
  /** 玩家在店內或附近（訂單只喊給聽得到的人）。 */
  playerNear: boolean;
  stars: number;
  now: number;
  /** 玩家在店內時的星數（不在店內傳 0）：目擊/嚇跑/堵新客用。 */
  playerInsideStars?: number;
}

const PHASE_TIMEOUT: Partial<Record<CustomerPhase, number>> = {
  approach: 55,
  browse: 40,
  toQueue: 35,
  leave: 45,
};

/**
 * 推進一幀規則：生成節奏、逛/結帳計時、排隊耐心、訂單喊單與逾時、
 * 卡死保險。玩家不在附近時顧客照常循環（訂單計時暫停）。
 */
export function tickShop(
  state: ShopState,
  dt: number,
  ctx: ShopTickCtx,
  rng: () => number,
): ShopEvent[] {
  const events: ShopEvent[] = [];

  // 通緝玩家在店內：阿珠本人目擊記仇（空店也算，衰減不加速由
  // live 把 witnessed 事件轉 hideWitnessed）；>=2 星客人嚇跑、
  // 新客不生成（清場後重進窗口堵死）。1 星客人目擊但不逃。
  const insideStars = ctx.playerInsideStars ?? 0;
  state.wantedInsideStars = insideStars;
  if (insideStars >= 1) {
    state.memory.lastWantedAt = ctx.now;
    if (!state.witnessNotified) {
      state.witnessNotified = true;
      events.push({ type: 'witnessed' });
    }
    if (insideStars >= 2) events.push(...scareCustomers(state, rng));
  } else {
    state.witnessNotified = false;
  }

  state.spawnT -= dt;
  if (state.spawnT <= 0 && state.customers.length < SHOP.maxCustomers && insideStars < 2) {
    events.push({ type: 'want-customer' });
    state.spawnT = 1.5; // live 徵到會重設間隔；徵不到用 deferSpawn 延後
  }

  for (const c of [...state.customers]) {
    c.phaseT += dt;
    const timeout = PHASE_TIMEOUT[c.phase];
    if (timeout !== undefined && c.phaseT > timeout && !c.arrived) {
      removeFromQueue(state, c.id);
      state.customers = state.customers.filter((o) => o.id !== c.id);
      state.stats.stuck++;
      events.push({ type: 'stuck', customerId: c.id });
      continue;
    }
    if (c.phase === 'browse' && c.arrived) {
      c.timerT -= dt;
      if (c.timerT <= 0) {
        if (state.queue.length < SHOP.queueCapacity) {
          state.queue.push(c.id);
          c.phase = 'toQueue';
          c.phaseT = 0;
          c.arrived = false;
          const spot = SHOP_LAYOUT.browseSpots[c.browseSpot] ?? SHOP_LAYOUT.browseSpots[0];
          c.path = [
            pt({ x: spot.x, z: SHOP_LAYOUT.corridorZ }, 'corridor'),
            pt(SHOP_LAYOUT.queueStaging, 'corridor'),
            queueSlotPoint(state, c.id),
          ];
        } else {
          state.stats.leftAngry++;
          events.push({ type: 'left-angry', customerId: c.id, line: pick(ANGRY_LINES, rng()) });
          startLeave(state, c, true);
        }
      }
    } else if (c.phase === 'toQueue' || c.phase === 'queue') {
      c.patienceT -= dt;
      if (c.patienceT <= 0) {
        state.stats.leftAngry++;
        events.push({ type: 'left-angry', customerId: c.id, line: pick(ANGRY_LINES, rng()) });
        startLeave(state, c, false);
      } else if (c.phase === 'queue' && c.arrived && state.queue[0] === c.id) {
        c.phase = 'checkout';
        c.phaseT = 0;
        c.timerT = SHOP.checkoutSec;
      }
    } else if (c.phase === 'checkout') {
      c.timerT -= dt;
      if (c.timerT <= 0) {
        state.stats.served++;
        state.stats.till += c.spend;
        events.push({
          type: 'checkout',
          customerId: c.id,
          line: pick(CHECKOUT_LINES, rng()),
          spend: c.spend,
        });
        startLeave(state, c, false);
      }
    }
  }
  state.customers = state.customers.filter((c) => c.phase !== 'done');

  /* 櫃台訂單：店員只喊給附近的非通緝玩家聽 */
  if (state.order) {
    const o = state.order;
    if (ctx.now >= o.expiresAt) {
      state.order = null;
      state.stats.ordersExpired++;
      state.orderT =
        SHOP.orderIntervalMin + rng() * (SHOP.orderIntervalMax - SHOP.orderIntervalMin);
      events.push({ type: 'order-expired' });
    } else if (o.kind === 'queue' && o.customerId !== null) {
      const target = customerById(state, o.customerId);
      if (!target || target.phase === 'leave' || target.phase === 'done') {
        state.order = null;
        state.orderT = 30;
        events.push({ type: 'order-target-gone', customerId: o.customerId });
      }
    }
  } else if (ctx.playerNear) {
    state.orderT -= dt;
    if (state.orderT <= 0 && clerkRelation(state.memory, ctx.now, ctx.stars) !== 'wanted') {
      const queued = state.queue
        .map((id) => customerById(state, id))
        .filter(
          (c): c is ShopCustomer =>
            c !== undefined && (c.phase === 'queue' || c.phase === 'toQueue'),
        );
      const toQueue = queued.length > 0 && rng() < 0.65;
      const target = toQueue ? queued[queued.length - 1] : undefined;
      state.order = {
        kind: target ? 'queue' : 'door',
        customerId: target ? target.id : null,
        reward: SHOP.orderReward,
        state: 'offered',
        expiresAt: ctx.now + SHOP.orderTimeoutSec,
      };
      events.push({
        type: 'order-offered',
        customerId: target ? target.id : undefined,
        line: target
          ? '市長！幫阿珠叼個罐頭給排隊的客人，工錢 7 罐蓋！'
          : '市長！這包幫阿珠叼到門口，工錢 7 罐蓋！',
      });
    }
  }
  return events;
}

/** 訂單要叼的東西：排隊訂單=罐頭，門口包裹=parcel。 */
export function orderCarryKind(order: ShopOrder): 'can' | 'parcel' {
  return order.kind === 'queue' ? 'can' : 'parcel';
}

/** 玩家在櫃台接訂單（嘴裡有東西不能接）。 */
export function acceptOrder(state: ShopState, now: number, carrying: string | null): boolean {
  if (state.order?.state !== 'offered' || now >= state.order.expiresAt) return false;
  if (carrying !== null) return false;
  state.order.state = 'carrying';
  return true;
}

/**
 * 玩家送達訂單：嘴裡必須真的叼著訂單的東西（把罐頭先送別人
 * 再來領工錢的雙吃失效；沒叼著回 0 且訂單保留，可買罐頭補交）。
 * 回傳報酬，並排下一單間隔。
 */
export function completeOrder(
  state: ShopState,
  now: number,
  rng: () => number,
  carrying: string | null,
): number {
  if (state.order?.state !== 'carrying' || now >= state.order.expiresAt) return 0;
  if (carrying !== orderCarryKind(state.order)) return 0;
  const reward = state.order.reward;
  state.order = null;
  state.memory.ordersDone++;
  state.stats.ordersDone++;
  state.orderT = SHOP.orderIntervalMin + rng() * (SHOP.orderIntervalMax - SHOP.orderIntervalMin);
  return reward;
}

/**
 * 訂單目前要玩家去的局部座標（接單前=櫃台，送達=客人本人/門口）。
 * customerPos 是 live 傳入的客人身體局部座標——交單目標指客人本人，
 * 不是佇列站位點（客人還在走時站位點是假目標）。
 */
export function orderTarget(
  state: ShopState,
  customerPos?: { x: number; z: number },
): ShopPoint | null {
  const o = state.order;
  if (!o) return null;
  if (o.state === 'offered') return pt(SHOP_LAYOUT.counter);
  if (o.kind === 'door') return pt(SHOP_LAYOUT.doorDrop);
  if (customerPos) return pt(customerPos);
  const c = o.customerId !== null ? customerById(state, o.customerId) : undefined;
  if (!c) return null;
  return queueSlotPoint(state, c.id);
}

/**
 * 櫃台互動優先序：訂單與買罐頭同在櫃台，誰近誰贏（貼著買罐頭點
 * 不被訂單搶按鈕；走到訂單目標更近才接/交單）。已叼著訂單東西
 * 交單優先。距離傳 null=無此目標。
 */
export function pickCounterInteract(
  orderDist: number | null,
  spotDist: number | null,
  spotRadius: number,
  delivering: boolean,
): 'order' | 'spot' | null {
  if (orderDist !== null && orderDist <= SHOP.orderInteractRadius) {
    if (delivering) return 'order';
    if (spotDist === null || spotDist > spotRadius || orderDist <= spotDist) return 'order';
    return 'spot';
  }
  if (spotDist !== null && spotDist <= spotRadius) return 'spot';
  return null;
}

/**
 * 真實最短送達秒數：櫃台到各交單點距離扣兩端互動半徑後除以貓跑速，
 * 取最小（排隊首位客人貼櫃台≈0，門口包裹 12.2/11≈1.1）。再加
 * 按鈕反應 0.5 秒。經濟上限用這個數字，不用想像的 6-9 秒。
 */
export function minOrderDeliverySec(): number {
  const counter = SHOP_LAYOUT.counter;
  const targets = [...SHOP_LAYOUT.queueSlots, SHOP_LAYOUT.doorDrop];
  const travel = Math.min(
    ...targets.map((t) =>
      Math.max(0, Math.hypot(t.x - counter.x, t.z - counter.z) - 2 * SHOP.orderInteractRadius),
    ),
  );
  return travel / SHOP.catRunSpeed + 0.5;
}

/** 打工理論上限罐蓋/時（最快間隔+最短送達），校準證明用。 */
export function orderRateCapPerHour(minDeliverySec: number): number {
  return (SHOP.orderReward / (SHOP.orderIntervalMin + minDeliverySec)) * 3600;
}
