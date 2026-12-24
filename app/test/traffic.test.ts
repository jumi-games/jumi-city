import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  signalAt,
  cycleLength,
  secondsUntilGreen,
  vehicleDecision,
  queueDischargeDelay,
  honkChance,
  pedDecision,
  redLightWitnessChance,
} from '../src/systems/traffic.js';

void test('號誌：任一時刻最多一個軸非紅燈，全紅間隔存在', () => {
  for (const kind of ['avenue', 'secondary'] as const) {
    const cycle = cycleLength(kind);
    let sawAllRed = false;
    for (let t = 0; t < cycle * 3; t += 0.25) {
      const s = signalAt(kind, 3, 5, t);
      assert.ok(!(s.ns !== 'red' && s.ew !== 'red'), '雙軸同時放行 t=' + String(t));
      if (s.ns === 'red' && s.ew === 'red') sawAllRed = true;
      // 行人 walk 時平行車流必綠，垂直車流必紅
      if (s.pedNs === 'walk') assert.equal(s.ns, 'green');
      if (s.pedEw === 'walk') assert.equal(s.ew, 'green');
    }
    assert.ok(sawAllRed, '應有全紅清路口間隔');
  }
});

void test('號誌：巷弄無號誌雙向綠；不同路口時相錯開', () => {
  const alley = signalAt('alley', 1, 1, 100);
  assert.equal(alley.ns, 'green');
  assert.equal(alley.ew, 'green');
  const phases = new Set<number>();
  for (let i = 0; i < 12; i++) phases.add(Math.round(signalAt('avenue', i, i * 2, 0).phaseT));
  assert.ok(phases.size >= 8, '時相應分散，實際 ' + String(phases.size) + ' 種');
});

void test('secondsUntilGreen：綠燈回 0，紅燈回正數且不超過週期', () => {
  for (let t = 0; t < 200; t += 1.7) {
    for (const axis of ['ns', 'ew'] as const) {
      const wait = secondsUntilGreen('avenue', 2, 7, t, axis);
      const sig = signalAt('avenue', 2, 7, t);
      if (sig[axis] === 'green') assert.equal(wait, 0);
      else assert.ok(wait > 0 && wait <= cycleLength('avenue'));
    }
  }
});

void test('車輛：紅燈停線、黃燈兩難區、行人優先、前車優先', () => {
  const base = { distToStopLine: 20, speed: 12, gapAhead: Infinity };
  assert.equal(vehicleDecision({ ...base, signal: 'green' }), 'go');
  assert.equal(vehicleDecision({ ...base, signal: 'red', distToStopLine: 0.2, speed: 0 }), 'stop');
  assert.equal(vehicleDecision({ ...base, signal: 'red', distToStopLine: 30, speed: 8 }), 'creep');
  // 黃燈：遠+慢煞得住；近+快煞不住就過；已進路口直接過
  assert.equal(
    vehicleDecision({ ...base, signal: 'yellow', distToStopLine: 40, speed: 8 }),
    'brake',
  );
  assert.equal(vehicleDecision({ ...base, signal: 'yellow', distToStopLine: 4, speed: 20 }), 'go');
  assert.equal(vehicleDecision({ ...base, signal: 'yellow', distToStopLine: -2, speed: 20 }), 'go');
  // 行人在斑馬線：綠燈也停
  assert.equal(
    vehicleDecision({ ...base, signal: 'green', distToStopLine: 8, pedOnCrosswalk: true }),
    'brake',
  );
  // 前車太近壓過一切
  assert.equal(vehicleDecision({ ...base, signal: 'green', gapAhead: 2 }), 'brake');
  assert.equal(vehicleDecision({ ...base, signal: 'green', gapAhead: 2, speed: 0 }), 'stop');
  // 無號誌橫向有車：讓行
  assert.equal(
    vehicleDecision({ ...base, signal: 'green', distToStopLine: 6, crossTraffic: true }),
    'brake',
  );
});

void test('排隊放行：延遲遞增、時距收斂；喇叭只在該叭時', () => {
  const delays = [0, 1, 2, 3, 4, 5].map(queueDischargeDelay);
  for (let i = 1; i < delays.length; i++) assert.ok((delays[i] ?? 0) > (delays[i - 1] ?? 0));
  assert.ok((delays[5] ?? 0) - (delays[4] ?? 0) <= 1.15, '尾段車頭時距應收斂');
  assert.equal(honkChance(1, false, false), 0);
  assert.ok(honkChance(4, true, true) > 0.3);
  assert.equal(honkChance(4, true, false), 0);
});

void test('行人：小綠人走、閃爍看時間、紅燈等久會闖、有車不敢', () => {
  const base = {
    onCrosswalk: false,
    secondsToCross: 4,
    nearestCarEta: Infinity,
    waitedSec: 0,
    hurry: 0,
    roll: 0.99,
  };
  assert.equal(pedDecision({ ...base, ped: 'walk' }), 'cross');
  assert.equal(pedDecision({ ...base, ped: 'flashing' }), 'hurry');
  assert.equal(pedDecision({ ...base, ped: 'flashing', secondsToCross: 9 }), 'wait');
  assert.equal(pedDecision({ ...base, ped: 'dontWalk' }), 'wait');
  // 等 40 秒 + roll 低 → 闖
  assert.equal(pedDecision({ ...base, ped: 'dontWalk', waitedSec: 40, roll: 0.01 }), 'jaywalk');
  // 有車逼近：等再久也不闖
  assert.equal(
    pedDecision({ ...base, ped: 'dontWalk', waitedSec: 60, roll: 0, nearestCarEta: 3 }),
    'wait',
  );
  // 已在路上變紅燈：趕快過；車貼臉且還很遠才退
  assert.equal(pedDecision({ ...base, ped: 'dontWalk', onCrosswalk: true }), 'hurry');
  assert.equal(
    pedDecision({
      ...base,
      ped: 'dontWalk',
      onCrosswalk: true,
      nearestCarEta: 0.8,
      secondsToCross: 3,
    }),
    'retreat',
  );
});

void test('闖紅燈目擊：警察必目擊、沒人看見不算、夜間減半', () => {
  assert.equal(redLightWitnessChance(0, true, false), 1);
  assert.equal(redLightWitnessChance(0, false, false), 0);
  assert.ok(redLightWitnessChance(3, false, false) > redLightWitnessChance(3, false, true));
  assert.ok(redLightWitnessChance(50, false, false) <= 0.85);
});
