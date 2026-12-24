/**
 * 演化系統第一版（2026-12-24 使用者問「演化系統？」）。
 *
 * 原則：演化要玩家看得見、摸得到、影響決策，不是後台數字。
 * 本模組是純規則層（零 import，可單檔編譯給 live）：市民基因
 * 跨代遺傳+突變、店家物種淘汰、焗米能力突變分支、流浪貓族群。
 * 選擇壓力來自玩家真行為（常炸/常餵/常闖紅燈/常蹭），不是抽獎：
 * 壓力向量由 live 累積玩家行為後傳入，適應度函數決定誰留後代。
 * 世界內呈現（毛色/體型/帽子/招牌色/新能力效果）由 live 膠水負責。
 *
 * 誠實邊界：市民與店家是真遺傳演化（親代選擇+交叉+突變+淘汰）；
 * 焗米突變是行為分支解鎖（不是遺傳）；流浪貓是族群量+毛色漂移。
 */

/** 確定性 RNG（mulberry32）：同種子同演化史，可重現可測。 */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/* ================= 市民基因 ================= */

/** 市民基因組：行為四軸 + 外觀兩軸，全部 0..1。 */
export interface Genome {
  /** 膽量：高=爆炸/警車邊不逃、敢圍觀；低=一嚇就跑。 */
  bravery: number;
  /** 貪吃：高=排隊買吃的、看到罐頭靠近；低=無所謂。 */
  appetite: number;
  /** 好奇：高=圍觀焗米、跟隨、戴帽子（可見標記）；低=路過。 */
  curiosity: number;
  /** 守法：高=等小綠人、闖紅燈會喊；低=闖紅燈、插隊。 */
  lawfulness: number;
  /** 毛色色相 0..1（衣服/毛色可見）。 */
  coatHue: number;
  /** 體型 0..1（縮放 0.8..1.25 可見）。 */
  size: number;
}

export const GENOME_KEYS = [
  'bravery',
  'appetite',
  'curiosity',
  'lawfulness',
  'coatHue',
  'size',
] as const;

/** 玩家行為累積出的選擇壓力（live 每世代結算後傳入，0..1 正規化）。 */
export interface Pressure {
  /** 常炸：膽小者被嚇走/淘汰，膽大者留下看熱鬧。 */
  danger: number;
  /** 常餵/常買：貪吃+好奇者得到資源繁衍。 */
  food: number;
  /** 常闖紅燈/犯罪：守法者失望離開，不守法者學樣留下。 */
  lawlessness: number;
  /** 常蹭/社交：好奇親人者受青睞。 */
  affection: number;
}

export function randomGenome(rng: () => number): Genome {
  return {
    bravery: rng(),
    appetite: rng(),
    curiosity: rng(),
    lawfulness: rng(),
    coatHue: rng(),
    size: rng(),
  };
}

/**
 * 適應度：壓力決定哪種基因吃香。無壓力時接近中性（1），
 * 有壓力時對應軸被放大——這是選擇，不是隨機漂移。
 */
export function fitness(g: Genome, p: Pressure): number {
  let f = 1;
  f += p.danger * (g.bravery - 0.5) * 1.6; // 炸多了：膽大活、膽小走
  f += p.food * (g.appetite - 0.5) * 1.4; // 餵多了：貪吃得資源
  f += p.food * (g.curiosity - 0.5) * 0.6; // 敢靠近焗米才吃得到
  f += p.lawlessness * (0.5 - g.lawfulness) * 1.5; // 闖紅燈成風：守法者離開
  f += p.affection * (g.curiosity - 0.5) * 1.2; // 常蹭：親人好奇者留下
  f += p.affection * (g.bravery - 0.5) * 0.4;
  return Math.max(0.05, f);
}

/** 交叉+突變：每軸隨機取一親代（或平均），小機率突變跳動。 */
export function breed(a: Genome, b: Genome, rng: () => number, mutationRate = 0.08): Genome {
  const child = {} as Genome;
  for (const k of GENOME_KEYS) {
    let v = rng() < 0.5 ? a[k] : b[k];
    if (rng() < 0.3) v = (a[k] + b[k]) / 2; // 融合遺傳
    if (rng() < mutationRate)
      v += (rng() - 0.5) * 0.45; // 突變
    else v += (rng() - 0.5) * 0.04; // 微漂移
    child[k] = k === 'coatHue' ? ((v % 1) + 1) % 1 : clamp01(v);
  }
  return child;
}

export interface GenerationStats {
  generation: number;
  mean: Genome;
  /** 與上一代均值的差（live 用來播報「膽子變大了」）。 */
  delta: Genome;
  replaced: number;
}

export function meanGenome(pop: readonly Genome[]): Genome {
  const mean = {} as Genome;
  for (const k of GENOME_KEYS) {
    mean[k] = pop.length ? pop.reduce((s, g) => s + g[k], 0) / pop.length : 0.5;
  }
  return mean;
}

/**
 * 推進一代：turnover 比例的市民被新一代取代（不是一幀全變）。
 * 親代以適應度加權抽選；被取代者優先挑適應度低的（淘汰）。
 */
export function nextGeneration(
  pop: readonly Genome[],
  pressure: Pressure,
  rng: () => number,
  turnover = 0.25,
): { pop: Genome[]; stats: Omit<GenerationStats, 'generation'> } {
  const before = meanGenome(pop);
  const fits = pop.map((g) => fitness(g, pressure));
  const totalFit = fits.reduce((s, f) => s + f, 0);
  const pickParent = (): Genome => {
    let r = rng() * totalFit;
    for (let i = 0; i < pop.length; i++) {
      r -= fits[i] ?? 0;
      if (r <= 0) return pop[i] ?? randomGenome(rng);
    }
    return pop[pop.length - 1] ?? randomGenome(rng);
  };
  // 淘汰名單：適應度最低的 turnover 比例（加一點隨機，不全滅絕某血統）
  const order = pop
    .map((_, i) => i)
    .sort((x, y) => (fits[x] ?? 0) + rng() * 0.25 - ((fits[y] ?? 0) + rng() * 0.25));
  const replacedCount = Math.max(1, Math.round(pop.length * turnover));
  const replacedIdx = new Set(order.slice(0, replacedCount));
  const next = pop.map((g, i) => (replacedIdx.has(i) ? breed(pickParent(), pickParent(), rng) : g));
  const after = meanGenome(next);
  const delta = {} as Genome;
  for (const k of GENOME_KEYS) delta[k] = after[k] - before[k];
  return { pop: next, stats: { mean: after, delta, replaced: replacedCount } };
}

/* ================= 店家物種演化 ================= */

/** 店家賣的東西（物種）：招牌色與市民需求對應。 */
export type ShopKind = 'can' | 'snack' | 'toy' | 'drink' | 'flower';
export const SHOP_KINDS: readonly ShopKind[] = ['can', 'snack', 'toy', 'drink', 'flower'];

export interface ShopGene {
  kind: ShopKind;
  /** 價格（罐蓋），演化會往市民願付的方向漂。 */
  price: number;
  /** 招牌吸引力 0..1（招牌亮度/大小可見）。 */
  appeal: number;
  /** 本世代銷量（live 累積：市民排隊+玩家購買）。 */
  sales: number;
}

/** 市民需求：由族群基因均值推導（貪吃→罐頭/小吃，好奇→玩具，膽大→飲料）。 */
export function shopDemand(mean: Genome): Record<ShopKind, number> {
  return {
    can: 0.4 + mean.appetite * 1.2,
    snack: 0.3 + mean.appetite * 0.9,
    toy: 0.2 + mean.curiosity * 1.1,
    drink: 0.3 + mean.bravery * 0.7,
    flower: 0.15 + mean.lawfulness * 0.6,
  };
}

/**
 * 店家演化：銷量差的店改行（突變 kind）或調價；銷量好的店
 * 招牌變亮、價格微漲。玩家常買哪種，那種就擴散（模仿成功者）。
 */
export function evolveShops(
  shops: readonly ShopGene[],
  demand: Record<ShopKind, number>,
  rng: () => number,
): { shops: ShopGene[]; changed: number } {
  if (!shops.length) return { shops: [], changed: 0 };
  const avgSales = shops.reduce((s, sh) => s + sh.sales, 0) / shops.length;
  const best = shops.reduce((m, sh) => (sh.sales > m.sales ? sh : m)); // shops 非空已守衛
  let changed = 0;
  const next = shops.map((sh) => {
    const out: ShopGene = { ...sh, sales: 0 };
    const demandFit = demand[sh.kind];
    if (sh.sales >= avgSales && sh.sales > 0) {
      // 成功者：招牌更亮，價格試探上漲
      out.appeal = clamp01(sh.appeal + 0.08);
      out.price = Math.min(30, sh.price + (rng() < 0.5 ? 1 : 0));
    } else if (rng() < 0.45) {
      // 失敗者改行：模仿最成功物種，或轉向需求最高的物種
      const topDemand = (Object.entries(demand) as [ShopKind, number][]).reduce((m, en) =>
        en[1] > m[1] ? en : m,
      )[0];
      const target = rng() < 0.3 ? best.kind : topDemand; // 模仿率壓低,避免兩代全城單一物種
      if (target !== sh.kind) {
        out.kind = target;
        out.price = Math.max(2, Math.round(sh.price * (0.7 + rng() * 0.5)));
        out.appeal = clamp01(0.35 + rng() * 0.3);
        changed++;
      } else {
        out.price = Math.max(2, sh.price - 1); // 不改行就降價求生
        if (out.price !== sh.price) changed++;
      }
    } else if (demandFit < 0.45) {
      out.price = Math.max(2, sh.price - 1);
      if (out.price !== sh.price) changed++;
    }
    return out;
  });
  return { shops: next, changed };
}

/* ================= 焗米能力突變（行為分支） ================= */

export type JumiMutation = 'blast' | 'dash' | 'voice' | 'purr';

export interface BehaviorCounters {
  blasts: number;
  dashes: number;
  meows: number;
  rubs: number;
  feeds: number;
  redLights: number;
  drives: number;
}

export const MUTATION_INFO: Record<JumiMutation, { name: string; desc: string }> = {
  blast: { name: '爪痕爆破', desc: '爆炸半徑變大，爪痕留在地上更久' },
  dash: { name: '橘色閃電', desc: '衝刺更快，尾巴拖出橘色殘影' },
  voice: { name: '市長廣播', desc: '叫聲傳更遠，市民聽到會聚過來' },
  purr: { name: '呼嚕光環', desc: '身邊市民心情變好、願意跟隨' },
};

/**
 * 玩家行為決定突變分支：哪種行為壓倒性多，就往那邊演化。
 * 已有的突變不重複；門檻未到回 null（不亂送）。
 */
export function jumiMutationFor(
  c: BehaviorCounters,
  owned: readonly JumiMutation[],
  threshold = 12,
): JumiMutation | null {
  const scores: [JumiMutation, number][] = [
    ['blast', c.blasts],
    ['dash', c.dashes * 1.2],
    ['voice', c.meows * 1.5],
    ['purr', c.rubs + c.feeds],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  const [kind, score] = scores[0] ?? ['blast', 0];
  if (score < threshold || owned.includes(kind)) {
    // 第一名已擁有時看第二名是否也過門檻
    const second = scores.find(([k, s]) => s >= threshold && !owned.includes(k));
    return second ? second[0] : null;
  }
  return kind;
}

/* ================= 城市生態：流浪貓族群 ================= */

export interface EcologyState {
  /** 流浪貓數量（可見：窩邊/公園的貓）。 */
  cats: number;
  /** 貓毛色色相均值（往食物來源的毛色漂移）。 */
  catHue: number;
  /** 樹木茂盛度 0..1（樹冠大小/顏色可見）。 */
  greenery: number;
}

/**
 * 生態一步（每世代）：餵食多→貓變多；常炸→貓躲起來、樹受損；
 * 安靜社交→綠意恢復。族群量有上下限，不爆炸不滅絕。
 */
export function ecologyStep(state: EcologyState, p: Pressure, rng: () => number): EcologyState {
  const catTarget = 14 + p.food * 14 + p.affection * 6 - p.danger * 10;
  const cats = Math.round(Math.min(30, Math.max(6, state.cats + (catTarget - state.cats) * 0.4)));
  const greenery = clamp01(
    state.greenery + (1 - p.danger) * 0.05 - p.danger * 0.12 + (rng() - 0.5) * 0.02,
  );
  const catHue = (((state.catHue + (p.food - 0.3) * 0.02 + (rng() - 0.5) * 0.015) % 1) + 1) % 1;
  return { cats, catHue, greenery };
}

/** 世代播報台詞：依變化最大的軸挑一句（live 用市民泡泡喊）。 */
export function generationLine(delta: Genome): string {
  const axes: [keyof Genome, string, string][] = [
    ['bravery', '新一代市民膽子變大了，爆炸都不跑！', '最近市民變膽小了，看到貓就躲…'],
    ['appetite', '這代市民超貪吃，攤位排爆了！', '市民胃口變小了，攤位好冷清'],
    ['curiosity', '年輕市民好奇心爆棚，整天圍著焗米！', '市民變冷漠了，不太理貓了'],
    ['lawfulness', '守法市民變多了，紅燈都乖乖等', '闖紅燈的市民變多了…學誰的？'],
  ];
  let best: [keyof Genome, string, string] = axes[0] ?? ['bravery', '', ''];
  for (const a of axes) if (Math.abs(delta[a[0]]) > Math.abs(delta[best[0]])) best = a;
  if (Math.abs(delta[best[0]]) < 0.008) return '城市慢慢變，市民還是老樣子';
  return delta[best[0]] > 0 ? best[1] : best[2];
}
