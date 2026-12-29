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
  patienceMin: 17,
  patienceMax: 30,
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
  /** 庫存（till 接物價）：結帳/玩家買罐頭扣庫存，沒貨客人空手走；
   *  阿珠慢慢補貨（5 秒/件，約 720 件/時高於需求約 620（2026-12-29 需求模擬實測，留玩家買罐/訂單裕度，7 秒會常態見底），玩家掃貨才見底），門口包裹訂單送達一次補 6 件——
   *  打工同時是幫店補貨，不是印鈔。 */
  stockStart: 24,
  stockCap: 36,
  stockLow: 6,
  restockSecPerItem: 5,
  parcelRestock: 6,
  /** 常客顧客門檻（顧客帳本 visits）：阿珠叫得出名字、耐心與消費上升。 */
  regularCustomerVisits: 3,
  /** 顧客互動半徑（給罐頭/幫結帳/蹭）：貼身距離。 */
  customerInteractRadius: 3.4,
  /** 衝撞記仇冷卻：連續撞同一個人不會每幀疊記仇，但冷卻後再撞會。 */
  bumpCooldownSec: 6,
  /** 需求與迴避（2026-12-29）：記仇到門檻的人不進這間店；
   *  怒離/嚇跑/空手走後一段時間不回來（帳本冷卻，跨場次存剩餘秒）。 */
  avoidGrudge: 4,
  angryCooldownSec: 120,
  scaredCooldownSec: 90,
  stockOutCooldownSec: 60,
  /** 顧客彼此聊天給的耐心（社交不是貨幣：不給感恩/罐蓋）。 */
  chatPatienceBonus: 3,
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

/** 顧客身份：live 徵用具名市民本人時帶入（名字/人格/既有恩怨）；
 *  路人顧客 identity=null，仍有心情與互動，但不寫帳本。 */
export type CustomerPersona = 'foodie' | 'grumpy' | 'dancer' | 'timid' | 'showoff' | 'sleepy';
/** 這趟來店的需求：live 依市民飢餓/作息判定，規則層據此改
 *  逛店時間、耐心、買幾件與台詞——不是隨機路人路過。 */
export type CustomerNeed = 'hungry' | 'after-work' | 'stock-up' | 'treat';
export interface CustomerIdentity {
  key: string;
  name: string;
  persona: CustomerPersona;
  grudge: number;
  grateful: number;
  need?: CustomerNeed;
  /** 飢餓 0..1（live 市民狀態）：越餓逛越快、耐心越低。 */
  hunger?: number;
}

/** 上次來店結局：下次進門顧客自己講出來（帳本要被讀，不是只寫）。 */
export type CustomerOutcome =
  'none' | 'served' | 'gifted' | 'helped' | 'bumped' | 'angry' | 'scared' | 'stock-out';

/** 顧客帳本：阿珠記得誰常來、誰被嚇跑過、誰欠誰——跨場次存檔。 */
export interface CustomerBookEntry {
  visits: number;
  totalSpend: number;
  grudge: number;
  grateful: number;
  angryLeaves: number;
  scaredLeaves: number;
  lastOutcome: CustomerOutcome;
  /** 迴避冷卻剩餘秒：>0 不進店（tick 遞減，存檔存剩餘秒）。 */
  cooldownRemainSec: number;
  /** 需求被滿足次數（結帳真的買到東西）。 */
  needsMet: number;
  /** 跟其他顧客聊過天次數。 */
  chats: number;
}

export interface ShopCustomer {
  id: number;
  identity: CustomerIdentity | null;
  /** 心情 -2..2：互動/衝撞改變，-2 直接怒離。 */
  mood: number;
  /** 本次來店要買的件數（結帳扣庫存）。 */
  items: number;
  gifted: boolean;
  helped: boolean;
  bumpCdT: number;
  rubCdT: number;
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
  need: CustomerNeed;
  hunger: number;
  /** 結帳買到的件數：離店時帶著走（live 畫購物袋、回家才放下）。 */
  carryingItems: number;
  chatCdT: number;
  chattedWith: number[];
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
  /** 貨架庫存件數與阿珠補貨計時。 */
  stock: number;
  restockT: number;
  /** 缺貨喊話節流：見底喊一次，補回低水位以上才重置。 */
  stockLowNotified: boolean;
  /** 顧客帳本（key=具名市民名字）。 */
  book: Record<string, CustomerBookEntry>;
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
    | 'order-target-gone'
    | 'clerk-greet-customer'
    | 'customer-memory-line'
    | 'customer-chat'
    | 'stock-low'
    | 'stock-out';
  customerId?: number | undefined;
  line?: string | undefined;
  spend?: number | undefined;
  /** 身份與恩怨增量：live 把 grudge/grateful 寫回具名市民記憶存檔。 */
  citizenKey?: string | undefined;
  name?: string | undefined;
  grudgeDelta?: number | undefined;
  gratefulDelta?: number | undefined;
  /** 結帳買到/帶走的件數與這趟需求（live 畫購物袋、清飢餓）。 */
  items?: number | undefined;
  need?: CustomerNeed | undefined;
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
    stock: SHOP.stockStart,
    restockT: 0,
    stockLowNotified: false,
    book: {},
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
const PERSONA_MOD: Record<CustomerPersona, { patience: number; browse: number; spend: number }> = {
  foodie: { patience: 1.1, browse: 1.3, spend: 3 },
  grumpy: { patience: 0.6, browse: 0.8, spend: 0 },
  dancer: { patience: 0.9, browse: 0.7, spend: 1 },
  timid: { patience: 0.8, browse: 0.9, spend: 0 },
  showoff: { patience: 1.0, browse: 1.1, spend: 2 },
  sleepy: { patience: 1.3, browse: 1.4, spend: 0 },
};

/** 需求參數：餓了逛快耐心低但必買；下班順路買晚餐；囤貨逛久買多；
 *  犒賞自己逛久耐心高。itemsAt=消費達此值買 2 件（供需校準見 sim）。 */
const NEED_MOD: Record<
  CustomerNeed,
  { browse: number; patience: number; spend: number; itemsAt: number }
> = {
  hungry: { browse: 0.55, patience: 0.8, spend: 1, itemsAt: 8 },
  'after-work': { browse: 0.75, patience: 0.9, spend: 2, itemsAt: 8 },
  'stock-up': { browse: 1.25, patience: 1.15, spend: 3, itemsAt: 7 },
  treat: { browse: 1.2, patience: 1.1, spend: 1, itemsAt: 10 },
};
const NEED_LINES: Record<CustomerNeed, readonly string[]> = {
  hungry: ['肚子好餓，先買晚餐再說', '餓到不行，罐頭在哪一排'],
  'after-work': ['下班順路買晚餐回家', '今天上班累死了，買點好吃的'],
  'stock-up': ['家裡快沒存糧了，多買一點', '趁今天把冰箱補滿'],
  treat: ['犒賞自己一下，逛逛有什麼新貨', '今天心情好，買點零食'],
};
const NEED_CHECKOUT_LINES: Record<CustomerNeed, readonly string[]> = {
  hungry: ['買到晚餐了，回家馬上煮', '終於買到了，餓扁了', '這一袋救命啊，回家開吃'],
  'after-work': ['買好了，帶回家配電視吃', '下班的晚餐到手，回家囉', '今天辛苦了，帶好吃的回家'],
  'stock-up': ['這一袋夠吃好幾天了', '冰箱補滿了，安心', '囤好了，帶回家慢慢吃'],
  treat: ['犒賞到手，開心回家', '小確幸到手，回家慢慢享用', '買到想要的了，開心'],
};

/** 這位市民現在會不會迴避這間店（記仇門檻或怒離/嚇跑冷卻中）。 */
export function customerAvoidsShop(state: ShopState, identity: CustomerIdentity): boolean {
  // 淨恩怨：感恩能贖回記仇，不是不可逆放逐（店外餵食/平安結帳都降）
  if (identity.grudge - identity.grateful >= SHOP.avoidGrudge) return true;
  return (state.book[identity.key]?.cooldownRemainSec ?? 0) > 0;
}

const OUTCOME_PRIORITY: Record<CustomerOutcome, number> = {
  none: 0,
  served: 1,
  gifted: 2,
  helped: 2,
  bumped: 2,
  angry: 3,
  scared: 3,
  'stock-out': 3,
};
function noteOutcome(
  state: ShopState,
  c: ShopCustomer,
  outcome: CustomerOutcome,
  cooldownSec = 0,
): void {
  if (!c.identity) return;
  const entry = bookEntry(state, c.identity.key);
  // 記最值得記的一件：正常結帳不准蓋掉被送罐頭/被撞（台詞才講得出來）
  if (OUTCOME_PRIORITY[outcome] >= OUTCOME_PRIORITY[entry.lastOutcome]) entry.lastOutcome = outcome;
  if (cooldownSec > 0) entry.cooldownRemainSec = Math.max(entry.cooldownRemainSec, cooldownSec);
}

/** 進門時把上次結局講出來：帳本台詞被讀，不是只寫不讀。 */
function memoryLine(state: ShopState, c: ShopCustomer): string | null {
  if (!c.identity) return null;
  const entry = state.book[c.identity.key];
  if (!entry || entry.visits === 0) return null;
  const name = c.identity.name;
  switch (entry.lastOutcome) {
    case 'bumped':
      return `${name}：上次市長撞我，我還記得喔……這次小心一點`;
    case 'angry':
      return `${name}：上次排隊排到放棄，阿珠今天動作快一點喔`;
    case 'scared':
      return `${name}：上次市長被通緝嚇到我，今天應該沒事吧`;
    case 'stock-out':
      return `${name}：上次貨架是空的，阿珠今天有補貨吧`;
    case 'gifted':
      return `${name}：上次市長送我的罐頭很好吃，謝謝啦`;
    case 'helped':
      return `${name}：上次市長幫我結帳，今天換我慢慢逛`;
    case 'served':
      return entry.needsMet >= 3 && entry.visits % 4 === 0 ? `${name}：我家晚餐都靠這間店啦` : null;
    default:
      return null;
  }
}

export function bookEntry(state: ShopState, key: string): CustomerBookEntry {
  let e = state.book[key];
  if (!e) {
    e = {
      visits: 0,
      totalSpend: 0,
      grudge: 0,
      grateful: 0,
      angryLeaves: 0,
      scaredLeaves: 0,
      lastOutcome: 'none',
      cooldownRemainSec: 0,
      needsMet: 0,
      chats: 0,
    };
    state.book[key] = e;
  }
  return e;
}

/** 這位顧客是不是阿珠叫得出名字的常客。 */
export function isRegularCustomer(state: ShopState, c: ShopCustomer): boolean {
  return (
    c.identity !== null && (state.book[c.identity.key]?.visits ?? 0) >= SHOP.regularCustomerVisits
  );
}

export function spawnCustomer(
  state: ShopState,
  _startLocal: { x: number; z: number },
  rng: () => number,
  identity: CustomerIdentity | null = null,
): ShopCustomer | null {
  if (state.customers.length >= SHOP.maxCustomers) return null;
  // 同一位具名市民不能同時是兩個顧客（身體只有一個）
  if (identity && state.customers.some((o) => o.identity?.key === identity.key)) return null;
  // 迴避：記仇到門檻或剛怒離/嚇跑的人不進這間店（live 改徵別人）
  if (identity && customerAvoidsShop(state, identity)) return null;
  const browseSpot = Math.floor(rng() * SHOP_LAYOUT.browseSpots.length);
  const spot = SHOP_LAYOUT.browseSpots[browseSpot] ?? SHOP_LAYOUT.browseSpots[0];
  const mod = identity ? PERSONA_MOD[identity.persona] : { patience: 1, browse: 1, spend: 0 };
  const book = identity ? state.book[identity.key] : undefined;
  const regular = (book?.visits ?? 0) >= SHOP.regularCustomerVisits;
  const hostile = identity !== null && identity.grudge >= 3 && identity.grudge > identity.grateful;
  const hunger = Math.max(0, Math.min(1, identity?.hunger ?? rng() * 0.8));
  const need: CustomerNeed =
    identity?.need ??
    (hunger >= 0.7
      ? 'hungry'
      : ((['after-work', 'stock-up', 'treat'] as const)[Math.floor(rng() * 3)] ?? 'treat'));
  const needMod = NEED_MOD[need];
  const spend = 3 + Math.floor(rng() * 7) + mod.spend + needMod.spend + (regular ? 2 : 0);
  const c: ShopCustomer = {
    id: state.nextId++,
    identity,
    mood: hostile ? -1 : regular ? 1 : 0,
    items: spend >= needMod.itemsAt ? 2 : 1, // 一籃一兩件：供需校準見 sim-shop-demand
    gifted: false,
    helped: false,
    bumpCdT: 0,
    rubCdT: 0,
    phase: 'approach',
    path: [
      pt(SHOP_LAYOUT.stagingOut, 'staging'),
      pt(SHOP_LAYOUT.doorInside, 'door'),
      pt({ x: spot.x, z: SHOP_LAYOUT.corridorZ }, 'corridor'),
      pt(spot, 'browse'),
    ],
    browseSpot,
    phaseT: 0,
    timerT:
      (SHOP.browseMin + rng() * (SHOP.browseMax - SHOP.browseMin)) * mod.browse * needMod.browse,
    arrived: false,
    patienceT:
      (SHOP.patienceMin + rng() * (SHOP.patienceMax - SHOP.patienceMin)) *
        mod.patience *
        needMod.patience *
        (hostile ? 0.7 : 1) *
        (1 - hunger * 0.15) +
      (regular ? 10 : 0),
    spend,
    entered: false,
    need,
    hunger,
    carryingItems: 0,
    chatCdT: 4 + rng() * 8,
    chattedWith: [],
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
    events.push({
      type: 'entered',
      customerId: id,
      citizenKey: c.identity?.key,
      name: c.identity?.name,
    });
    if (c.identity) {
      const memLine = memoryLine(state, c);
      if (memLine !== null) {
        // 講過就翻篇：同一句不每趟重播
        bookEntry(state, c.identity.key).lastOutcome = 'none';
        events.push({
          type: 'customer-memory-line',
          customerId: id,
          citizenKey: c.identity.key,
          name: c.identity.name,
          line: memLine,
        });
      }
      const entry = bookEntry(state, c.identity.key);
      entry.visits++;
      if (c.mood < 0) {
        events.push({
          type: 'clerk-greet-customer',
          customerId: id,
          citizenKey: c.identity.key,
          name: c.identity.name,
          line: `${c.identity.name}……你們上次吵架，阿珠還記得喔`,
        });
      } else if (entry.visits >= SHOP.regularCustomerVisits) {
        events.push({
          type: 'clerk-greet-customer',
          customerId: id,
          citizenKey: c.identity.key,
          name: c.identity.name,
          line: `${c.identity.name}來啦！老位子幫你留著，今天一樣嗎？`,
        });
      }
    }
    // 通緝玩家在店內：新進門客人即目擊（不因已目擊過就放行 calm 逛貨架）
    if (state.wantedInsideStars >= 1) {
      events.push({ type: 'witnessed', customerId: id });
      if (state.wantedInsideStars >= 2) {
        startLeave(state, c, true);
        state.stats.scared++;
        if (c.identity) {
          const entry = bookEntry(state, c.identity.key);
          entry.scaredLeaves++;
          entry.grudge++;
        }
        noteOutcome(state, c, 'scared', SHOP.scaredCooldownSec);
        events.push({
          type: 'scared',
          customerId: id,
          line: c.identity
            ? `${c.identity.name}：${pick(SCARED_LINES, rng())}`
            : pick(SCARED_LINES, rng()),
          citizenKey: c.identity?.key,
          name: c.identity?.name,
          grudgeDelta: c.identity ? 1 : undefined,
        });
        return events;
      }
    }
  }
  if (c.path.length > 0) return events;
  c.arrived = true;
  c.phaseT = 0;
  if (c.phase === 'approach') {
    c.phase = 'browse';
    if (rng() < 0.7)
      events.push({
        type: 'browse-line',
        customerId: id,
        line:
          rng() < 0.75
            ? `${c.identity ? `${c.identity.name}：` : ''}${pick(NEED_LINES[c.need], rng())}`
            : pick(BROWSE_LINES, rng()),
        citizenKey: c.identity?.key,
        name: c.identity?.name,
        need: c.need,
      });
  } else if (c.phase === 'toQueue') {
    c.phase = 'queue';
  } else if (c.phase === 'leave') {
    c.phase = 'done';
    events.push({ type: 'done', customerId: id, items: c.carryingItems, need: c.need });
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
      // 還沒進門（可能還在幾百單位外）：沒看見玩家，不記仇、
      // 不朝店門走來「離開」——就地取消這趟，身體回作息
      removeFromQueue(state, c.id);
      c.phase = 'done';
      c.path = [];
      state.stats.scared++;
      events.push({ type: 'done', customerId: c.id });
      continue;
    } else {
      startLeave(state, c, false);
    }
    state.stats.scared++;
    // 被通緝市長嚇跑是恩怨：寫帳本，也回報 live 寫回市民記憶
    if (c.identity) {
      const entry = bookEntry(state, c.identity.key);
      entry.scaredLeaves++;
      entry.grudge++;
    }
    noteOutcome(state, c, 'scared', SHOP.scaredCooldownSec);
    events.push({
      type: 'scared',
      customerId: c.id,
      line: c.identity
        ? `${c.identity.name}：${pick(SCARED_LINES, rng())}`
        : pick(SCARED_LINES, rng()),
      citizenKey: c.identity?.key,
      name: c.identity?.name,
      grudgeDelta: c.identity ? 1 : undefined,
    });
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
  approach: 75, // 具名市民從 240 外趕來：7 速約 35 秒+繞障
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

  // 阿珠補貨：慢慢補，補不滿被掃空的貨架——庫存是真約束不是裝飾
  if (state.stock < SHOP.stockCap) {
    state.restockT += dt;
    while (state.restockT >= SHOP.restockSecPerItem && state.stock < SHOP.stockCap) {
      state.restockT -= SHOP.restockSecPerItem;
      state.stock++;
      if (state.stock > SHOP.stockLow) state.stockLowNotified = false;
    }
  } else state.restockT = 0;
  for (const c of state.customers) {
    if (c.bumpCdT > 0) c.bumpCdT -= dt;
    if (c.rubCdT > 0) c.rubCdT -= dt;
    if (c.chatCdT > 0) c.chatCdT -= dt;
  }
  for (const entry of Object.values(state.book))
    if (entry.cooldownRemainSec > 0)
      entry.cooldownRemainSec = Math.max(0, entry.cooldownRemainSec - dt);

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
        if (state.stock <= 0) {
          // 貨架空了：逛完發現沒貨，空手走（庫存接 till 的後果）
          state.stats.leftAngry++;
          if (c.identity) bookEntry(state, c.identity.key).angryLeaves++;
          noteOutcome(state, c, 'stock-out', SHOP.stockOutCooldownSec);
          events.push({
            type: 'stock-out',
            customerId: c.id,
            line: c.identity
              ? `${c.identity.name}：貨架都空了？阿珠我改天再來啦`
              : '貨架都空了？改天再來啦',
            citizenKey: c.identity?.key,
            name: c.identity?.name,
          });
          startLeave(state, c, true);
        } else if (state.queue.length < SHOP.queueCapacity) {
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
          if (c.identity) bookEntry(state, c.identity.key).angryLeaves++;
          noteOutcome(state, c, 'angry', SHOP.angryCooldownSec);
          events.push({
            type: 'left-angry',
            customerId: c.id,
            line: c.identity
              ? `${c.identity.name}：${pick(ANGRY_LINES, rng())}`
              : pick(ANGRY_LINES, rng()),
            citizenKey: c.identity?.key,
            name: c.identity?.name,
          });
          startLeave(state, c, true);
        }
      }
    } else if (c.phase === 'toQueue' || c.phase === 'queue') {
      c.patienceT -= dt;
      if (c.patienceT <= 0) {
        state.stats.leftAngry++;
        if (c.identity) bookEntry(state, c.identity.key).angryLeaves++;
        noteOutcome(state, c, 'angry', SHOP.angryCooldownSec);
        events.push({
          type: 'left-angry',
          customerId: c.id,
          line: c.identity
            ? `${c.identity.name}：${pick(ANGRY_LINES, rng())}`
            : pick(ANGRY_LINES, rng()),
          citizenKey: c.identity?.key,
          name: c.identity?.name,
        });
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
        // 結帳扣庫存；貨不夠就少買（till 是真錢，庫存是真貨）
        const got = Math.min(c.items, state.stock);
        const actualSpend =
          got >= c.items ? c.spend : Math.max(0, Math.ceil((c.spend * got) / c.items));
        state.stock -= got;
        state.stats.till += actualSpend;
        c.carryingItems = got; // 買到的東西帶著走回家，不是結帳就消失
        if (got > 0) noteOutcome(state, c, 'served');
        else noteOutcome(state, c, 'stock-out', SHOP.stockOutCooldownSec);
        if (c.identity) {
          const entry = bookEntry(state, c.identity.key);
          entry.totalSpend += actualSpend;
          if (got > 0) entry.needsMet++;
          if (c.mood >= 0 && entry.grudge > 0) entry.grudge--; // 平安買完，恩怨淡一點
        }
        events.push({
          type: 'checkout',
          customerId: c.id,
          line:
            got > 0
              ? `${c.identity ? `${c.identity.name}：` : ''}${pick(NEED_CHECKOUT_LINES[c.need], rng())}`
              : c.identity
                ? `${c.identity.name}：${pick(CHECKOUT_LINES, rng())}`
                : pick(CHECKOUT_LINES, rng()),
          spend: actualSpend,
          items: got,
          need: c.need,
          citizenKey: c.identity?.key,
          name: c.identity?.name,
          // 平安買完恩怨淡一點，同步回市民本體（雙帳不分家）
          grudgeDelta:
            c.identity && got > 0 && c.mood >= 0 && c.identity.grudge > 0 ? -1 : undefined,
        });
        if (!state.stockLowNotified && state.stock <= SHOP.stockLow) {
          state.stockLowNotified = true;
          events.push({
            type: 'stock-low',
            line:
              state.stock <= 0
                ? '阿珠：貨架空啦！市長幫忙叼包裹補貨好不好'
                : '阿珠：罐頭快沒了，貨架剩一點點啦',
          });
        }
        startLeave(state, c, false);
      }
    }
  }
  state.customers = state.customers.filter((c) => c.phase !== 'done');

  /* 顧客彼此互動：排隊/逛貨架的鄰居聊天，耐心互補（社交不是貨幣）。
   * 每對每趟最多聊一次、各自冷卻——店是生活圈不是排隊機器。 */
  const social = state.customers.filter(
    (c) => c.entered && c.arrived && (c.phase === 'queue' || c.phase === 'browse'),
  );
  for (const a of social) {
    if (a.chatCdT > 0) continue;
    const posOf = (c: ShopCustomer): { x: number; z: number } =>
      c.path[0] ??
      (c.phase === 'browse'
        ? (SHOP_LAYOUT.browseSpots[c.browseSpot] ?? SHOP_LAYOUT.browseSpots[0])
        : queueSlotPoint(state, c.id));
    const pa = posOf(a);
    const b = social.find((o) => {
      if (o.id === a.id || o.chatCdT > 0 || a.chattedWith.includes(o.id)) return false;
      const pb = posOf(o); // 鄰居才聊天，不隔整間店心靈感應
      return Math.hypot(pb.x - pa.x, pb.z - pa.z) < 7;
    });
    if (!b || rng() >= dt * 0.035) continue;
    a.chattedWith.push(b.id);
    b.chattedWith.push(a.id);
    a.chatCdT = 25;
    b.chatCdT = 25;
    a.patienceT = Math.min(45, a.patienceT + SHOP.chatPatienceBonus);
    b.patienceT = Math.min(45, b.patienceT + SHOP.chatPatienceBonus);
    if (a.identity) bookEntry(state, a.identity.key).chats++;
    if (b.identity) bookEntry(state, b.identity.key).chats++;
    const aName = a.identity?.name ?? '客人';
    const bName = b.identity?.name ?? '客人';
    events.push({
      type: 'customer-chat',
      customerId: a.id,
      citizenKey: a.identity?.key,
      name: a.identity?.name,
      line: `${aName}：${bName}你也來買東西喔？${pick(NEED_LINES[a.need], rng())}`,
    });
  }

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
          ? `市長！幫阿珠叼個罐頭給排隊的${target.identity ? target.identity.name : '客人'}，工錢 7 罐蓋！`
          : '市長！這包幫阿珠叼到門口（順便補貨），工錢 7 罐蓋！',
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
  // 門口包裹是補貨：送達同時把貨架補起來（打工=幫店活下去）
  if (state.order.kind === 'door')
    state.stock = Math.min(SHOP.stockCap, state.stock + SHOP.parcelRestock);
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

/* ---------------- 顧客是人：互動與後果（2026-12-28） ----------------
 * 紅隊判昨日顧客是路徑點：對玩家零反應、身份後果丟棄。本段讓
 * 顧客可被給罐頭/幫結帳/蹭/衝撞，心情與恩怨寫帳本並回報 live
 * 寫回具名市民記憶（grudge/grateful 跨場次）。防刷：給罐頭與
 * 幫結帳每位顧客每次來店各一次；蹭不給感恩只給耐心；衝撞有
 * 冷卻但重複撞會怒離+記仇——刷好感與霸凌都有真成本/後果。 */

export type CustomerAction = 'give-can' | 'help-checkout' | 'rub' | 'bump';

export interface CustomerInteractResult {
  ok: boolean;
  line: string;
  grudgeDelta: number;
  gratefulDelta: number;
  /** 這次互動後顧客是否怒離。 */
  left: boolean;
}

const GIVE_LINES: Record<CustomerPersona, string> = {
  foodie: '哇罐頭！市長你怎麼知道我餓了',
  grumpy: '哼……算你有良心啦',
  dancer: '謝謝市長～我跳一圈給你看',
  timid: '給、給我的嗎？謝謝市長……',
  showoff: '大家看！市長親自送我罐頭！',
  sleepy: '唔……罐頭……謝謝……（打哈欠）',
};
const HELP_LINES: Record<CustomerPersona, string> = {
  foodie: '市長幫我結帳？那我再多買一罐',
  grumpy: '動作快一點啦……謝了',
  dancer: '市長的手速跟節奏一樣快！',
  timid: '謝謝市長，我剛才排隊好緊張',
  showoff: '市長幫我結帳，這面子夠大了',
  sleepy: '結好了？那我可以回家睡了……謝謝',
};
const BUMP_LINES: Record<CustomerPersona, string> = {
  foodie: '欸！我的罐頭差點掉啦！',
  grumpy: '走路不看路喔市長！',
  dancer: '哎呀，節奏都被你撞亂了',
  timid: '嗚……不要撞我啦……',
  showoff: '市長！大家都在看欸！',
  sleepy: '……被撞醒了啦',
};
const RUB_LINES: Record<CustomerPersona, string> = {
  foodie: '市長的毛好軟……有罐頭味',
  grumpy: '蹭什麼蹭……好啦好啦',
  dancer: '市長也想跳舞嗎？',
  timid: '市長好乖……我不怕了',
  showoff: '市長最喜歡我了，大家看',
  sleepy: '暖暖的……想睡……',
};

const personaOf = (c: ShopCustomer): CustomerPersona => c.identity?.persona ?? 'foodie';
const displayName = (c: ShopCustomer): string => c.identity?.name ?? '客人';

export function interactCustomer(
  state: ShopState,
  id: number,
  action: CustomerAction,
): CustomerInteractResult {
  const fail: CustomerInteractResult = {
    ok: false,
    line: '',
    grudgeDelta: 0,
    gratefulDelta: 0,
    left: false,
  };
  const c = customerById(state, id);
  if (!c || c.phase === 'leave' || c.phase === 'done') return fail;
  if (c.phase === 'approach' && !c.entered) return fail; // 還沒進門不互動
  const entry = c.identity ? bookEntry(state, c.identity.key) : null;
  if (action === 'give-can') {
    if (c.gifted) return fail;
    c.gifted = true;
    c.mood = Math.min(2, c.mood + 1);
    c.patienceT += 12;
    c.hunger = Math.max(0, c.hunger - 0.5);
    if (entry) entry.grateful++;
    noteOutcome(state, c, 'gifted');
    return {
      ok: true,
      line: `${displayName(c)}：${GIVE_LINES[personaOf(c)]}`,
      grudgeDelta: 0,
      gratefulDelta: c.identity ? 1 : 0,
      left: false,
    };
  }
  if (action === 'help-checkout') {
    if (c.helped || (c.phase !== 'queue' && c.phase !== 'checkout' && c.phase !== 'toQueue'))
      return fail;
    c.helped = true;
    noteOutcome(state, c, 'helped');
    c.mood = Math.min(2, c.mood + 1);
    c.patienceT += 15;
    if (c.phase === 'checkout') c.timerT *= 0.4;
    // 幫結帳零成本：只給耐心與心情，不給感恩（防免費感恩農場）
    return {
      ok: true,
      line: `${displayName(c)}：${HELP_LINES[personaOf(c)]}`,
      grudgeDelta: 0,
      gratefulDelta: 0,
      left: false,
    };
  }
  if (action === 'rub') {
    if (c.rubCdT > 0) return fail;
    c.rubCdT = 10;
    c.patienceT += 4;
    if (c.mood < 0) c.mood++;
    return {
      ok: true,
      line: `${displayName(c)}：${RUB_LINES[personaOf(c)]}`,
      grudgeDelta: 0,
      gratefulDelta: 0,
      left: false,
    };
  }
  // bump：衝撞/插隊被瞪——耐心大扣、記仇，心情到底或耐心歸零怒離
  if (c.bumpCdT > 0) return fail;
  c.bumpCdT = SHOP.bumpCooldownSec;
  c.mood = Math.max(-2, c.mood - 1);
  const hit = personaOf(c) === 'timid' ? 14 : personaOf(c) === 'grumpy' ? 10 : 8;
  c.patienceT -= hit;
  if (entry) entry.grudge++;
  const left = c.mood <= -2 || (c.patienceT <= 0 && c.phase !== 'checkout');
  noteOutcome(state, c, left ? 'angry' : 'bumped', left ? SHOP.angryCooldownSec : 0);
  if (left) {
    state.stats.leftAngry++;
    if (entry) entry.angryLeaves++;
    startLeave(state, c, c.phase === 'browse');
  }
  return {
    ok: true,
    line: left
      ? `${displayName(c)}：不買了啦！市長你給我記住！`
      : `${displayName(c)}：${BUMP_LINES[personaOf(c)]}`,
    grudgeDelta: c.identity ? 1 : 0,
    gratefulDelta: 0,
    left,
  };
}

/** 玩家在店裡買東西扣庫存（買罐頭叼走就是貨架少一罐）。 */
export function consumeStock(state: ShopState, n: number): number {
  const got = Math.min(Math.max(0, n), state.stock);
  state.stock -= got;
  return got;
}

/* 顧客帳本+庫存存檔（live store JSON；壞存檔不炸、欄位夾值）。 */
export interface ShopBookSave {
  stock: number;
  book: Record<string, CustomerBookEntry>;
}

export function serializeShopBook(state: ShopState): ShopBookSave {
  return { stock: state.stock, book: JSON.parse(JSON.stringify(state.book)) as typeof state.book };
}

export function restoreShopBook(state: ShopState, saved: unknown): boolean {
  if (typeof saved !== 'object' || saved === null) return false;
  const s = saved as { stock?: unknown; book?: unknown };
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  if (typeof s.stock === 'number' && Number.isFinite(s.stock))
    state.stock = Math.max(0, Math.min(SHOP.stockCap, Math.floor(s.stock)));
  if (typeof s.book === 'object' && s.book !== null) {
    state.book = {};
    for (const [key, raw] of Object.entries(s.book as Record<string, unknown>)) {
      if (typeof raw !== 'object' || raw === null) continue;
      const e = raw as Partial<Record<keyof CustomerBookEntry, unknown>>;
      const outcomes: CustomerOutcome[] = [
        'none',
        'served',
        'gifted',
        'helped',
        'bumped',
        'angry',
        'scared',
        'stock-out',
      ];
      state.book[key] = {
        visits: num(e.visits),
        totalSpend: num(e.totalSpend),
        grudge: num(e.grudge),
        grateful: num(e.grateful),
        angryLeaves: num(e.angryLeaves),
        scaredLeaves: num(e.scaredLeaves),
        lastOutcome: outcomes.includes(e.lastOutcome as CustomerOutcome)
          ? (e.lastOutcome as CustomerOutcome)
          : 'none',
        cooldownRemainSec: Math.min(300, num(e.cooldownRemainSec)),
        needsMet: num(e.needsMet),
        chats: num(e.chats),
      };
    }
  }
  return true;
}
