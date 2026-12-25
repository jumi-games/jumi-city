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

/**
 * 多階段事件（2026-12-25 每日場，GTA-BENCHMARK 明確缺口：
 * 「事件只有到場一步，沒有多階段玩法」）。
 *
 * 到場不再直接完成：每種事件拆成三段身體玩法，目標點在現場周圍
 * 形成小迴路，玩家要用貓的身體跑位——叼貨來回、衝過鼓陣、逐攤
 * 巡場、繞廟三圈。段與段之間主持市民喊下一段台詞（diegetic，
 * 不跳 HUD 字牆）。原則不變：邀請不是懲罰——每段完成立即給該段
 * 獎勵，中途離開/過期保留已拿到的，零扣分；全段完成另有完賽
 * 加碼，誘因是「想做完」不是「怕被罰」。
 */

export type EventStageMode = 'dwell' | 'dash';

export interface EventStageDef {
  /** 動詞（互動提示/結算用）：叼/衝/蹭/拜/找。 */
  verb: string;
  /** 主持市民喊的這段指示。 */
  prompt: string;
  /** 這段完成時主持市民的反應。 */
  doneLine: string;
  mode: EventStageMode;
  /** 目標點相對事件現場的偏移（世界單位）。 */
  dx: number;
  dz: number;
  /** 判定半徑。 */
  radius: number;
  /** dwell 模式需停留秒數；dash 模式忽略。 */
  dwellSec: number;
  /** dash 模式需達到的速度（世界單位/秒）；貓全速 11，門檻 9=推滿全力衝。 */
  dashSpeed: number;
  /** 這段獎勵罐蓋。 */
  caps: number;
  /** 這段幸福變化。 */
  happiness: number;
}

/** 全段完成完賽加碼罐蓋（部分完成不給，但不倒扣）。 */
export const EVENT_FINISH_BONUS_CAPS = 4;
/** 開始做之後的總時限（秒）；邀請 ttl 只管「來不來」，開做另計。 */
export const EVENT_RUN_BUDGET_SEC = 170;
/** 離現場超過此距離且持續 EVENT_ABANDON_SEC 秒視為放棄（保留部分獎勵）。 */
export const EVENT_ABANDON_DIST = 95;
export const EVENT_ABANDON_SEC = 20;
/** dash 段慢速停留此秒數也算完成（防軟鎖，衝刺仍快得多）。 */
export const EVENT_DASH_MERCY_SEC = 4;

const dwell = (
  verb: string,
  prompt: string,
  doneLine: string,
  dx: number,
  dz: number,
  caps: number,
  happiness: number,
  dwellSec = 1.4,
  radius = 7,
): EventStageDef => ({
  verb,
  prompt,
  doneLine,
  mode: 'dwell',
  dx,
  dz,
  radius,
  dwellSec,
  dashSpeed: 0,
  caps,
  happiness,
});

const dash = (
  verb: string,
  prompt: string,
  doneLine: string,
  dx: number,
  dz: number,
  caps: number,
  happiness: number,
  dashSpeed = 9,
  radius = 8,
): EventStageDef => ({
  verb,
  prompt,
  doneLine,
  mode: 'dash',
  dx,
  dz,
  radius,
  dwellSec: 0,
  dashSpeed,
  caps,
  happiness,
});

export const EVENT_STAGES: Readonly<Record<CityEventKind, readonly EventStageDef[]>> = {
  'delivery-help': [
    dwell('叼', '先叼這箱罐頭去攤位！', '第一箱到！', 14, 6, 3, 1),
    dwell('叼', '再一箱，叼去另一邊的攤！', '第二箱也到！', -13, 10, 3, 0),
    dash('衝', '最後一箱用衝的送過去！', '卸貨完工，俐落！', 4, -15, 4, 1),
  ],
  festival: [
    dash('衝', '衝過鼓陣開鑼！', '鑼響了！', 12, 0, 4, 2),
    dwell('蹭', '去蹭蹭舞獅討吉利！', '舞獅跟焗米玩起來了！', -11, 9, 4, 2),
    dash('衝', '繞夜市衝一圈帶人潮！', '人潮都跟著焗米跑！', 0, -16, 4, 1),
  ],
  'citizen-help': [
    dwell('找', '先聞聞這邊有沒有味道！', '有線索了！', 10, -8, 2, 1),
    dwell('找', '味道往那邊去了，跟上！', '越來越近了！', -12, -4, 3, 1),
    dwell('叼', '找到了！叼回來給我！', '就是這個！謝謝市長！', 2, 13, 3, 1),
  ],
  'market-rush': [
    dwell('巡', '先巡東邊攤位，別讓人插隊！', '東邊秩序良好！', 15, 4, 3, 1),
    dwell('巡', '再巡西邊，人最多的那攤！', '西邊也穩住了！', -15, 6, 3, 1),
    dash('衝', '特價開搶了，衝去坐鎮中央！', '市長坐鎮，沒出亂子！', 0, -13, 4, 1),
  ],
  'shrine-birthday': [
    dwell('拜', '先在廟前拜一拜！', '土地公笑瞇瞇的', 6, 8, 2, 2),
    dash('繞', '繞廟衝一圈討平安！', '平安圈繞完了！', -12, -6, 3, 2),
    dwell('吃', '來吃平安餅，蹭蹭土地公！', '平安餅好香！', 10, -10, 3, 2),
  ],
};

export function eventStages(kind: CityEventKind): readonly EventStageDef[] {
  return EVENT_STAGES[kind];
}

export type EventRunStatus = 'active' | 'done' | 'expired' | 'abandoned';

export interface EventRun {
  kind: CityEventKind;
  stageIdx: number;
  /** 目前段已停留秒數（dwell 模式）。 */
  dwell: number;
  elapsed: number;
  awayT: number;
  capsEarned: number;
  happinessEarned: number;
  status: EventRunStatus;
}

export function createEventRun(kind: CityEventKind): EventRun {
  return {
    kind,
    stageIdx: 0,
    dwell: 0,
    elapsed: 0,
    awayT: 0,
    capsEarned: 0,
    happinessEarned: 0,
    status: 'active',
  };
}

export interface EventRunInput {
  /** 玩家到目前段目標點的距離。 */
  distToTarget: number;
  /** 玩家到事件現場的距離（放棄判定）。 */
  distToSpot: number;
  /** 玩家速度（世界單位/秒）。 */
  speed: number;
  dt: number;
}

export type EventRunFired = 'stage-done' | 'done' | 'expired' | 'abandoned' | 'need-dash' | null;

export interface EventRunStep {
  run: EventRun;
  fired: EventRunFired;
  /** 本步應發放的罐蓋（永遠 >= 0，邀請不懲罰）。 */
  capsDelta: number;
  happinessDelta: number;
  /** 剛完成的那段（stage-done/done 時），給主持市民台詞用。 */
  finishedStage: EventStageDef | null;
}

/**
 * 推進一段事件。純函數：不改輸入 run，回傳新 run。
 * 離開目標圈 dwell 快速衰減而非歸零——貓被人群擠出去不該重來。
 */
export function advanceEventRun(run: EventRun, input: EventRunInput): EventRunStep {
  const idle: EventRunStep = {
    run,
    fired: null,
    capsDelta: 0,
    happinessDelta: 0,
    finishedStage: null,
  };
  if (run.status !== 'active' || input.dt <= 0) return idle;
  const stages = EVENT_STAGES[run.kind];
  const stage = stages[run.stageIdx];
  if (!stage) return idle;

  const next: EventRun = { ...run, elapsed: run.elapsed + input.dt };

  // 放棄判定：遠離現場太久就散場，保留已拿獎勵。
  next.awayT = input.distToSpot > EVENT_ABANDON_DIST ? run.awayT + input.dt : 0;
  if (next.awayT >= EVENT_ABANDON_SEC) {
    next.status = 'abandoned';
    return { ...idle, run: next, fired: 'abandoned' };
  }
  if (next.elapsed >= EVENT_RUN_BUDGET_SEC) {
    next.status = 'expired';
    return { ...idle, run: next, fired: 'expired' };
  }

  const inside = input.distToTarget <= stage.radius;
  let stageDone = false;
  if (stage.mode === 'dash') {
    if (inside && input.speed >= stage.dashSpeed) stageDone = true;
    else if (inside) {
      // 慈悲後備:慢速穿過停留夠久也算完成,慢走玩家不軟鎖;
      // need-dash 提示讓主持市民催他全力衝,衝的完成得快得多。
      next.dwell = run.dwell + input.dt;
      if (next.dwell >= EVENT_DASH_MERCY_SEC) stageDone = true;
      else return { ...idle, run: next, fired: 'need-dash' };
    } else {
      next.dwell = Math.max(0, run.dwell - input.dt * 2);
    }
  } else if (inside) {
    next.dwell = run.dwell + input.dt;
    if (next.dwell >= stage.dwellSec) stageDone = true;
  } else {
    next.dwell = Math.max(0, run.dwell - input.dt * 2);
  }
  if (!stageDone) return { ...idle, run: next };

  const isLast = run.stageIdx >= stages.length - 1;
  const capsDelta = stage.caps + (isLast ? EVENT_FINISH_BONUS_CAPS : 0);
  next.capsEarned = run.capsEarned + capsDelta;
  next.happinessEarned = run.happinessEarned + stage.happiness;
  next.dwell = 0;
  next.stageIdx = run.stageIdx + 1;
  if (isLast) next.status = 'done';
  return {
    run: next,
    fired: isLast ? 'done' : 'stage-done',
    capsDelta,
    happinessDelta: stage.happiness,
    finishedStage: stage,
  };
}
