/**
 * 土地公廟活人循環（2026-01-01，里程碑佇列「推廣小吃店/廟」第二片）。
 *
 * 超商的社會規則是排隊結帳，小吃店是併桌記口味；廟的規則是
 * 許願與還願：香客跪蒲團（只有兩張，客滿在後面排隊）、抽籤、
 * 等人解籤——籤不是台詞，抽到什麼籤，離廟就真的往哪裡去
 * （宜請客去小吃店、宜囤貨去超商、宜蹭人找市長、忌衝撞回家），
 * live 膠水把 nextIntent 接到既有徵用循環。玩家能貼身幫香客
 * 解籤二選一：順籤而行他真的去做、勸他放下他留下來聊（膽小
 * 感激、愛現不爽）；玩家自己也能在香爐許願添香油錢，願望有
 * 可驗證條件與期限，達成要回廟還願、沒達成廟公伯講出來。
 * 香油錢是 sink 不是印鈔：還願退回的罐蓋永遠少於添的。
 *
 * 純規則層（零 import，可單檔編譯給 live）：蒲團/排隊/籤/解籤/
 * 許願還願/廟公伯帳本在這裡；市民身體移動與渲染由 live 膠水
 * 負責，身體走到路徑點時呼叫 arriveWorshipper。座標為廟殿局部
 * 座標（原點=建築中心，門在 +z 牆），佈局數字與 interiors.ts
 * 的 temple def 對齊（測試交叉驗證，改佈局要兩邊一起改）。
 */

export const TEMPLE = {
  /** 同時香客上限（兩張蒲團+兩位排隊+一位抽籤解籤，廟要安靜）。 */
  maxWorshippers: 5,
  spawnIntervalMin: 13,
  spawnIntervalMax: 20,
  /** 跪拜時間：跪滿才起身抽籤，蒲團是瓶頸不是門。 */
  kneelMin: 14,
  kneelMax: 22,
  /** 排隊耐心：等不到蒲團就走，改天再來。 */
  queuePatienceMin: 42,
  queuePatienceMax: 62,
  /** 搖籤筒時間。 */
  drawSec: 3,
  /** 抽完籤等解籤的窗口：玩家不解，他自己照籤走。 */
  interpretWindowSec: 18,
  /** 勸放下後留下來聊天的時間。 */
  chatSec: 12,
  /** 解籤全域冷卻：感恩不能靠站在籤筒旁連環解籤刷。 */
  interpretCooldownSec: 30,
  /** 記仇到門檻的人不進這間廟（淨恩怨，餵食可贖回）。 */
  avoidGrudge: 4,
  /** 淨記仇到這個門檻就不給玩家解籤（標籤先講清）。 */
  interpretRefuseGrudge: 3,
  scaredCooldownSec: 90,
  queueLeftCooldownSec: 60,
  /** 拜完暫時不回來（同一位市民不該每幾分鐘拜一次）。 */
  devotionCooldownSec: 240,
  worshipperInteractRadius: 3.4,
  bumpCooldownSec: 6,
  /** 還願/過期後下一次許願的冷卻：幸福不能靠許願連環刷。 */
  wishCooldownSec: 180,
  /** 每人解籤感恩冷卻：同一市民這段時間內再解籤不給感恩（防農場）。 */
  interpretPersonCooldownSec: 600,
  /** 解籤 modal 凍結窗口上限：超過香客窗口照走、自己決定。 */
  interpretHoldMaxSec: 30,
  /** 還願目擊距離：目擊者須在廟內且距香爐這麼近才算看見。 */
  repayWitnessRadius: 12,
} as const;

/** 廟殿局部佈局（對齊 interiors.ts temple：門 x=0、香爐 (0,-1.8)、
 *  蒲團 (±2.2,0.8)、廟公伯桌 (4.8,-2.6)、供桌 (0,-4.2)）。
 *  籤筒在廟公伯桌前 (4.8,-1.2)（舊 fortune spot 的位置，現在歸香客）。 */
export const TEMPLE_LAYOUT = {
  doorX: 0,
  doorZ: 5.5,
  stagingOut: { x: 0, z: 10.5 },
  doorInside: { x: 0, z: 4.2 },
  cushions: [
    { x: -2.2, z: 0.8 },
    { x: 2.2, z: 0.8 },
  ],
  queueSpots: [
    { x: -2.2, z: 2.9 },
    { x: 2.2, z: 2.9 },
  ],
  incense: { x: 0, z: -1.8 },
  fortuneStand: { x: 4.8, z: -1.2 },
  interpretStand: { x: 3.1, z: -1.2 },
} as const;

export interface TemplePoint {
  x: number;
  z: number;
  tag?: 'staging' | 'door' | 'aisle' | 'cushion' | 'queue' | 'fortune' | 'exit';
}

export type WorshipperPhase =
  'approach' | 'queue' | 'kneel' | 'to-draw' | 'draw' | 'interpret' | 'chat' | 'leave' | 'done';
export type WorshipperPersona = 'foodie' | 'grumpy' | 'dancer' | 'timid' | 'showoff' | 'sleepy';

/** 籤的四類：每類對應一個真的去向，不是台詞。 */
export type FortuneKind = 'treat' | 'stock' | 'rub' | 'calm';
/** 離廟去向：live 把市民接著送進對應既有循環。 */
export type NextIntent = 'eatery' | 'shop' | 'rub' | 'home';

export interface Fortune {
  kind: FortuneKind;
  name: string;
  poem: string;
  intent: NextIntent;
  /** 去向白話（解籤標籤與台詞共用，不說謊）。 */
  intentLabel: string;
}
export const FORTUNES: Record<FortuneKind, Fortune> = {
  treat: {
    kind: 'treat',
    name: '宜請客',
    poem: '橘貓巡城，熱飯暖心；今日宜請客，忌空腹生氣',
    intent: 'eatery',
    intentLabel: '去阿嬤小吃店吃一頓',
  },
  stock: {
    kind: 'stock',
    name: '宜囤貨',
    poem: '霧眼看路，心比眼睛亮；今日宜囤貨，罐頭備著不慌',
    intent: 'shop',
    intentLabel: '去超商囤罐頭',
  },
  rub: {
    kind: 'rub',
    name: '宜蹭人',
    poem: '今日宜蹭人，忌衝撞；蹭到市長，福氣自來',
    intent: 'rub',
    intentLabel: '去找市長蹭一蹭',
  },
  calm: {
    kind: 'calm',
    name: '忌衝撞',
    poem: '風平浪靜，忌衝撞；今日宜回家，平安就是福',
    intent: 'home',
    intentLabel: '回家休息，避開衝撞',
  },
};

/** 許願三選一（香客的願與玩家的願共用同一套可驗證條件）。 */
export type WishKind = 'fed' | 'peace' | 'caps';
export interface WishDef {
  kind: WishKind;
  name: string;
  desc: string;
  deadlineSec: number;
}
export const WISHES: Record<WishKind, WishDef> = {
  fed: {
    kind: 'fed',
    name: '市民吃飽',
    desc: '期限內有 2 位食客在小吃店吃完離店',
    deadlineSec: 240,
  },
  peace: {
    kind: 'peace',
    name: '全城平安',
    desc: '期限內沒有市民怒離、玩家沒有被通緝',
    deadlineSec: 240,
  },
  caps: {
    kind: 'caps',
    name: '罐蓋自來',
    desc: '期限內淨賺罐蓋達門檻',
    deadlineSec: 300,
  },
};
/** 罐蓋願的門檻：添越多、門檻越高（香油錢買不到更容易的願）。 */
export function wishCapsTarget(offering: number): number {
  return 10 + offering;
}
export const OFFERINGS: readonly number[] = [0, 5, 20];
/**
 * 還願獎勵（純函數，退化模擬驗經濟）：幸福是主獎勵，罐蓋只退
 * 一半不到——期望值永遠是負的，許願是 sink 不是印鈔機。
 */
export function repayReward(offering: number): { happiness: number; capsBack: number } {
  return { happiness: 3 + Math.floor(offering / 5), capsBack: Math.floor(offering / 2) };
}

export interface WorshipperIdentity {
  key: string;
  name: string;
  persona: WorshipperPersona;
  grudge: number;
  grateful: number;
  /** 這趟來許的願（live 依市民狀態判定，未給由規則抽）。 */
  wish?: WishKind;
}

/** 上次來廟結局：下次進門自己講出來（帳本要被讀）。 */
export type WorshipperOutcome =
  'none' | 'followed' | 'let-go' | 'self' | 'bumped' | 'scared' | 'queue-left';

/** 廟公伯帳本：記得誰來過幾次、抽過什麼籤、許的願還了沒——跨場次存檔。 */
export interface WorshipperBookEntry {
  visits: number;
  /** 真的拜完抽完籤的次數：進門被嚇跑不算。 */
  completedVisits: number;
  lastFortune: FortuneKind | '';
  lastWish: WishKind | '';
  /** 上次的願是否真的做到了（籤的去向完成才算，live 回報）。 */
  wishFulfilled: boolean;
  intentsDone: number;
  redraws: number;
  /** 被玩家衝撞幾次（淨記仇寫回的帳面證據）。 */
  bumps: number;
  /** 玩家解籤解得好/不好幾次（順籤、勸放下被感激=好；被不爽=不好）。 */
  interpretGood: number;
  interpretBad: number;
  chats: number;
  lastOutcome: WorshipperOutcome;
  cooldownRemainSec: number;
  /** 籤去向進行中（順籤/自己照籤才掛）：真完成事件回報才結算。 */
  pendingIntent: NextIntent | '';
  /** 順籤感恩先掛帳：意圖真完成才入帳，逾時/放棄不給。 */
  pendingGrateful: number;
  /** 上一支籤的去向是否真的做完了（memory line 依此講，不先結算）。 */
  intentDoneForLastFortune: boolean;
  /** 每人解籤感恩冷卻剩餘秒（>0 再解籤不給感恩）。 */
  interpretCooldownRemainSec: number;
}

export interface Worshipper {
  id: number;
  identity: WorshipperIdentity | null;
  persona: WorshipperPersona;
  mood: number;
  phase: WorshipperPhase;
  path: TemplePoint[];
  /** 預約的蒲團（-1=排隊中）；離開釋放。 */
  cushion: number;
  /** 預約的排隊位（-1=不在排隊）。 */
  queueSpot: number;
  wish: WishKind;
  fortune: FortuneKind | null;
  /** 愛現抽到下籤不認帳，已重抽過一次。 */
  redrawn: boolean;
  interpreted: boolean;
  nextIntent: NextIntent | null;
  kneelT: number;
  drawT: number;
  interpretT: number;
  chatT: number;
  queuePatienceT: number;
  phaseT: number;
  arrived: boolean;
  entered: boolean;
  bumpCdT: number;
  rubCdT: number;
  /** 解籤 modal 已凍結秒數（上限 interpretHoldMaxSec）。 */
  holdT: number;
  /** 勸放下聊完才講的真情報（live 依既有狀態挑，聊完才給）。 */
  pendingIntel: string;
  /** 這趟掛了待結算意圖（順籤/自己照籤），done 事件帶給 live 標記市民。 */
  pendingIntent: NextIntent | null;
}

export type PlayerWishState = 'active' | 'fulfilled' | 'expired' | 'broken';
export interface PlayerWish {
  kind: WishKind;
  offering: number;
  state: PlayerWishState;
  remainSec: number;
  /** live 餵的事件計數（條件判定純函數讀這些）。 */
  eateryPaid: number;
  angryLeaves: number;
  angryWho: string;
  angryWhere: string;
  wantedSeen: boolean;
  netCaps: number;
}

export interface TempleState {
  worshippers: Worshipper[];
  spawnT: number;
  nextId: number;
  /** 通緝玩家在廟內星數（tick 同步）：>=1 香客目擊，>=2 嚇跑清場。 */
  wantedInsideStars: number;
  wantedAtDoorStars: number;
  witnessNotified: boolean;
  interpretCdT: number;
  wishCdT: number;
  playerWish: PlayerWish | null;
  book: Record<string, WorshipperBookEntry>;
  stats: {
    spawned: number;
    completed: number;
    redraws: number;
    interpretedFollow: number;
    interpretedLetGo: number;
    selfFollowed: number;
    scared: number;
    queueLeft: number;
    bumps: number;
    wishesMade: number;
    wishesFulfilled: number;
    wishesExpired: number;
    offeringsTotal: number;
    repayCapsTotal: number;
    stuck: number;
  };
}

export interface TempleEvent {
  type:
    | 'want-worshipper'
    | 'entered'
    | 'memory-line'
    | 'kneeling'
    | 'queue-advance'
    | 'fortune-drawn'
    | 'redraw'
    | 'self-follow'
    | 'chat-line'
    | 'queue-left'
    | 'scared'
    | 'witnessed'
    | 'wish-fulfilled'
    | 'wish-expired'
    | 'wish-broken'
    | 'stuck'
    | 'done';
  worshipperId?: number | undefined;
  line?: string | undefined;
  citizenKey?: string | undefined;
  name?: string | undefined;
  grudgeDelta?: number | undefined;
  gratefulDelta?: number | undefined;
  fortune?: FortuneKind | undefined;
  /** done 事件帶的去向：live 把市民接著送進對應循環。 */
  nextIntent?: NextIntent | undefined;
  wish?: WishKind | undefined;
  /** done 事件：這趟去向是否掛了待結算意圖（順籤/自己照籤才有）。 */
  pendingIntent?: NextIntent | undefined;
}

export function createTempleState(): TempleState {
  return {
    worshippers: [],
    spawnT: 4,
    nextId: 1,
    wantedInsideStars: 0,
    wantedAtDoorStars: 0,
    witnessNotified: false,
    interpretCdT: 0,
    wishCdT: 0,
    playerWish: null,
    book: {},
    stats: {
      spawned: 0,
      completed: 0,
      redraws: 0,
      interpretedFollow: 0,
      interpretedLetGo: 0,
      selfFollowed: 0,
      scared: 0,
      queueLeft: 0,
      bumps: 0,
      wishesMade: 0,
      wishesFulfilled: 0,
      wishesExpired: 0,
      offeringsTotal: 0,
      repayCapsTotal: 0,
      stuck: 0,
    },
  };
}

const pt = (p: { x: number; z: number }, tag?: TemplePoint['tag']): TemplePoint =>
  tag ? { x: p.x, z: p.z, tag } : { x: p.x, z: p.z };

export function worshippersInside(state: TempleState): number {
  return state.worshippers.filter(
    (w) =>
      w.entered &&
      (w.phase === 'queue' ||
        w.phase === 'kneel' ||
        w.phase === 'to-draw' ||
        w.phase === 'draw' ||
        w.phase === 'interpret' ||
        w.phase === 'chat' ||
        w.phase === 'approach'),
  ).length;
}

export function worshipperById(state: TempleState, id: number): Worshipper | undefined {
  return state.worshippers.find((w) => w.id === id);
}

export function templeBookEntry(state: TempleState, key: string): WorshipperBookEntry {
  let e = state.book[key];
  if (!e) {
    e = {
      visits: 0,
      completedVisits: 0,
      lastFortune: '',
      lastWish: '',
      wishFulfilled: false,
      intentsDone: 0,
      redraws: 0,
      bumps: 0,
      interpretGood: 0,
      interpretBad: 0,
      chats: 0,
      lastOutcome: 'none',
      cooldownRemainSec: 0,
      pendingIntent: '',
      pendingGrateful: 0,
      intentDoneForLastFortune: false,
      interpretCooldownRemainSec: 0,
    };
    state.book[key] = e;
  }
  return e;
}

/** 這位市民現在會不會迴避這間廟（淨記仇門檻或嚇跑/排隊冷卻）。 */
export function worshipperAvoidsTemple(state: TempleState, identity: WorshipperIdentity): boolean {
  if (identity.grudge - identity.grateful >= TEMPLE.avoidGrudge) return true;
  return (state.book[identity.key]?.cooldownRemainSec ?? 0) > 0;
}

const pick = <T>(arr: readonly T[], roll: number): T =>
  arr[Math.min(arr.length - 1, Math.floor(roll * arr.length))] as T;
const displayName = (w: Worshipper): string => w.identity?.name ?? '香客';

/** 人格籤權重：吃貨多宜請客、膽小多忌衝撞、愛現多宜蹭人。 */
const FORTUNE_WEIGHTS: Record<WorshipperPersona, Record<FortuneKind, number>> = {
  foodie: { treat: 5, stock: 3, rub: 3, calm: 2 },
  grumpy: { treat: 3, stock: 4, rub: 2, calm: 2 },
  dancer: { treat: 3, stock: 2, rub: 4, calm: 2 },
  timid: { treat: 2, stock: 2, rub: 2, calm: 5 },
  showoff: { treat: 3, stock: 3, rub: 5, calm: 1 },
  sleepy: { treat: 2, stock: 2, rub: 2, calm: 4 },
};
export function drawFortune(persona: WorshipperPersona, rng: () => number): FortuneKind {
  const weights = FORTUNE_WEIGHTS[persona];
  const kinds: FortuneKind[] = ['treat', 'stock', 'rub', 'calm'];
  const total = kinds.reduce((s, k) => s + weights[k], 0);
  let roll = rng() * total;
  for (const k of kinds) {
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return 'calm';
}

const WISH_WEIGHTS: Record<WorshipperPersona, Record<WishKind, number>> = {
  foodie: { fed: 5, peace: 2, caps: 2 },
  grumpy: { fed: 2, peace: 3, caps: 4 },
  dancer: { fed: 3, peace: 4, caps: 2 },
  timid: { fed: 2, peace: 5, caps: 2 },
  showoff: { fed: 2, peace: 2, caps: 5 },
  sleepy: { fed: 3, peace: 4, caps: 1 },
};
function drawWish(persona: WorshipperPersona, rng: () => number): WishKind {
  const weights = WISH_WEIGHTS[persona];
  const kinds: WishKind[] = ['fed', 'peace', 'caps'];
  const total = kinds.reduce((s, k) => s + weights[k], 0);
  let roll = rng() * total;
  for (const k of kinds) {
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return 'peace';
}

const SCARED_LINES: readonly string[] = [
  '市長被通緝還進廟？！土地公保佑，我先走了',
  '警車在外面啦！這籤我改天再抽',
  '廟公伯我改天再來，今天太刺激了',
];
/** 門口嚇退專用：玩家在門口被通緝，不說他進了廟。 */
const SCARED_AT_DOOR_LINES: readonly string[] = [
  '市長在門口被通緝？！我先不進廟了',
  '門口有警車追市長，我改天再來拜',
];
const QUEUE_LEFT_LINES: readonly string[] = [
  '蒲團一直有人……算了，我改天再來拜',
  '排太久了啦，土地公應該不介意我先走',
];
const REDRAW_LINES: readonly string[] = [
  '這支不算！土地公一定是手滑，我再抽一支',
  '忌衝撞？不可能，我這種人怎麼會抽到下籤，重抽',
];
const CHAT_LINES: Record<WorshipperPersona, readonly string[]> = {
  foodie: ['市長說得對，先陪你聊聊，肚子等一下再說', '坐在廟裡聊天也好，聞香都聞飽了'],
  grumpy: ['哼……坐就坐，聊完我再走', '市長都開口了，我就勉為其難陪一下'],
  dancer: ['好啊好啊，廟裡聊天最放鬆了', '市長陪我聊，等等一起去廣場跳舞'],
  timid: ['謝謝市長陪我，我本來有點怕那支籤', '跟市長聊一聊，心就靜下來了'],
  showoff: ['市長留我聊天？大家有看到嗎', '好啦，陪市長聊是我給面子'],
  sleepy: ['聊著聊著……眼睛要閉起來了', '廟裡涼涼的，陪市長坐一下剛好'],
};

function noteOutcome(
  state: TempleState,
  w: Worshipper,
  outcome: WorshipperOutcome,
  cooldownSec = 0,
): void {
  if (!w.identity) return;
  const entry = templeBookEntry(state, w.identity.key);
  entry.lastOutcome = outcome;
  if (cooldownSec > 0) entry.cooldownRemainSec = Math.max(entry.cooldownRemainSec, cooldownSec);
}

function memoryLine(state: TempleState, w: Worshipper): string | null {
  if (!w.identity) return null;
  const entry = state.book[w.identity.key];
  if (!entry || entry.visits === 0) return null;
  const name = w.identity.name;
  if (entry.lastWish && entry.wishFulfilled)
    return `${name}：上次許願「${WISHES[entry.lastWish].name}」真的成真了，今天來還願`;
  switch (entry.lastOutcome) {
    case 'bumped':
      return `${name}：上次市長在廟裡撞我，這次站遠一點`;
    case 'scared':
      return `${name}：上次市長被通緝嚇到我，今天應該沒事吧`;
    case 'queue-left':
      return `${name}：上次排不到蒲團先走了，今天希望有位子`;
    case 'let-go':
      return `${name}：上次市長勸我放下籤，陪我聊了好久`;
    case 'followed':
    case 'self':
      if (!entry.lastFortune) return null;
      if (entry.intentDoneForLastFortune)
        return `${name}：上次抽到「${FORTUNES[entry.lastFortune].name}」，我真的照做了`;
      return entry.pendingIntent
        ? `${name}：上次抽到「${FORTUNES[entry.lastFortune].name}」，我還沒做完呢`
        : `${name}：上次抽到「${FORTUNES[entry.lastFortune].name}」，後來沒做成`;
    default:
      return null;
  }
}

function freeCushion(state: TempleState): number {
  for (let i = 0; i < TEMPLE_LAYOUT.cushions.length; i++) {
    if (
      !state.worshippers.some((w) => w.cushion === i && w.phase !== 'done' && w.phase !== 'leave')
    )
      return i;
  }
  return -1;
}
function freeQueueSpot(state: TempleState): number {
  for (let i = 0; i < TEMPLE_LAYOUT.queueSpots.length; i++) {
    if (
      !state.worshippers.some((w) => w.queueSpot === i && w.phase !== 'done' && w.phase !== 'leave')
    )
      return i;
  }
  return -1;
}

/**
 * 生成一位香客（live 已徵用到真市民身體時呼叫）。蒲團滿就排隊，
 * 排隊也滿（客滿）回 null，live 改徵別人或延後——客滿離開是
 * 社會規則，不是把人硬塞進廟裡。
 */
export function spawnWorshipper(
  state: TempleState,
  rng: () => number,
  identity: WorshipperIdentity | null = null,
): Worshipper | null {
  if (state.worshippers.length >= TEMPLE.maxWorshippers) return null;
  if (identity && state.worshippers.some((o) => o.identity?.key === identity.key)) return null;
  if (identity && worshipperAvoidsTemple(state, identity)) return null;
  const cushion = freeCushion(state);
  const queueSpot = cushion >= 0 ? -1 : freeQueueSpot(state);
  if (cushion < 0 && queueSpot < 0) return null; // 客滿：蒲團與排隊位都滿
  const personas: WorshipperPersona[] = [
    'foodie',
    'grumpy',
    'dancer',
    'timid',
    'showoff',
    'sleepy',
  ];
  const persona = identity?.persona ?? pick(personas, rng());
  const target =
    cushion >= 0
      ? (TEMPLE_LAYOUT.cushions[cushion] as { x: number; z: number })
      : (TEMPLE_LAYOUT.queueSpots[queueSpot] as { x: number; z: number });
  const w: Worshipper = {
    id: state.nextId++,
    identity,
    persona,
    mood: 0,
    phase: 'approach',
    path: [
      pt(TEMPLE_LAYOUT.stagingOut, 'staging'),
      pt(TEMPLE_LAYOUT.doorInside, 'door'),
      pt({ x: target.x, z: 3.9 }, 'aisle'),
      pt(target, cushion >= 0 ? 'cushion' : 'queue'),
    ],
    cushion,
    queueSpot,
    wish: identity?.wish ?? drawWish(persona, rng),
    fortune: null,
    redrawn: false,
    interpreted: false,
    nextIntent: null,
    kneelT: 0,
    drawT: 0,
    interpretT: 0,
    chatT: 0,
    queuePatienceT:
      TEMPLE.queuePatienceMin + rng() * (TEMPLE.queuePatienceMax - TEMPLE.queuePatienceMin),
    phaseT: 0,
    arrived: false,
    entered: false,
    bumpCdT: 0,
    rubCdT: 0,
    holdT: 0,
    pendingIntel: '',
    pendingIntent: null,
  };
  state.worshippers.push(w);
  state.stats.spawned++;
  state.spawnT =
    TEMPLE.spawnIntervalMin + rng() * (TEMPLE.spawnIntervalMax - TEMPLE.spawnIntervalMin);
  return w;
}

/** live 徵不到市民時延後再試。 */
export function deferWorshipperSpawn(state: TempleState, sec: number): void {
  state.spawnT = Math.max(state.spawnT, sec);
}

function leavePath(): TemplePoint[] {
  return [
    pt({ x: 0, z: 3.4 }, 'aisle'),
    pt(TEMPLE_LAYOUT.doorInside, 'door'),
    pt(TEMPLE_LAYOUT.stagingOut, 'exit'),
  ];
}

function startLeave(w: Worshipper): void {
  w.phase = 'leave';
  w.phaseT = 0;
  w.arrived = false;
  w.path = leavePath();
  // 蒲團/排隊位在起身時就釋放給下一位（身體還在走出去）
  w.cushion = -1;
  w.queueSpot = -1;
}

function scareOne(
  state: TempleState,
  w: Worshipper,
  rng: () => number,
  atDoor = false,
): TempleEvent[] {
  startLeave(w);
  state.stats.scared++;
  noteOutcome(state, w, 'scared', TEMPLE.scaredCooldownSec);
  return [
    {
      type: 'scared',
      worshipperId: w.id,
      line: `${displayName(w)}：${pick(atDoor ? SCARED_AT_DOOR_LINES : SCARED_LINES, rng())}`,
      citizenKey: w.identity?.key,
      name: w.identity?.name,
      grudgeDelta: w.identity ? 1 : undefined,
    },
  ];
}

/**
 * 通緝玩家（>=2 星）在廟內：香客嚇跑清場；還沒進門的就地取消
 * 不記仇（沒看見玩家）。
 */
export function scareWorshippers(state: TempleState, rng: () => number): TempleEvent[] {
  const events: TempleEvent[] = [];
  for (const w of [...state.worshippers]) {
    if (w.phase === 'leave' || w.phase === 'done') continue;
    if (w.phase === 'approach' && !w.entered) {
      w.phase = 'done';
      w.path = [];
      state.stats.scared++;
      events.push({ type: 'done', worshipperId: w.id, nextIntent: 'home' });
      continue;
    }
    events.push(...scareOne(state, w, rng));
  }
  return events;
}

/** 身體走到 path[0] 時 live 呼叫；回傳要呈現的事件。 */
export function arriveWorshipper(state: TempleState, id: number, rng: () => number): TempleEvent[] {
  const w = worshipperById(state, id);
  if (!w || w.path.length === 0) return [];
  const events: TempleEvent[] = [];
  const reached = w.path.shift();
  if (reached?.tag === 'door' && w.phase === 'approach' && !w.entered) {
    w.entered = true;
    events.push({
      type: 'entered',
      worshipperId: id,
      citizenKey: w.identity?.key,
      name: w.identity?.name,
    });
    if (w.identity) {
      const memLine = memoryLine(state, w);
      if (memLine !== null) {
        const entry = templeBookEntry(state, w.identity.key);
        entry.lastOutcome = 'none';
        entry.wishFulfilled = false; // 還願話講過就結清，不每趟重講成真
        events.push({
          type: 'memory-line',
          worshipperId: id,
          citizenKey: w.identity.key,
          name: w.identity.name,
          line: memLine,
        });
      }
      templeBookEntry(state, w.identity.key).visits++;
    }
    if (state.wantedInsideStars >= 1 || state.wantedAtDoorStars >= 2) {
      events.push({ type: 'witnessed', worshipperId: id });
      if (state.wantedInsideStars >= 2 || state.wantedAtDoorStars >= 2) {
        events.push(...scareOne(state, w, rng, state.wantedInsideStars < 2));
        return events;
      }
    }
  }
  if (w.path.length > 0) return events;
  w.arrived = true;
  w.phaseT = 0;
  if (w.phase === 'approach') {
    if (w.cushion >= 0) {
      w.phase = 'kneel';
      w.kneelT =
        (TEMPLE.kneelMin + rng() * (TEMPLE.kneelMax - TEMPLE.kneelMin)) *
        (w.persona === 'sleepy' ? 1.3 : w.persona === 'grumpy' ? 0.75 : 1);
      events.push({
        type: 'kneeling',
        worshipperId: id,
        citizenKey: w.identity?.key,
        name: w.identity?.name,
        line: `${displayName(w)}：土地公保佑，我想許願「${WISHES[w.wish].name}」`,
      });
    } else {
      w.phase = 'queue';
    }
  } else if (w.phase === 'to-draw') {
    w.phase = 'draw';
    w.drawT = TEMPLE.drawSec;
  } else if (w.phase === 'leave') {
    w.phase = 'done';
    events.push({
      type: 'done',
      worshipperId: id,
      citizenKey: w.identity?.key,
      name: w.identity?.name,
      nextIntent: w.nextIntent ?? 'home',
      fortune: w.fortune ?? undefined,
      pendingIntent: w.pendingIntent ?? undefined,
    });
  }
  return events;
}

function finishDraw(state: TempleState, w: Worshipper, rng: () => number): TempleEvent[] {
  const fortune = drawFortune(w.persona, rng);
  // 愛現抽到下籤（忌衝撞）不認帳：重抽一次，第二次為準
  if (fortune === 'calm' && w.persona === 'showoff' && !w.redrawn) {
    w.redrawn = true;
    w.drawT = TEMPLE.drawSec * 0.85;
    state.stats.redraws++;
    if (w.identity) templeBookEntry(state, w.identity.key).redraws++;
    return [
      {
        type: 'redraw',
        worshipperId: w.id,
        citizenKey: w.identity?.key,
        name: w.identity?.name,
        fortune,
        line: `${displayName(w)}：${pick(REDRAW_LINES, rng())}`,
      },
    ];
  }
  w.fortune = fortune;
  w.phase = 'interpret';
  w.phaseT = 0;
  w.arrived = false;
  w.interpretT = TEMPLE.interpretWindowSec;
  w.path = [pt(TEMPLE_LAYOUT.interpretStand, 'fortune')];
  state.stats.completed++;
  if (w.identity) {
    const entry = templeBookEntry(state, w.identity.key);
    entry.completedVisits++;
    entry.lastFortune = fortune;
    entry.lastWish = w.wish;
    entry.wishFulfilled = false;
    entry.pendingIntent = ''; // 上一趟沒結算的意圖到此作廢，不掛新籤
    entry.pendingGrateful = 0;
    entry.intentDoneForLastFortune = false;
    entry.cooldownRemainSec = Math.max(entry.cooldownRemainSec, TEMPLE.devotionCooldownSec);
  }
  const f = FORTUNES[fortune];
  return [
    {
      type: 'fortune-drawn',
      worshipperId: w.id,
      citizenKey: w.identity?.key,
      name: w.identity?.name,
      fortune,
      line: `${displayName(w)}抽到「${f.name}」：${f.poem}`,
    },
  ];
}

/* ---------------- 玩家許願/還願 ----------------
 * 條件判定純函數：live 只餵事件計數（食客吃完/怒離/通緝/淨賺），
 * 達成/破戒/過期在這裡判。願望達成後要回廟還願才領獎勵。 */
export function wishConditionMet(wish: PlayerWish): boolean {
  switch (wish.kind) {
    case 'fed':
      return wish.eateryPaid >= 2;
    case 'peace':
      return !wish.wantedSeen && wish.angryLeaves === 0 && wish.remainSec <= 0;
    case 'caps':
      return wish.netCaps >= wishCapsTarget(wish.offering);
  }
}
export function wishBroken(wish: PlayerWish): boolean {
  return wish.kind === 'peace' && (wish.wantedSeen || wish.angryLeaves > 0);
}
/** 願望進度白話（標籤/廟公伯台詞共用）。 */
export function wishProgressLine(wish: PlayerWish): string {
  const def = WISHES[wish.kind];
  const left = Math.max(0, Math.ceil(wish.remainSec));
  switch (wish.state) {
    case 'fulfilled':
      return `願望「${def.name}」達成了，回香爐還願吧`;
    case 'expired':
      return `願望「${def.name}」過期了，廟公伯有話跟你說`;
    case 'broken':
      return `願望「${def.name}」破了，廟公伯有話跟你說`;
    case 'active':
      if (wish.kind === 'fed')
        return `願望「${def.name}」：食客吃完 ${String(Math.min(2, wish.eateryPaid))}/2，還剩 ${String(left)} 秒`;
      if (wish.kind === 'caps')
        return `願望「${def.name}」：淨賺 ${String(Math.max(0, wish.netCaps))}/${String(wishCapsTarget(wish.offering))} 罐蓋，還剩 ${String(left)} 秒`;
      return `願望「${def.name}」：保持平安，還剩 ${String(left)} 秒`;
  }
}

export interface MakeWishResult {
  ok: boolean;
  reason: 'ok' | 'active' | 'cooldown' | 'caps' | 'offering' | 'wanted';
  line: string;
  cost: number;
}

export function makeWish(
  state: TempleState,
  kind: WishKind,
  offering: number,
  caps: number,
  stars = 0,
): MakeWishResult {
  // 通緝中許平安願必破：先擋下警告，不收香油錢立刻破戒
  if (kind === 'peace' && stars >= 1)
    return {
      ok: false,
      reason: 'wanted',
      line: '廟公伯：市長正被通緝，許「全城平安」立刻就破啦——先甩掉通緝再來，香油錢我不收',
      cost: 0,
    };
  if (!OFFERINGS.includes(offering))
    return { ok: false, reason: 'offering', line: '廟公伯：香油錢添 0、5 或 20 罐蓋就好', cost: 0 };
  if (state.playerWish)
    return {
      ok: false,
      reason: 'active',
      line: `廟公伯：你還有一個願沒還完——${wishProgressLine(state.playerWish)}`,
      cost: 0,
    };
  if (state.wishCdT > 0)
    return {
      ok: false,
      reason: 'cooldown',
      line: `廟公伯：剛還完願，土地公要休息 ${String(Math.ceil(state.wishCdT))} 秒再許`,
      cost: 0,
    };
  if (caps < offering)
    return {
      ok: false,
      reason: 'caps',
      line: `廟公伯：市長罐蓋不夠啦，添 ${String(offering)} 個要先有`,
      cost: 0,
    };
  state.playerWish = {
    kind,
    offering,
    state: 'active',
    remainSec: WISHES[kind].deadlineSec,
    eateryPaid: 0,
    angryLeaves: 0,
    angryWho: '',
    angryWhere: '',
    wantedSeen: false,
    netCaps: 0,
  };
  state.stats.wishesMade++;
  state.stats.offeringsTotal += offering;
  return {
    ok: true,
    reason: 'ok',
    line:
      offering > 0
        ? `廟公伯：香油錢 ${String(offering)} 罐蓋收下，願望「${WISHES[kind].name}」記在帳本了——${WISHES[kind].desc}`
        : `廟公伯：沒添香油錢也沒關係，願望「${WISHES[kind].name}」記下了——${WISHES[kind].desc}`,
    cost: offering,
  };
}

export interface WishEventFeed {
  eateryPaid?: number;
  angryLeaves?: number;
  /** 誰在哪怒離（破戒台詞講明，不含糊）：廟內衝撞/超商缺貨/小吃店怒離都餵。 */
  angryWho?: string;
  angryWhere?: string;
  wanted?: boolean;
  netCapsDelta?: number;
}

/** live 餵事件計數；回傳願望狀態變化事件（達成/破戒）。 */
export function noteWishEvent(state: TempleState, feed: WishEventFeed): TempleEvent[] {
  const wish = state.playerWish;
  if (wish?.state !== 'active') return [];
  wish.eateryPaid += feed.eateryPaid ?? 0;
  wish.angryLeaves += feed.angryLeaves ?? 0;
  if ((feed.angryLeaves ?? 0) > 0 && !wish.angryWho) {
    wish.angryWho = feed.angryWho ?? '有市民';
    wish.angryWhere = feed.angryWhere ?? '城裡';
  }
  if (feed.wanted === true) wish.wantedSeen = true;
  wish.netCaps += feed.netCapsDelta ?? 0;
  return evaluateWish(state);
}

function evaluateWish(state: TempleState): TempleEvent[] {
  const wish = state.playerWish;
  if (wish?.state !== 'active') return [];
  if (wishBroken(wish)) {
    wish.state = 'broken';
    state.stats.wishesExpired++;
    return [
      {
        type: 'wish-broken',
        wish: wish.kind,
        line:
          `廟公伯：願望「${WISHES[wish.kind].name}」破了——` +
          (wish.wantedSeen
            ? '市長被通緝，土地公都看見了'
            : `${wish.angryWho || '有市民'}在${wish.angryWhere || '城裡'}怒離，平安沒守住`),
      },
    ];
  }
  if (wishConditionMet(wish)) {
    wish.state = 'fulfilled';
    state.stats.wishesFulfilled++;
    return [
      {
        type: 'wish-fulfilled',
        wish: wish.kind,
        line: `廟公伯：願望「${WISHES[wish.kind].name}」達成了！記得回廟還願`,
      },
    ];
  }
  if (wish.remainSec <= 0) {
    wish.state = 'expired';
    state.stats.wishesExpired++;
    return [
      {
        type: 'wish-expired',
        wish: wish.kind,
        line: `廟公伯：願望「${WISHES[wish.kind].name}」期限到了還沒達成，土地公說下次再努力`,
      },
    ];
  }
  return [];
}

export interface RepayWishResult {
  ok: boolean;
  line: string;
  happiness: number;
  capsBack: number;
  /** 在場目擊還願的香客（live 給他感恩+1：還願要被看見才算數）。 */
  witnessKey: string | undefined;
  witnessName: string | undefined;
}

export interface RepayWitnessCandidate {
  key: string;
  name: string;
  /** 距香爐距離（live 量）：須在廟內且 <= repayWitnessRadius 才算目擊。 */
  dist: number;
}

/** 回廟還願：領幸福+退不到一半香油錢，近距離目擊的香客才感恩。 */
export function repayWish(
  state: TempleState,
  witnessCandidates: readonly RepayWitnessCandidate[] = [],
): RepayWishResult {
  const wish = state.playerWish;
  const fail = (line: string): RepayWishResult => ({
    ok: false,
    line,
    happiness: 0,
    capsBack: 0,
    witnessKey: undefined,
    witnessName: undefined,
  });
  if (!wish) return fail('廟公伯：市長還沒許願啦，先在香爐許一個');
  if (wish.state === 'active') return fail(`廟公伯：願還沒達成——${wishProgressLine(wish)}`);
  if (wish.state !== 'fulfilled') return fail('廟公伯：這個願沒成，先聽我講完再許新的');
  const reward = repayReward(wish.offering);
  const near = new Set(
    witnessCandidates.filter((c) => c.dist <= TEMPLE.repayWitnessRadius).map((c) => c.key),
  );
  const witness = state.worshippers.find(
    (w) =>
      w.entered &&
      w.identity !== null &&
      near.has(w.identity.key) &&
      w.phase !== 'leave' &&
      w.phase !== 'done',
  );
  state.stats.repayCapsTotal += reward.capsBack;
  state.playerWish = null;
  state.wishCdT = TEMPLE.wishCooldownSec;
  return {
    ok: true,
    line:
      `廟公伯：還願了！${reward.capsBack > 0 ? `平安餅禮盒退你 ${String(reward.capsBack)} 罐蓋，` : ''}土地公保佑貓城` +
      (witness?.identity
        ? `，${witness.identity.name}在旁邊看見了`
        : '（廟裡沒人近距離看見，土地公自己記著）'),
    happiness: reward.happiness,
    capsBack: reward.capsBack,
    witnessKey: witness?.identity?.key,
    witnessName: witness?.identity?.name,
  };
}

/** 過期/破戒的願：玩家回廟聽廟公伯講完，才能許下一個。 */
export function acknowledgeWish(state: TempleState): { ok: boolean; line: string } {
  const wish = state.playerWish;
  if (!wish || (wish.state !== 'expired' && wish.state !== 'broken'))
    return { ok: false, line: '' };
  const line =
    wish.state === 'expired'
      ? `廟公伯：上次「${WISHES[wish.kind].name}」沒達成，香油錢土地公收下了，下次願望訂小一點`
      : `廟公伯：上次「${WISHES[wish.kind].name}」破了，平安要靠市長自己守，土地公只能看著`;
  state.playerWish = null;
  state.wishCdT = TEMPLE.wishCooldownSec;
  return { ok: true, line };
}

export interface IntentDoneResult {
  /** 是否真的結算了（pendingIntent 對得上才算，門口 spawn 成功不算）。 */
  ok: boolean;
  /** 這次意圖是否讓他的願成真。 */
  fulfilled: boolean;
  /** 順籤感恩在完成這一刻才入帳（live 寫回市民本體）。 */
  gratefulDelta: number;
}

/**
 * 籤的去向真的完成了（live 回報真完成事件：小吃店 paid 吃完、
 * 超商結帳完成、蹭人跟隨結束、到家）：帳本這時才記願成真與
 * 順籤感恩。pendingIntent 對不上（還沒做完/已放棄）不結算。
 */
export function noteIntentDone(
  state: TempleState,
  key: string,
  intent: NextIntent,
): IntentDoneResult {
  const entry = state.book[key];
  if (entry?.pendingIntent !== intent) return { ok: false, fulfilled: false, gratefulDelta: 0 };
  entry.pendingIntent = '';
  entry.intentsDone++;
  entry.intentDoneForLastFortune = true;
  const fulfilled =
    (entry.lastWish === 'fed' && intent === 'eatery') ||
    (entry.lastWish === 'caps' && intent === 'shop') ||
    (entry.lastWish === 'peace' && intent === 'home');
  if (fulfilled) entry.wishFulfilled = true;
  const gratefulDelta = entry.pendingGrateful;
  entry.pendingGrateful = 0;
  if (gratefulDelta > 0) entry.interpretGood++;
  return { ok: true, fulfilled, gratefulDelta };
}

/** 意圖逾時/放棄/怒離：掛帳感恩作廢，帳本不記完成。 */
export function noteIntentAbandoned(state: TempleState, key: string, intent: NextIntent): boolean {
  const entry = state.book[key];
  if (entry?.pendingIntent !== intent) return false;
  entry.pendingIntent = '';
  entry.pendingGrateful = 0;
  return true;
}

export interface TempleTickCtx {
  stars: number;
  /** 玩家在廟內時的星數（不在廟內傳 0）。 */
  playerInsideStars?: number;
  /** 玩家在門口半徑內的星數：>=2 擋新香客、進門者嚇退。 */
  playerAtDoorStars?: number;
  /** 玩家正在解籤選擇畫面：凍結這位香客的解籤窗口（上限 30 秒）。 */
  holdInterpretId?: number;
  /** 玩家還在廟附近嗎：勸放下陪聊，玩家走開聊天提前結束、不給情報。 */
  playerNearTemple?: boolean;
}

const PHASE_TIMEOUT: Partial<Record<WorshipperPhase, number>> = {
  approach: 80,
  'to-draw': 40,
  leave: 45,
};

/**
 * 推進一幀規則：生成節奏、排隊遞補、跪拜/抽籤/解籤窗口、許願
 * 期限。玩家不在附近時香客照常循環、籤照常改變他們的去向。
 */
export function tickTemple(
  state: TempleState,
  dt: number,
  ctx: TempleTickCtx,
  rng: () => number,
): TempleEvent[] {
  const events: TempleEvent[] = [];
  const insideStars = ctx.playerInsideStars ?? 0;
  state.wantedInsideStars = insideStars;
  state.wantedAtDoorStars = ctx.playerAtDoorStars ?? 0;
  if (insideStars >= 1) {
    if (!state.witnessNotified && worshippersInside(state) > 0) {
      state.witnessNotified = true;
      events.push({ type: 'witnessed' });
    }
    if (insideStars >= 2) events.push(...scareWorshippers(state, rng));
  } else {
    state.witnessNotified = false;
  }
  if (insideStars >= 1 && state.playerWish?.state === 'active')
    events.push(...noteWishEvent(state, { wanted: true }));

  for (const w of state.worshippers) {
    if (w.bumpCdT > 0) w.bumpCdT -= dt;
    if (w.rubCdT > 0) w.rubCdT -= dt;
  }
  if (state.interpretCdT > 0) state.interpretCdT -= dt;
  if (state.wishCdT > 0) state.wishCdT -= dt;
  for (const entry of Object.values(state.book)) {
    if (entry.cooldownRemainSec > 0)
      entry.cooldownRemainSec = Math.max(0, entry.cooldownRemainSec - dt);
    if (entry.interpretCooldownRemainSec > 0)
      entry.interpretCooldownRemainSec = Math.max(0, entry.interpretCooldownRemainSec - dt);
  }

  state.spawnT -= dt;
  if (
    state.spawnT <= 0 &&
    state.worshippers.length < TEMPLE.maxWorshippers &&
    insideStars < 2 &&
    state.wantedAtDoorStars < 2
  ) {
    events.push({ type: 'want-worshipper' });
    state.spawnT = 1.5;
  }

  // 排隊遞補：蒲團空出來，排最久的先上（先來後到是廟的規矩）
  const free = freeCushion(state);
  if (free >= 0) {
    const next = state.worshippers
      .filter((w) => w.phase === 'queue' && w.arrived)
      .sort((a, b) => b.phaseT - a.phaseT)[0];
    if (next) {
      next.cushion = free;
      next.queueSpot = -1;
      next.phase = 'approach';
      next.arrived = false;
      next.phaseT = 0;
      const cushion = TEMPLE_LAYOUT.cushions[free] as { x: number; z: number };
      next.path = [pt(cushion, 'cushion')];
      events.push({
        type: 'queue-advance',
        worshipperId: next.id,
        citizenKey: next.identity?.key,
        name: next.identity?.name,
        line: `${displayName(next)}：輪到我了，土地公久等了`,
      });
    }
  }

  for (const w of [...state.worshippers]) {
    w.phaseT += dt;
    const timeout = PHASE_TIMEOUT[w.phase];
    if (timeout !== undefined && w.phaseT > timeout && !w.arrived) {
      state.worshippers = state.worshippers.filter((o) => o.id !== w.id);
      state.stats.stuck++;
      events.push({ type: 'stuck', worshipperId: w.id, nextIntent: 'home' });
      continue;
    }
    if (w.phase === 'queue' && w.arrived) {
      w.queuePatienceT -= dt;
      if (w.queuePatienceT <= 0) {
        state.stats.queueLeft++;
        noteOutcome(state, w, 'queue-left', TEMPLE.queueLeftCooldownSec);
        events.push({
          type: 'queue-left',
          worshipperId: w.id,
          citizenKey: w.identity?.key,
          name: w.identity?.name,
          line: `${displayName(w)}：${pick(QUEUE_LEFT_LINES, rng())}`,
        });
        w.nextIntent = 'home';
        startLeave(w);
      }
    } else if (w.phase === 'kneel') {
      w.kneelT -= dt;
      if (w.kneelT <= 0) {
        w.cushion = -1; // 起身抽籤，蒲團讓給排隊的人
        w.phase = 'to-draw';
        w.phaseT = 0;
        w.arrived = false;
        w.path = [pt({ x: 2.2, z: -0.2 }, 'aisle'), pt(TEMPLE_LAYOUT.fortuneStand, 'fortune')];
      }
    } else if (w.phase === 'draw') {
      w.drawT -= dt;
      if (w.drawT <= 0) events.push(...finishDraw(state, w, rng));
    } else if (w.phase === 'interpret') {
      // modal 凍結有上限：凍滿 30 秒窗口照走，香客自己決定
      if (ctx.holdInterpretId === w.id) w.holdT += dt;
      if (ctx.holdInterpretId !== w.id || w.holdT > TEMPLE.interpretHoldMaxSec) w.interpretT -= dt;
      if (w.interpretT <= 0 && w.fortune) {
        // 沒人解籤：自己照籤走，去向照樣改變
        w.nextIntent = FORTUNES[w.fortune].intent;
        w.pendingIntent = w.nextIntent;
        if (w.identity) {
          const entry = templeBookEntry(state, w.identity.key);
          entry.pendingIntent = w.nextIntent;
          entry.pendingGrateful = 0; // 自己照籤走，沒有解籤感恩可掛
        }
        state.stats.selfFollowed++;
        noteOutcome(state, w, 'self');
        events.push({
          type: 'self-follow',
          worshipperId: w.id,
          citizenKey: w.identity?.key,
          name: w.identity?.name,
          fortune: w.fortune,
          nextIntent: w.nextIntent,
          line: `${displayName(w)}：籤說「${FORTUNES[w.fortune].name}」，我${FORTUNES[w.fortune].intentLabel}去`,
        });
        startLeave(w);
      }
    } else if (w.phase === 'chat') {
      if (ctx.playerNearTemple === false) {
        // 玩家走開了：陪聊提前結束，情報不給、台詞不假裝還在聊
        events.push({
          type: 'chat-line',
          worshipperId: w.id,
          citizenKey: w.identity?.key,
          name: w.identity?.name,
          line: `${displayName(w)}：市長走開了啊……那我也先回家了`,
        });
        w.pendingIntel = '';
        w.nextIntent = 'home';
        startLeave(w);
      } else {
        w.chatT -= dt;
        if (w.phaseT >= TEMPLE.chatSec / 2 && w.phaseT - dt < TEMPLE.chatSec / 2) {
          events.push({
            type: 'chat-line',
            worshipperId: w.id,
            citizenKey: w.identity?.key,
            name: w.identity?.name,
            line: `${displayName(w)}：${pick(CHAT_LINES[w.persona], rng())}`,
          });
        }
        if (w.chatT <= 0) {
          // 聊完才講情報：放下的獨有收益，陪聊到底才拿得到
          if (w.pendingIntel) {
            events.push({
              type: 'chat-line',
              worshipperId: w.id,
              citizenKey: w.identity?.key,
              name: w.identity?.name,
              line: `${displayName(w)}：${w.pendingIntel}`,
            });
            w.pendingIntel = '';
          }
          w.nextIntent = 'home';
          startLeave(w);
        }
      }
    }
  }
  state.worshippers = state.worshippers.filter((w) => w.phase !== 'done');

  // 玩家許願期限（平安願撐滿期限才算達成，其餘到期過期）
  const wish = state.playerWish;
  if (wish?.state === 'active') {
    wish.remainSec -= dt;
    events.push(...evaluateWish(state));
  }
  return events;
}

/* ---------------- 玩家解籤（紅隊主判：玩家要有決定可做） ----------------
 * 香客抽完籤等解籤，玩家貼身二選一：順籤而行（他真的去做，
 * 關係+）或勸他放下（他不去、留下來聊，關係依人格）。每趟
 * 一次、全域冷卻防刷；記仇與通緝的標籤不說謊。 */
export type InterpretChoice = 'follow' | 'let-go';
export type InterpretReason =
  'ok' | 'no-worshipper' | 'not-waiting' | 'refused' | 'wanted' | 'cooldown';

export interface InterpretResult {
  ok: boolean;
  reason: InterpretReason;
  line: string;
  gratefulDelta: number;
  grudgeDelta: number;
  nextIntent: NextIntent | null;
}

/** 這位香客現在給不給玩家解籤（live 標籤與規則共用判定）。 */
export function canInterpret(state: TempleState, id: number): boolean {
  const w = worshipperById(state, id);
  if (w?.phase !== 'interpret' || w.interpreted || w.fortune === null) return false;
  if (state.wantedInsideStars >= 1) return false; // 通緝中廟內不給解籤
  if (state.interpretCdT > 0) return false;
  if (w.identity && w.identity.grudge - w.identity.grateful >= TEMPLE.interpretRefuseGrudge)
    return false; // 記仇拒絕，標籤先講清
  return true;
}

const FOLLOW_LINES: Record<WorshipperPersona, string> = {
  foodie: '市長都說順籤了，我這就去吃，順便請客',
  grumpy: '哼，籤跟市長都這樣說，我就照做一次',
  dancer: '好！照籤走，路上還可以跳一段',
  timid: '市長鼓勵我……好，我照籤去做',
  showoff: '市長親自解籤，我照做給大家看',
  sleepy: '嗯……照籤走，走完回家睡',
};
const LET_GO_LINES: Record<WorshipperPersona, string> = {
  foodie: '市長說放下就放下，先聊聊再說',
  grumpy: '叫我放下？……好啦，市長陪聊我就坐',
  dancer: '放下籤，陪市長聊天更開心',
  timid: '謝謝市長，我本來就怕照籤做……',
  showoff: '什麼？市長叫我放下？我的籤明明很好欸',
  sleepy: '放下好啊，坐著聊最舒服了',
};

/** 人格白話線索（解籤 modal 顯示：決定前先看懂這個人）。 */
export const PERSONA_CLUES: Record<WorshipperPersona, string> = {
  foodie: '愛吃，聽到吃的眼睛就亮',
  grumpy: '脾氣硬，叫他放下會記仇',
  dancer: '愛跳舞，隨和好聊',
  timid: '膽小怕事，勸他放下會感激',
  showoff: '愛現，叫他放下會不爽記仇',
  sleepy: '愛睏，坐著聊最開心、會感激',
};

export interface InterpretPreview {
  personaClue: string;
  followLine: string;
  letGoLine: string;
}

/** 解籤兩邊後果預覽（modal 文案唯一來源，不說謊）：順籤做完才感恩；
 *  放下依人格感激/記仇先講清，聊完給一條真情報。 */
export function interpretPreview(state: TempleState, id: number): InterpretPreview | null {
  const w = worshipperById(state, id);
  if (w?.phase !== 'interpret' || !w.fortune) return null;
  const fortune = FORTUNES[w.fortune];
  const entry = w.identity ? state.book[w.identity.key] : undefined;
  const personCd = entry?.interpretCooldownRemainSec ?? 0;
  const followLine =
    `順籤：他${fortune.intentLabel}，真的做完才感恩 +1（沒做完或放棄不給）` +
    (personCd > 0 ? `；但他 ${String(Math.ceil(personCd))} 秒內剛被解過籤，這次不給感恩` : '');
  const relation =
    w.persona === 'timid' || w.persona === 'sleepy'
      ? '他會感激你（感恩 +1）'
      : w.persona === 'showoff' || w.persona === 'grumpy'
        ? '他會不爽、記仇 +1'
        : '關係不增不減';
  const letGoLine =
    `放下：他不去、留下來陪你聊，${relation}；陪聊到底他會告訴你一條真情報` +
    (personCd > 0 && (w.persona === 'timid' || w.persona === 'sleepy')
      ? `（但感恩冷卻中，這次不給感恩）`
      : '');
  return { personaClue: PERSONA_CLUES[w.persona], followLine, letGoLine };
}

export interface InterpretOpts {
  /** live 傳入市民本體恩怨現值，拒絕判定不吃舊 identity 快照。 */
  freshGrudge?: number;
  freshGrateful?: number;
  /** 放下聊完才講的真情報（live 依既有狀態挑一條）。 */
  intelLine?: string;
}

export function interpretFortune(
  state: TempleState,
  id: number,
  choice: InterpretChoice,
  opts: InterpretOpts = {},
): InterpretResult {
  const fail = (reason: InterpretReason, line = ''): InterpretResult => ({
    ok: false,
    reason,
    line,
    gratefulDelta: 0,
    grudgeDelta: 0,
    nextIntent: null,
  });
  const w = worshipperById(state, id);
  if (!w) return fail('no-worshipper', '廟公伯：那位香客已經離開了');
  // 拒絕判定用恩怨現值：live 傳入就先同步，不吃進廟時的舊快照
  if (w.identity && opts.freshGrudge !== undefined) w.identity.grudge = opts.freshGrudge;
  if (w.identity && opts.freshGrateful !== undefined) w.identity.grateful = opts.freshGrateful;
  if (w.phase !== 'interpret' || w.interpreted || !w.fortune) {
    const line =
      w.phase === 'leave' || w.phase === 'done'
        ? `${displayName(w)}：我已經先走了啦市長`
        : w.phase === 'chat'
          ? `${displayName(w)}：我們不是正在聊嗎`
          : `${displayName(w)}：我還沒抽籤啦市長`;
    return fail('not-waiting', line);
  }
  if (state.wantedInsideStars >= 1)
    return fail('wanted', `${displayName(w)}：市長被通緝還解籤？！我先走了`);
  if (w.identity && w.identity.grudge - w.identity.grateful >= TEMPLE.interpretRefuseGrudge)
    return fail('refused', `${displayName(w)}：不要市長解籤，你先想想自己做過什麼`);
  if (state.interpretCdT > 0) return fail('cooldown', '廟公伯：剛解完一支籤，讓香客自己想一下');
  w.interpreted = true;
  state.interpretCdT = TEMPLE.interpretCooldownSec;
  const fortune = FORTUNES[w.fortune];
  const entry = w.identity ? templeBookEntry(state, w.identity.key) : null;
  const personCdActive = (entry?.interpretCooldownRemainSec ?? 0) > 0;
  if (entry) entry.interpretCooldownRemainSec = TEMPLE.interpretPersonCooldownSec;
  if (choice === 'follow') {
    w.nextIntent = fortune.intent;
    w.pendingIntent = fortune.intent;
    state.stats.interpretedFollow++;
    noteOutcome(state, w, 'followed');
    if (entry) {
      entry.pendingIntent = fortune.intent;
      // 感恩先掛帳：意圖真完成才入帳；每人冷卻中不掛
      entry.pendingGrateful = personCdActive ? 0 : 1;
    }
    startLeave(w);
    return {
      ok: true,
      reason: 'ok',
      line:
        `${displayName(w)}：${FOLLOW_LINES[w.persona]}` +
        (personCdActive ? '（剛解過籤，這次不記感恩）' : '（做完才記感恩）'),
      gratefulDelta: 0,
      grudgeDelta: 0,
      nextIntent: w.nextIntent,
    };
  }
  // 勸他放下：不去、留下來跟玩家聊；關係依人格
  state.stats.interpretedLetGo++;
  noteOutcome(state, w, 'let-go');
  w.phase = 'chat';
  w.phaseT = 0;
  w.chatT = TEMPLE.chatSec;
  w.pendingIntel = opts.intelLine ?? '';
  w.path = [];
  w.arrived = true;
  if (w.mood < 2) w.mood++;
  let gratefulDelta = 0;
  let grudgeDelta = 0;
  if (entry) {
    entry.chats++;
    if (w.persona === 'timid' || w.persona === 'sleepy') {
      gratefulDelta = personCdActive ? 0 : 1;
      if (!personCdActive) entry.interpretGood++;
    } else if (w.persona === 'showoff' || w.persona === 'grumpy') {
      grudgeDelta = 1;
      entry.interpretBad++;
    }
  }
  return {
    ok: true,
    reason: 'ok',
    line:
      `${displayName(w)}：${LET_GO_LINES[w.persona]}` +
      (personCdActive && (w.persona === 'timid' || w.persona === 'sleepy')
        ? '（剛解過籤，這次不記感恩）'
        : ''),
    gratefulDelta,
    grudgeDelta,
    nextIntent: 'home',
  };
}

/* ---------------- 香客是人：互動與後果 ----------------
 * 蹭（補心情）、衝撞（記仇寫回帳本；膽小被撞嚇跑、其他人
 * 心情掉到底怒離——廟裡衝撞有後果）。 */
export type WorshipperAction = 'rub' | 'bump';

export interface WorshipperInteractResult {
  ok: boolean;
  line: string;
  grudgeDelta: number;
  gratefulDelta: number;
  left: boolean;
}

const RUB_LINES: Record<WorshipperPersona, string> = {
  foodie: '市長也來拜拜？拜完一起去吃飯',
  grumpy: '蹭什麼蹭……好啦，土地公面前不計較',
  dancer: '市長陪我拜，拜完一起跳舞',
  timid: '市長好乖，陪我一起拜',
  showoff: '市長最喜歡陪我拜拜了',
  sleepy: '暖暖的香……拜完想睡……',
};
const BUMP_LINES: Record<WorshipperPersona, string> = {
  foodie: '欸！我在跪拜欸市長！',
  grumpy: '廟裡也衝撞？市長你給我記住！',
  dancer: '哎呀，籤都掉地上了',
  timid: '嗚……不要在廟裡撞人啦……',
  showoff: '市長！土地公都在看欸！',
  sleepy: '……被撞醒了啦',
};

export function interactWorshipper(
  state: TempleState,
  id: number,
  action: WorshipperAction,
): WorshipperInteractResult {
  const fail: WorshipperInteractResult = {
    ok: false,
    line: '',
    grudgeDelta: 0,
    gratefulDelta: 0,
    left: false,
  };
  const w = worshipperById(state, id);
  if (!w || w.phase === 'leave' || w.phase === 'done') return fail;
  if (w.phase === 'approach' && !w.entered) return fail;
  if (action === 'rub') {
    if (w.rubCdT > 0) return fail;
    w.rubCdT = 10;
    if (w.mood < 0) w.mood++;
    return {
      ok: true,
      line: `${displayName(w)}：${RUB_LINES[w.persona]}`,
      grudgeDelta: 0,
      gratefulDelta: 0,
      left: false,
    };
  }
  // bump
  if (w.bumpCdT > 0) return fail;
  w.bumpCdT = TEMPLE.bumpCooldownSec;
  state.stats.bumps++;
  if (w.identity) templeBookEntry(state, w.identity.key).bumps++;
  w.mood = Math.max(-2, w.mood - 1);
  // 膽小被衝撞直接嚇跑；其他人心情掉到底怒離
  const left = w.persona === 'timid' || w.mood <= -2;
  if (left) {
    noteOutcome(state, w, w.persona === 'timid' ? 'scared' : 'bumped', TEMPLE.scaredCooldownSec);
    if (w.persona === 'timid') state.stats.scared++;
    w.nextIntent = 'home';
    startLeave(w);
  } else {
    noteOutcome(state, w, 'bumped');
  }
  return {
    ok: true,
    line: left
      ? w.persona === 'timid'
        ? `${displayName(w)}：嗚……廟裡好可怕，我先回家了！`
        : `${displayName(w)}：不拜了啦！市長你給我記住！`
      : `${displayName(w)}：${BUMP_LINES[w.persona]}`,
    grudgeDelta: w.identity ? 1 : 0,
    gratefulDelta: 0,
    left,
  };
}

/* 廟公伯帳本存檔（live store JSON；壞存檔不炸、欄位夾值）。
 * 玩家許願一併存：跨場次願望與期限還在，還願不能靠重開逃掉。 */
export interface TempleBookSave {
  book: Record<string, WorshipperBookEntry>;
  playerWish: PlayerWish | null;
  wishCdRemainSec: number;
  /** 解籤全域冷卻剩餘：reload 不能重置感恩農場封頂。 */
  interpretCdRemainSec: number;
}

export function serializeTempleBook(state: TempleState): TempleBookSave {
  return {
    book: JSON.parse(JSON.stringify(state.book)) as typeof state.book,
    playerWish: state.playerWish ? { ...state.playerWish } : null,
    wishCdRemainSec: Math.max(0, Math.ceil(state.wishCdT)),
    interpretCdRemainSec: Math.max(0, Math.ceil(state.interpretCdT)),
  };
}

export function restoreTempleBook(state: TempleState, saved: unknown): boolean {
  if (typeof saved !== 'object' || saved === null) return false;
  const s = saved as {
    book?: unknown;
    playerWish?: unknown;
    wishCdRemainSec?: unknown;
    interpretCdRemainSec?: unknown;
  };
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  if (typeof s.book === 'object' && s.book !== null) {
    state.book = {};
    const outcomes: WorshipperOutcome[] = [
      'none',
      'followed',
      'let-go',
      'self',
      'bumped',
      'scared',
      'queue-left',
    ];
    const fortuneKinds: FortuneKind[] = ['treat', 'stock', 'rub', 'calm'];
    const wishKinds: WishKind[] = ['fed', 'peace', 'caps'];
    for (const [key, raw] of Object.entries(s.book as Record<string, unknown>)) {
      if (typeof raw !== 'object' || raw === null) continue;
      const e = raw as Partial<Record<keyof WorshipperBookEntry, unknown>>;
      state.book[key] = {
        visits: num(e.visits),
        completedVisits: Math.min(num(e.completedVisits), num(e.visits)),
        lastFortune: fortuneKinds.includes(e.lastFortune as FortuneKind)
          ? (e.lastFortune as FortuneKind)
          : '',
        lastWish: wishKinds.includes(e.lastWish as WishKind) ? (e.lastWish as WishKind) : '',
        wishFulfilled: e.wishFulfilled === true,
        intentsDone: num(e.intentsDone),
        redraws: num(e.redraws),
        bumps: num(e.bumps),
        interpretGood: num(e.interpretGood),
        interpretBad: num(e.interpretBad),
        chats: num(e.chats),
        lastOutcome: outcomes.includes(e.lastOutcome as WorshipperOutcome)
          ? (e.lastOutcome as WorshipperOutcome)
          : 'none',
        cooldownRemainSec: Math.min(300, num(e.cooldownRemainSec)),
        pendingIntent: (['eatery', 'shop', 'rub', 'home'] as NextIntent[]).includes(
          e.pendingIntent as NextIntent,
        )
          ? (e.pendingIntent as NextIntent)
          : '',
        pendingGrateful: Math.min(1, num(e.pendingGrateful)),
        intentDoneForLastFortune: e.intentDoneForLastFortune === true,
        interpretCooldownRemainSec: Math.min(
          TEMPLE.interpretPersonCooldownSec,
          num(e.interpretCooldownRemainSec),
        ),
      };
    }
  }
  const pw = s.playerWish;
  if (typeof pw === 'object' && pw !== null) {
    const w = pw as Partial<Record<keyof PlayerWish, unknown>>;
    const wishKinds: WishKind[] = ['fed', 'peace', 'caps'];
    const states: PlayerWishState[] = ['active', 'fulfilled', 'expired', 'broken'];
    if (wishKinds.includes(w.kind as WishKind) && states.includes(w.state as PlayerWishState)) {
      const offering = OFFERINGS.includes(w.offering as number) ? (w.offering as number) : 0;
      state.playerWish = {
        kind: w.kind as WishKind,
        offering,
        state: w.state as PlayerWishState,
        remainSec: Math.min(
          WISHES[w.kind as WishKind].deadlineSec,
          typeof w.remainSec === 'number' && Number.isFinite(w.remainSec)
            ? Math.max(0, w.remainSec)
            : 0,
        ),
        eateryPaid: num(w.eateryPaid),
        angryLeaves: num(w.angryLeaves),
        angryWho: typeof w.angryWho === 'string' ? w.angryWho.slice(0, 24) : '',
        angryWhere: typeof w.angryWhere === 'string' ? w.angryWhere.slice(0, 24) : '',
        wantedSeen: w.wantedSeen === true,
        netCaps:
          typeof w.netCaps === 'number' && Number.isFinite(w.netCaps)
            ? Math.max(-999, Math.min(999, Math.floor(w.netCaps)))
            : 0,
      };
    }
  }
  state.wishCdT = Math.min(TEMPLE.wishCooldownSec, num(s.wishCdRemainSec));
  state.interpretCdT = Math.min(TEMPLE.interpretCooldownSec, num(s.interpretCdRemainSec));
  return true;
}
