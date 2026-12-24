/**
 * 交通號誌 + 斑馬線等待規則（2026-12-24 GTA 對標缺口）。
 *
 * GTA-BENCHMARK 誠實缺口：「無交通號誌、無單行道、市民過馬路靠
 * 路口平滑斜切非真斑馬線等待」。活城市的節奏感一半來自號誌：
 * 車流成 platoon 一波波放行、市民在路口停下來等小綠人、闖紅燈
 * 有人看見會報警。本模組是純規則層（零 import，可單檔編譯給
 * live）：號誌時相、車輛停線決策（黃燈兩難區）、行人過街決策
 * （等待/趕路/不耐煩闖紅燈）、排隊放行車頭時距、闖紅燈目擊。
 * 世界內呈現（號誌燈桿、行人號誌小人、喇叭聲）由 live 膠水負責。
 *
 * 設計取捨（對標 GTA 而非交通工程模擬）：
 * - 每個路口有自己的時相偏移（座標 hash），全城不同步閃爍；
 *   大道方向綠燈較長（主幹道優先），巷弄路口無號誌（閃黃/讓行）。
 * - 行人不是完美守法：等太久會闖（機率隨等待上升），趕時間的
 *   市民看沒車就走——城市要活，不要像考駕照。
 * - 玩家闖紅燈不直接罰：要有市民/警察目擊才累積通緝，跟
 *   police.ts 的通緝星接（目擊機率在這裡算，星數由 live 加）。
 */

/** 路口等級：大道×大道/大道×次要路有號誌；巷弄無號誌。 */
export type JunctionKind = 'avenue' | 'secondary' | 'alley';

export type SignalState = 'green' | 'yellow' | 'red';
export type PedState = 'walk' | 'flashing' | 'dontWalk';

/** 一個方向軸的號誌讀數。axis: 'ns' = 南北向車流，'ew' = 東西向。 */
export interface JunctionSignal {
  ns: SignalState;
  ew: SignalState;
  /** 南北向行人（沿南北走、穿越東西向車流）的小綠人。 */
  pedNs: PedState;
  pedEw: PedState;
  /** 本週期已走秒數（0..cycle）。 */
  phaseT: number;
  cycle: number;
}

/** 時相長度（秒）。大道方向（ns 假設為大道軸）綠燈較長。 */
export const TIMING = {
  avenue: { nsGreen: 20, ewGreen: 18, yellow: 3, allRed: 1.5 },
  secondary: { nsGreen: 16, ewGreen: 16, yellow: 3, allRed: 1.5 },
} as const;

/** 行人小綠人：綠燈開始後 walk，剩 FLASHING 秒轉閃爍（趕快過）。 */
export const PED_FLASHING_SEC = 5;

/** 路口時相偏移：座標 hash → 0..cycle，鄰近路口錯開成綠波感而非齊步。 */
export function phaseOffset(jx: number, jz: number, cycle: number): number {
  // 整數 hash（路口座標以 pitch 為單位傳入時最穩；浮點也可用）
  let h =
    Math.imul(Math.round(jx * 8) | 0, 374761393) ^ Math.imul(Math.round(jz * 8) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const frac = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return frac * cycle;
}

export function cycleLength(kind: JunctionKind): number {
  if (kind === 'alley') return 0;
  const t = TIMING[kind];
  return t.nsGreen + t.yellow + t.allRed + t.ewGreen + t.yellow + t.allRed;
}

/**
 * 路口在時刻 now（秒，世界時鐘）的號誌狀態。
 * 巷弄無號誌：雙向皆 green（讓行規則由 vehicleDecision 的
 * yieldToCross 處理），行人隨時可走但要看車。
 */
export function signalAt(kind: JunctionKind, jx: number, jz: number, now: number): JunctionSignal {
  if (kind === 'alley') {
    return { ns: 'green', ew: 'green', pedNs: 'walk', pedEw: 'walk', phaseT: 0, cycle: 0 };
  }
  const t = TIMING[kind];
  const cycle = cycleLength(kind);
  const phaseT = (((now + phaseOffset(jx, jz, cycle)) % cycle) + cycle) % cycle;

  // 時相表：ns綠 → ns黃 → 全紅 → ew綠 → ew黃 → 全紅
  const nsGreenEnd = t.nsGreen;
  const nsYellowEnd = nsGreenEnd + t.yellow;
  const ewGreenStart = nsYellowEnd + t.allRed;
  const ewGreenEnd = ewGreenStart + t.ewGreen;
  const ewYellowEnd = ewGreenEnd + t.yellow;

  let ns: SignalState = 'red';
  let ew: SignalState = 'red';
  if (phaseT < nsGreenEnd) ns = 'green';
  else if (phaseT < nsYellowEnd) ns = 'yellow';
  else if (phaseT < ewGreenStart) {
    /* all red */
  } else if (phaseT < ewGreenEnd) ew = 'green';
  else if (phaseT < ewYellowEnd) ew = 'yellow';

  // 行人跟平行車流走：pedNs 跟 ns 綠，尾段閃爍；黃燈起 dontWalk
  const pedFor = (greenStart: number, greenEnd: number): PedState => {
    if (phaseT < greenStart || phaseT >= greenEnd) return 'dontWalk';
    return greenEnd - phaseT <= PED_FLASHING_SEC ? 'flashing' : 'walk';
  };
  return {
    ns,
    ew,
    pedNs: pedFor(0, nsGreenEnd),
    pedEw: pedFor(ewGreenStart, ewGreenEnd),
    phaseT,
    cycle,
  };
}

/** 距離下一次「我這個軸變綠」還有幾秒（行人/駕駛不耐煩計算用）。 */
export function secondsUntilGreen(
  kind: JunctionKind,
  jx: number,
  jz: number,
  now: number,
  axis: 'ns' | 'ew',
): number {
  if (kind === 'alley') return 0;
  const sig = signalAt(kind, jx, jz, now);
  if (sig[axis] === 'green') return 0;
  const t = TIMING[kind];
  const ewGreenStart = t.nsGreen + t.yellow + t.allRed;
  const target = axis === 'ns' ? 0 : ewGreenStart;
  const wait = (target - sig.phaseT + sig.cycle) % sig.cycle;
  return wait === 0 ? sig.cycle : wait;
}

/* ================= 車輛停線決策 ================= */

export type VehicleAction = 'go' | 'brake' | 'stop' | 'creep';

export interface VehicleDecisionInput {
  signal: SignalState;
  /** 距停線距離（世界單位，正值在停線前）。 */
  distToStopLine: number;
  speed: number;
  /** 前車距離（同車道），無前車傳 Infinity。 */
  gapAhead: number;
  /** 無號誌路口：橫向有車正在穿越。 */
  crossTraffic?: boolean;
  /** 行人在斑馬線上（我的前方）。 */
  pedOnCrosswalk?: boolean;
}

/** 舒適煞車減速度；黃燈兩難區用它算停不下來就過。 */
export const COMFORT_DECEL = 9;
/** 跟車最小間距。 */
export const MIN_GAP = 3.2;

/**
 * 車輛這一幀的決策。優先序：前車 > 行人 > 號誌 > 橫向讓行。
 * 黃燈：煞得住（dist > v²/2a + 反應距離）就停，煞不住就過——
 * 這是真實駕駛的兩難區，也是 GTA 車流不急煞追撞的原因。
 */
export function vehicleDecision(inp: VehicleDecisionInput): VehicleAction {
  const { signal, distToStopLine: dist, speed, gapAhead } = inp;
  if (gapAhead < MIN_GAP) return speed > 0.5 ? 'brake' : 'stop';
  if (inp.pedOnCrosswalk === true && dist > 0 && dist < 14) return speed > 0.5 ? 'brake' : 'stop';
  if (signal === 'red') {
    if (dist <= 0.4) return 'stop';
    // 接近停線減速滑行，太近太快才急煞
    const need = (speed * speed) / (2 * COMFORT_DECEL) + 1.2;
    if (dist < need) return speed > 1 ? 'brake' : 'stop';
    return 'creep';
  }
  if (signal === 'yellow') {
    if (dist <= 0) return 'go'; // 已進路口，清掉它
    const canStop = dist > (speed * speed) / (2 * COMFORT_DECEL) + speed * 0.35;
    return canStop ? 'brake' : 'go';
  }
  // green
  if (inp.crossTraffic === true && dist > 0 && dist < 10) return speed > 2 ? 'brake' : 'creep';
  return 'go';
}

/** 排隊放行：綠燈後第 n 台車的起步延遲（車頭時距，platoon 波浪）。 */
export function queueDischargeDelay(positionInQueue: number): number {
  if (positionInQueue <= 0) return 0.4; // 第一台反應時間
  // 前幾台時距大（1.6s），之後收斂到 1.1s
  let t = 0.4;
  for (let i = 1; i <= positionInQueue; i++) t += Math.max(1.1, 1.9 - i * 0.18);
  return t;
}

/** 等紅燈等太久按喇叭的機率（每秒檢查一次）：前車綠燈不走最會被叭。 */
export function honkChance(
  waitedSec: number,
  lightGreen: boolean,
  carAheadStopped: boolean,
): number {
  if (lightGreen && carAheadStopped) return waitedSec > 1.2 ? 0.5 : 0.08;
  if (!lightGreen && waitedSec > 16) return 0.08; // 純不耐煩，偶爾
  return 0;
}

/* ================= 行人過街決策 ================= */

export type PedAction = 'cross' | 'hurry' | 'wait' | 'jaywalk' | 'retreat';

export interface PedDecisionInput {
  ped: PedState;
  /** 已在斑馬線上（走到一半）。 */
  onCrosswalk: boolean;
  /** 過街剩餘距離 / 步速 = 還需要幾秒。 */
  secondsToCross: number;
  /** 最近來車的到達時間（秒），沒車傳 Infinity。 */
  nearestCarEta: number;
  /** 已在路邊等了幾秒。 */
  waitedSec: number;
  /** 趕時間性格 0..1（命名市民可帶個性；路人隨機）。 */
  hurry: number;
  /** 0..1 隨機數（外部注入，規則保持確定性可測）。 */
  roll: number;
}

/**
 * 行人決策。已在路上：閃爍/紅燈就 hurry，車太近才 retreat（退回
 * 最近路邊由 live 決定方向）。還沒下路邊：walk 直接走；flashing
 * 看來不來得及；dontWalk 等，但等太久/趕時間/沒車會 jaywalk。
 */
export function pedDecision(inp: PedDecisionInput): PedAction {
  const { ped, onCrosswalk, secondsToCross, nearestCarEta, waitedSec, hurry, roll } = inp;
  if (onCrosswalk) {
    if (nearestCarEta < 0.8 && secondsToCross > 1.6) return 'retreat'; // 親玩判定:退回太頻繁像抽搐
    if (ped === 'walk' && nearestCarEta > secondsToCross) return 'cross';
    return 'hurry';
  }
  if (ped === 'walk') return 'cross';
  if (ped === 'flashing') {
    // 閃爍尾段：來得及且沒車逼近才衝，否則等下一輪
    return secondsToCross <= PED_FLASHING_SEC && nearestCarEta > secondsToCross + 1
      ? 'hurry'
      : 'wait';
  }
  // dontWalk：闖紅燈機率 = 等待不耐煩 + 趕時間，沒車才敢
  if (nearestCarEta < secondsToCross + 1.5) return 'wait';
  // 2026-12-24 退化模擬校準：舊參數闖紅燈率 56%（城市變無政府），
  // 收緊後目標 <15%——偶爾有人闖才活，人人闖就沒號誌了。
  // 注意：roll 每秒重擲，這是「每秒 hazard」不是單次機率——
  // 0.1/秒等 20 秒幾乎必闖，模擬實測 40%，故壓到百分之二量級。
  const impatience = Math.min(0.025, Math.max(0, (waitedSec - 18) * 0.0015)) + hurry * 0.008;
  return roll < impatience ? 'jaywalk' : 'wait';
}

/* ================= 玩家闖紅燈目擊 ================= */

/**
 * 玩家開車/騎車闖紅燈被目擊的機率。沒人看見就不算——GTA 的
 * 通緝來自目擊，不是上帝視角。警察在場必目擊；市民越多越容易
 * 被喊；夜深人少機率低。回傳 0..1，live 用 roll 判定後加星。
 */
export function redLightWitnessChance(
  citizensNear: number,
  policeNear: boolean,
  isNight: boolean,
): number {
  if (policeNear) return 1;
  const base = Math.min(0.85, citizensNear * 0.14);
  return isNight ? base * 0.5 : base;
}

/** 號誌燈台詞（市民等紅燈碎念 / 闖紅燈被罵），live 隨機挑。 */
export const TRAFFIC_LINES = {
  waiting: ['紅燈好久喔', '小綠人快點啦', '這路口每次都等很久', '滑一下手機好了'],
  jaywalkScold: ['喂！紅燈啦！', '不要命喔', '貓城的車很兇欸'],
  honk: ['叭——！', '綠燈了啦！', '睡著了喔？'],
  redLightRunner: ['闖紅燈！我看到了！', '記車牌！', '警察！有人闖紅燈！'],
} as const;
