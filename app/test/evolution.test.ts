import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32,
  randomGenome,
  fitness,
  breed,
  nextGeneration,
  meanGenome,
  evolveShops,
  shopDemand,
  jumiMutationFor,
  ecologyStep,
  generationLine,
  type Genome,
  type Pressure,
  type ShopGene,
} from '../src/systems/evolution.js';

const NO_PRESSURE: Pressure = { danger: 0, food: 0, lawlessness: 0, affection: 0 };
const makePop = (n: number, seed: number): Genome[] => {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, () => randomGenome(rng));
};
const runGens = (pop: Genome[], p: Pressure, gens: number, seed: number): Genome[] => {
  const rng = mulberry32(seed);
  let cur = pop;
  for (let i = 0; i < gens; i++) cur = nextGeneration(cur, p, rng).pop;
  return cur;
};

void test('可重現：同種子同壓力，演化史完全相同', () => {
  const p: Pressure = { danger: 0.8, food: 0.2, lawlessness: 0, affection: 0 };
  const a = runGens(makePop(60, 7), p, 6, 99);
  const b = runGens(makePop(60, 7), p, 6, 99);
  assert.deepEqual(meanGenome(a), meanGenome(b));
});

void test('選擇不是漂移：常炸→膽量均值顯著上升，對照組不動', () => {
  const start = makePop(120, 3);
  const danger: Pressure = { danger: 1, food: 0, lawlessness: 0, affection: 0 };
  const evolved = runGens(start, danger, 10, 5);
  const control = runGens(start, NO_PRESSURE, 10, 5);
  const dBravery = meanGenome(evolved).bravery - meanGenome(start).bravery;
  const cBravery = Math.abs(meanGenome(control).bravery - meanGenome(start).bravery);
  assert.ok(dBravery > 0.12, `膽量應上升，實際 ${String(dBravery)}`);
  assert.ok(cBravery < dBravery / 2, `對照組漂移應遠小於選擇，實際 ${String(cBravery)}`);
});

void test('常餵→貪吃上升；常闖紅燈→守法下降', () => {
  const start = makePop(120, 11);
  const fed = runGens(start, { danger: 0, food: 1, lawlessness: 0, affection: 0 }, 10, 6);
  assert.ok(meanGenome(fed).appetite - meanGenome(start).appetite > 0.1);
  const lawless = runGens(start, { danger: 0, food: 0, lawlessness: 1, affection: 0 }, 10, 6);
  assert.ok(meanGenome(start).lawfulness - meanGenome(lawless).lawfulness > 0.1);
});

void test('遺傳：子代接近親代，突變有界，基因不超 0..1', () => {
  const rng = mulberry32(21);
  const a = randomGenome(rng);
  const b = randomGenome(rng);
  for (let i = 0; i < 200; i++) {
    const child = breed(a, b, rng);
    for (const k of Object.keys(child) as (keyof Genome)[]) {
      assert.ok(child[k] >= 0 && child[k] <= 1, `${k}=${String(child[k])}`);
    }
  }
  const noMut = breed(a, b, mulberry32(1), 0);
  assert.ok(Math.abs(noMut.bravery - a.bravery) < 0.55);
});

void test('適應度：壓力下對應基因吃香，無壓力中性', () => {
  const brave: Genome = {
    bravery: 0.95,
    appetite: 0.5,
    curiosity: 0.5,
    lawfulness: 0.5,
    coatHue: 0,
    size: 0.5,
  };
  const timid: Genome = { ...brave, bravery: 0.05 };
  const danger: Pressure = { danger: 1, food: 0, lawlessness: 0, affection: 0 };
  assert.ok(fitness(brave, danger) > fitness(timid, danger) + 0.8);
  assert.ok(Math.abs(fitness(brave, NO_PRESSURE) - 1) < 1e-9);
});

void test('一代只換 turnover 比例，不一幀全變', () => {
  const pop = makePop(100, 4);
  const { pop: next, stats } = nextGeneration(pop, NO_PRESSURE, mulberry32(8), 0.25);
  assert.equal(stats.replaced, 25);
  const unchanged = next.filter((g, i) => g === pop[i]).length;
  assert.equal(unchanged, 75);
});

void test('店家演化：賣不掉的改行或降價，成功物種擴散', () => {
  const rng = mulberry32(13);
  let shops: ShopGene[] = [
    ...Array.from({ length: 6 }, (): ShopGene => ({
      kind: 'flower',
      price: 12,
      appeal: 0.4,
      sales: 0,
    })),
    ...Array.from({ length: 2 }, (): ShopGene => ({
      kind: 'can',
      price: 8,
      appeal: 0.6,
      sales: 40,
    })),
  ];
  const demand = shopDemand({
    bravery: 0.5,
    appetite: 0.9,
    curiosity: 0.5,
    lawfulness: 0.2,
    coatHue: 0,
    size: 0.5,
  });
  for (let gen = 0; gen < 5; gen++) {
    shops = evolveShops(shops, demand, rng).shops;
    // 模擬銷量：需求高的物種賣得多
    shops = shops.map((sh) => ({ ...sh, sales: Math.round(demand[sh.kind] * 20) }));
  }
  const flowers = shops.filter((sh) => sh.kind === 'flower').length;
  const cans = shops.filter((sh) => sh.kind === 'can').length;
  assert.ok(flowers < 6, `花店應被淘汰，剩 ${String(flowers)}`);
  assert.ok(cans > 2, `罐頭店應擴散，現 ${String(cans)}`);
  assert.ok(shops.every((sh) => sh.price >= 2 && sh.price <= 30));
});

void test('焗米突變：行為決定分支，門檻未到不送，不重複', () => {
  const base = { blasts: 0, dashes: 0, meows: 0, rubs: 0, feeds: 0, redLights: 0, drives: 0 };
  assert.equal(jumiMutationFor({ ...base, blasts: 5 }, []), null);
  assert.equal(jumiMutationFor({ ...base, blasts: 30, rubs: 2 }, []), 'blast');
  assert.equal(jumiMutationFor({ ...base, rubs: 20, feeds: 10 }, []), 'purr');
  assert.equal(jumiMutationFor({ ...base, blasts: 30, meows: 20 }, ['blast']), 'voice');
});

void test('生態：餵食貓變多、常炸貓變少樹受損，有上下限', () => {
  const start = { cats: 18, catHue: 0.08, greenery: 0.7 };
  let fed = start;
  let bombed = start;
  const rng = mulberry32(2);
  for (let i = 0; i < 6; i++) {
    fed = ecologyStep(fed, { danger: 0, food: 1, lawlessness: 0, affection: 0.5 }, rng);
    bombed = ecologyStep(bombed, { danger: 1, food: 0, lawlessness: 0, affection: 0 }, rng);
  }
  assert.ok(fed.cats > start.cats, `餵食後貓 ${String(fed.cats)}`);
  assert.ok(bombed.cats < start.cats, `常炸後貓 ${String(bombed.cats)}`);
  assert.ok(bombed.greenery < start.greenery);
  assert.ok(fed.cats <= 30 && bombed.cats >= 6);
});

void test('世代播報：依變化最大軸說話', () => {
  const delta: Genome = {
    bravery: 0.05,
    appetite: 0.001,
    curiosity: 0,
    lawfulness: -0.002,
    coatHue: 0,
    size: 0,
  };
  assert.match(generationLine(delta), /膽子變大/);
  assert.match(generationLine({ ...delta, bravery: 0.001 }), /老樣子/);
});
