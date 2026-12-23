import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, Position, Velocity } from '../src/ecs/world.js';
import {
  addCaps,
  boostedDistricts,
  crateCount,
  createEconomy,
  derivePopulation,
  derivePrice,
  refreshDerived,
  resetEconomy,
  rubbleCut,
  tickEconomy,
  tryBoostDistrict,
  type EconomyState,
} from '../src/systems/economy.js';
import { phaseAtHour, decideAction, tickNeeds } from '../src/systems/citizens.js';
import { tickCrisis, minWorkersToContain, crisisLevel } from '../src/systems/crisis.js';
import { scanDiscoveries, explorationRatio } from '../src/systems/explore.js';
import { stepMovement, stepCharge, blastMultiplier, PLAYER } from '../src/systems/player.js';
import { formatHud } from '../src/ui/hud.js';
import {
  N,
  P,
  HALF,
  cellX,
  cellZ,
  roadCoord,
  DIST,
  hash2,
  districtAt,
  reserved,
  CENTERS,
  roadClass,
  ROAD,
  faceDist,
  type LandDistrictKey,
} from '../src/world/world.js';

void test('ecs query/add/remove', () => {
  const w = createWorld();
  const a = w.addEntity({ position: Position(1, 2), velocity: Velocity() });
  w.addEntity({ position: Position(3, 4) });
  assert.equal(w.query('position', 'velocity').length, 1);
  assert.equal(w.requireComponent(a, 'position').x, 1);
  w.removeEntity(a);
  assert.equal(w.query('position').length, 1);
  let ran = 0;
  w.addSystem(() => {
    ran++;
  });
  w.step(0.016);
  assert.equal(ran, 1);
});

void test('economy: live defaults, derived price/population, caps floor', () => {
  const e = createEconomy();
  assert.equal(e.happiness, 72);
  assert.equal(e.stock, 60);
  assert.equal(e.caps, 40);
  assert.equal(createEconomy(-5).caps, 0);
  assert.equal(createEconomy(41.9).caps, 41);
  assert.equal(derivePrice(60), 11);
  assert.equal(derivePrice(0), 19);
  assert.equal(derivePrice(200), 4);
  assert.equal(derivePopulation(72), 277);
  assert.equal(derivePopulation(50), 274);
  assert.equal(derivePopulation(0), 268);
  refreshDerived(e);
  assert.equal(e.price, 11);
  assert.equal(e.population, 277);
  assert.equal(addCaps(e, -999), 0);
  assert.equal(crateCount(60, 90), 54);
  assert.equal(crateCount(150, 90), 90);
  assert.equal(rubbleCut(0), 1);
  assert.ok(Math.abs(rubbleCut(10) - 0.55) < 1e-9);
  assert.equal(rubbleCut(100), 0.25);
});

void test('economy: tick gating, 0.5s step, production/consumption/happiness', () => {
  const e = createEconomy();
  e.boost.market = 5;
  assert.deepEqual(tickEconomy(e, 1, { running: false }), { stepped: false, capsEarned: 0 });
  assert.equal(e.stock, 60);
  assert.equal(e.boost.market, 5); // 未開班連 boost 都不衰減（live 行為）
  e.boost.market = 0;
  assert.equal(tickEconomy(e, 0.4, { running: true }).stepped, false);
  assert.equal(tickEconomy(e, 0.1, { running: true }).stepped, true);
  // step=0.5：生產 (2.1+1.5)*0.5=1.8，消費 3.3*0.5=1.65，健康庫存幸福 +0.16
  assert.ok(Math.abs(e.stock - 60.15) < 1e-9);
  assert.ok(Math.abs(e.produced - 1.8) < 1e-9);
  assert.ok(Math.abs(e.consumed - 1.65) < 1e-9);
  assert.ok(Math.abs(e.happiness - 72.16) < 1e-9);
  const poor = createEconomy();
  poor.stock = 10;
  tickEconomy(poor, 1, { running: true });
  assert.ok(Math.abs(poor.stock - 10.3) < 1e-9);
  assert.ok(Math.abs(poor.happiness - 70.9) < 1e-9); // 缺貨 -1.1/s
});

void test('economy: export surplus converts to caps, boost costs and doubles', () => {
  const e = createEconomy();
  e.stock = 100;
  const r = tickEconomy(e, 2, { running: true });
  assert.equal(r.capsEarned, 4);
  assert.equal(e.caps, 44);
  assert.equal(e.exported, 6);
  assert.ok(Math.abs(e.stock - 94.2) < 1e-9);
  const broke = createEconomy(7);
  assert.equal(tryBoostDistrict(broke, 'market').ok, false);
  assert.equal(broke.caps, 7);
  assert.equal(broke.boost.market, 0);
  assert.equal(tryBoostDistrict(e, 'market').ok, true);
  assert.equal(e.caps, 36);
  assert.equal(e.boost.market, 20);
  assert.deepEqual(boostedDistricts(e), ['market']);
  const before = e.produced;
  tickEconomy(e, 0.5, { running: true });
  // boost 先衰減 0.5 仍生效：生產 (2.1*2+1.5)*0.5=2.85
  assert.ok(Math.abs(e.produced - before - 2.85) < 1e-9);
  assert.equal(e.boost.market, 19.5);
});

void test('economy: rubble cuts production, reset keeps caps wallet', () => {
  const e = createEconomy();
  tickEconomy(e, 1, { running: true, destroyedByDistrict: { market: 100, port: 100 } });
  assert.ok(Math.abs(e.produced - 0.9) < 1e-9); // (2.1+1.5)*0.25*1
  e.caps = 33;
  e.happiness = 10;
  e.stock = 5;
  e.exported = 12;
  resetEconomy(e);
  assert.equal(e.caps, 33);
  assert.equal(e.happiness, 72);
  assert.equal(e.stock, 60);
  assert.equal(e.exported, 0);
  assert.deepEqual(e.boost, { market: 0, night: 0, port: 0 });
});

void test('economy: parity with pre-move live tick over a scripted shift', () => {
  // Oracle = 搬移前 city3d/index.html 內嵌 tickEconomy 的逐行公式。
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  const oracle = {
    happiness: 72,
    stock: 60,
    caps: 40,
    produced: 0,
    consumed: 0,
    exported: 0,
    boost: { market: 0, night: 0, port: 0 },
    exportAcc: 0,
    econT: 0,
  };
  const byDistrict: Record<string, number> = { market: 3, port: 20 };
  const oracleTick = (dt: number): void => {
    for (const k of Object.keys(oracle.boost) as (keyof typeof oracle.boost)[]) {
      oracle.boost[k] = Math.max(0, oracle.boost[k] - dt);
    }
    oracle.econT += dt;
    if (oracle.econT < 0.5) return;
    const step = oracle.econT;
    oracle.econT = 0;
    const rubble = (k: string): number => clamp(1 - (byDistrict[k] ?? 0) * 0.045, 0.25, 1);
    const prodRate =
      2.1 * (oracle.boost.market > 0 ? 2 : 1) * rubble('market') +
      1.5 * (oracle.boost.port > 0 ? 2 : 1) * rubble('port');
    const consRate = 3.3 * (oracle.boost.night > 0 ? 1.35 : 1);
    const produced = prodRate * step;
    oracle.stock = clamp(oracle.stock + produced, 0, 110);
    oracle.produced += produced;
    const consumed = Math.min(oracle.stock, consRate * step);
    oracle.stock -= consumed;
    oracle.consumed += consumed;
    if (oracle.stock < 15) oracle.happiness -= step * 1.1;
    else if (oracle.stock > 28 && oracle.stock < 86) oracle.happiness += step * 0.32;
    if (oracle.stock > 88) {
      const ex = Math.min(oracle.stock - 84, step * 3.2);
      oracle.stock -= ex;
      oracle.exportAcc += ex;
      while (oracle.exportAcc >= 6) {
        oracle.exportAcc -= 6;
        oracle.exported += 6;
        oracle.caps = Math.max(0, oracle.caps + 4);
      }
    }
    oracle.happiness = clamp(oracle.happiness, 0, 100);
  };
  const e: EconomyState = createEconomy();
  e.stock = 108; // 先進出口區，再被消費拉回
  oracle.stock = 108;
  for (let i = 0; i < 60 * 180; i++) {
    if (i === 600) {
      assert.equal(tryBoostDistrict(e, 'night').ok, true);
      oracle.caps -= 8;
      oracle.boost.night = 20;
    }
    if (i === 3600) {
      e.stock = 12; // 危機落地砸庫存的劇本
      oracle.stock = 12;
    }
    tickEconomy(e, 1 / 60, { running: true, destroyedByDistrict: byDistrict });
    oracleTick(1 / 60);
  }
  for (const k of [
    'happiness',
    'stock',
    'caps',
    'produced',
    'consumed',
    'exported',
    'exportAcc',
  ] as const) {
    assert.ok(Math.abs(e[k] - oracle[k]) < 1e-9, `${k}: ${String(e[k])} vs ${String(oracle[k])}`);
  }
  assert.ok(e.exported > 0); // 劇本真的走過出口換罐蓋，不是空轉
});

void test('citizens phase & decisions', () => {
  assert.equal(phaseAtHour(3), 'sleep');
  assert.equal(phaseAtHour(10), 'work');
  assert.equal(decideAction({ hunger: 90, energy: 80 }, 10), 'eat');
  assert.equal(decideAction({ hunger: 0, energy: 10 }, 10), 'sleep');
  assert.equal(decideAction({ hunger: 0, energy: 80 }, 10, true), 'evacuate');
  const n = tickNeeds({ hunger: 99, energy: 1, action: 'work' }, 10);
  assert.equal(n.hunger, 100);
  assert.equal(n.energy, 0);
});

void test('crisis escalates, workers contain, resolves', () => {
  const up = tickCrisis({ active: true, severity: 50, level: 'warning' }, 10, 0);
  assert.ok(up.severity > 50);
  const down = tickCrisis(
    { active: true, severity: 50, level: 'warning' },
    10,
    minWorkersToContain(),
  );
  assert.ok(down.severity < 50);
  const done = tickCrisis({ active: true, severity: 1, level: 'minor' }, 10, 4);
  assert.equal(done.resolved, true);
  assert.equal(crisisLevel(95), 'disaster');
});

void test('explore discovery radius & ratio', () => {
  const lms = [
    { id: 1, x: 10, z: 0, discovered: false },
    { id: 2, x: 500, z: 0, discovered: false },
  ];
  const { foundIds, reward } = scanDiscoveries({ x: 0, z: 0 }, lms);
  assert.deepEqual(foundIds, [1]);
  assert.ok(reward > 0);
  assert.equal(explorationRatio([{ discovered: true }, { discovered: false }]), 0.5);
});

void test('player movement clamped, charge multiplier', () => {
  let pos = { x: 0, z: 0 },
    vel = { x: 0, z: 0 };
  for (let i = 0; i < 600; i++) {
    const n = stepMovement(pos, vel, { x: 1, z: 0 }, 1 / 60);
    pos = n.pos;
    vel = n.vel;
    assert.ok(n.speed <= PLAYER.maxSpeed + 1e-9);
  }
  assert.equal(pos.x, PLAYER.worldHalf);
  assert.equal(stepCharge(0.9, true, 1), 1);
  assert.ok(blastMultiplier(1) > blastMultiplier(0));
});

void test('hud format human-readable', () => {
  const text = formatHud({
    coins: 12.7,
    happiness: 72.4,
    stock: 60.2,
    price: 11,
    population: 277,
    caps: 40,
    boostLabel: '市場加速',
    discovered: 1,
    totalLandmarks: 5,
    hour: 9.5,
  });
  assert.match(text, /09:30/);
  assert.match(text, /幸福 72/);
  assert.match(text, /罐蓋 40/);
  assert.match(text, /市場加速/);
});

import { clamp, createRng } from '../src/shared/index.js';
void test('shared clamp & deterministic rng', () => {
  assert.equal(clamp(9, 0, 5), 5);
  const a = createRng(42);
  const b = createRng(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

import { parseChallenge, challengeUrl, challengeText, verdict } from '../src/ui/challenge.js';
void test('challenge: seed/vs/dur parse, first shift 60s, share url carries all', () => {
  assert.deepEqual(parseChallenge('', 0), { seed: 20261222, vs: null, dur: 60 });
  assert.deepEqual(parseChallenge('', 3), { seed: 20261222, vs: null, dur: 120 });
  assert.deepEqual(parseChallenge('?seed=777&vs=850&dur=60', 3), {
    seed: 777,
    vs: 850,
    dur: 60,
  });
  assert.equal(parseChallenge('?seed=-1&vs=x&dur=999', 0).dur, 60);
  const url = challengeUrl(
    'https://jumi-games.pages.dev/city/',
    { seed: 777, vs: null, dur: 60 },
    850.9,
  );
  const u = new URL(url);
  assert.equal(u.searchParams.get('seed'), '777');
  assert.equal(u.searchParams.get('vs'), '850');
  assert.equal(u.searchParams.get('dur'), '60');
  assert.equal(u.searchParams.get('utm_source'), 'share');
  assert.match(challengeText(850, 6, 0, 60), /輸了請焗米吃罐頭；贏了，傳給下一個/);
  assert.match(verdict(900, 850), /贏了戰書/);
  assert.match(verdict(850, 850), /沒打贏/);
  assert.equal(verdict(900, null), '');
});

void test('world: grid constants and coordinate boundaries (live parity)', () => {
  assert.equal(N, 44);
  assert.equal(P, 18);
  assert.equal(HALF, 396);
  assert.equal(cellX(0), -387);
  assert.equal(cellX(N - 1), 387);
  assert.equal(cellX(21.5), 0);
  assert.equal(cellZ(0), -387);
  assert.equal(cellZ(N - 1), 387);
  assert.equal(cellZ(21.5), 0);
  assert.equal(roadCoord(0), -396);
  assert.equal(roadCoord(N), 396);
  assert.equal(roadCoord(22), 0);
  // 相鄰格距恆為 pitch、道路線在格中心之間
  assert.equal(cellX(1) - cellX(0), P);
  assert.equal(roadCoord(1) - cellX(0), P / 2);
});

void test('world: road hierarchy widths (GTA 標準,馬路太小修復)', () => {
  assert.equal(roadClass(0), 'avenue');
  assert.equal(roadClass(8), 'avenue');
  assert.equal(roadClass(40), 'avenue');
  assert.equal(roadClass(4), 'secondary');
  assert.equal(roadClass(36), 'secondary');
  assert.equal(roadClass(1), 'alley');
  assert.equal(roadClass(22), 'alley');
  // 大道 2+2 車道+停車帶+人行道、次要 1+1+人行道、巷弄共享
  assert.equal(ROAD.avenue.corridor, 19.2);
  assert.equal(ROAD.secondary.corridor, 8.8);
  assert.equal(ROAD.alley.corridor, 5.6);
  // 貨車寬 2.3:大道外側車道會車淨距、次要路會車淨距都要 > 車寬
  assert.ok(ROAD.avenue.truckLane * 2 - 2.3 > 2.3);
  assert.ok(ROAD.secondary.truckLane * 2 > 2.3);
  assert.equal(faceDist(8), 9.6);
  assert.equal(faceDist(4), 4.4);
  assert.equal(faceDist(1), 2.8);
});

void test('world: districtAt key cells for every district incl. water', () => {
  assert.equal(districtAt(43, 0), 'water');
  assert.equal(districtAt(41, 21), 'water');
  assert.equal(districtAt(40, 21), 'port');
  assert.equal(districtAt(37, 0), 'port');
  assert.equal(districtAt(32, 6), 'vault');
  assert.equal(districtAt(28, 13), 'vault');
  assert.equal(districtAt(22, 4), 'station');
  assert.equal(districtAt(18, 7), 'station');
  assert.equal(districtAt(21, 21), 'nest');
  assert.equal(districtAt(18, 18), 'nest');
  assert.equal(districtAt(19, 36), 'night');
  assert.equal(districtAt(14, 31), 'night');
  assert.equal(districtAt(6, 36), 'park');
  assert.equal(districtAt(0, 43), 'park');
  assert.equal(districtAt(5, 23), 'market');
  assert.equal(districtAt(0, 18), 'market');
  assert.equal(districtAt(8, 7), 'home');
  assert.equal(districtAt(0, 0), 'home');
  // hash2 確定性 + 值域（pocket park 判定靠它，漂移會改地圖）
  assert.equal(hash2(0, 0), 0.0620559249073267);
  assert.equal(hash2(43, 43), 0.0236838620621711);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const h = hash2(i, j);
      assert.ok(h >= 0 && h < 1, `hash2(${String(i)},${String(j)})=${String(h)}`);
    }
  }
});

void test('world: per-district cell counts snapshot (anti space-degradation)', () => {
  // 2026-12-23 自 live 內嵌定義實算；改地圖必須有意識更新此快照。
  const counts: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const d = districtAt(i, j);
      counts[d] = (counts[d] ?? 0) + 1;
    }
  }
  assert.deepEqual(counts, {
    home: 882,
    park: 220,
    market: 132,
    night: 132,
    station: 72,
    nest: 64,
    vault: 126,
    port: 176,
    water: 132,
  });
  assert.equal(
    Object.values(counts).reduce((a, b) => a + b, 0),
    N * N,
  );
});

void test('world: reserved snapshot and key landmark clearings', () => {
  let total = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (reserved(i, j)) total++;
    }
  }
  assert.equal(total, 158); // 2026-12-23 自 live 實算
  assert.equal(reserved(21, 21), true); // nest plaza
  assert.equal(reserved(32, 6), true); // vault dome
  assert.equal(reserved(22, 4), true); // station hall + tower
  assert.equal(reserved(20, 2), true); // rail strip
  assert.equal(reserved(5, 23), true); // market arch plaza
  assert.equal(reserved(19, 36), true); // lantern street
  assert.equal(reserved(6, 36), true); // park pond
  assert.equal(reserved(40, 21), true); // pier + cranes
  assert.equal(reserved(8, 7), false); // home center builds normally
  assert.equal(reserved(38, 21), false); // port builds normally
  assert.equal(reserved(43, 21), false); // water not reserved
});

void test('world: DIST table and CENTERS land in their own district', () => {
  assert.deepEqual(Object.keys(DIST), [
    'home',
    'vault',
    'market',
    'night',
    'port',
    'station',
    'park',
    'nest',
  ]);
  assert.equal(DIST.home.name, '住宅區');
  assert.equal(DIST.vault.chip, '#ffd23e');
  assert.equal(DIST.nest.sub, '貓耳屋');
  assert.deepEqual(DIST.park.pal, []);
  assert.deepEqual(CENTERS, {
    home: [8, 7],
    vault: [32, 6],
    station: [22, 4],
    nest: [21.5, 21.5],
    market: [5.5, 23],
    night: [19.5, 36],
    park: [6, 36],
    port: [38.5, 21],
  });
  for (const [key, [ci, cj]] of Object.entries(CENTERS) as [
    LandDistrictKey,
    readonly [number, number],
  ][]) {
    assert.equal(districtAt(Math.floor(ci), Math.floor(cj)), key, `CENTERS.${key} 不在自己區內`);
  }
});

import {
  crisisSpot,
  decideInteract,
  personaLine,
  relationOf,
  PARTICLE,
  type Persona,
} from '../src/systems/social.js';

void test('social: relation + interact decision', () => {
  assert.equal(relationOf({ hearts: 3, grudge: 3, grateful: 0 }), 'hostile');
  assert.equal(relationOf({ hearts: 5, grudge: 0, grateful: 0 }), 'warm');
  assert.equal(relationOf({ hearts: 3, grudge: 0, grateful: 0 }), 'neutral');
  const base = { hearts: 3, grudge: 0, grateful: 0, caps: 10, following: false, rubReady: true };
  assert.equal(decideInteract(base), 'rub');
  assert.equal(decideInteract({ ...base, following: true }), 'give-can');
  assert.equal(decideInteract({ ...base, following: true, caps: 2 }), 'rub');
  assert.equal(decideInteract({ ...base, rubReady: false }), 'chat');
  assert.equal(decideInteract({ ...base, grudge: 5 }), 'scold');
});

void test('social: persona lines differ per persona', () => {
  const personas: Persona[] = ['foodie', 'grumpy', 'dancer', 'timid', 'showoff', 'sleepy'];
  const greets = new Set(personas.map((p) => personaLine(p, 'greet', 0)));
  assert.equal(greets.size, personas.length);
  for (const p of personas) {
    assert.ok(personaLine(p, 'crisis', 1).length > 0);
    assert.ok(personaLine(p, 'scold', 2).length > 0);
  }
});

void test('social: crisis spot lands in front view band or far', () => {
  // heading 0 = +Z；近落點必須在前方半平面、距離 34–64
  for (const r2 of [0, 0.5, 1]) {
    const s = crisisSpot(0, 0, 0, 0.1, r2, 0.5);
    assert.ok(s);
    assert.equal(s.nearPlayer, true);
    assert.ok(s.z > 20, '落點要在玩家前方看得到');
    const d = Math.hypot(s.x, s.z);
    assert.ok(d >= 34 && d <= 64);
  }
  assert.equal(crisisSpot(0, 0, 0, 0.9, 0.5, 0.5), null);
});

void test('social: particle scale smaller than citizen head', () => {
  assert.equal(PARTICLE.size, 0.55);
  assert.equal(PARTICLE.countMul, 2.4);
  assert.equal(PARTICLE.debrisMax, 0.46);
});

import { CITY_EVENTS, eventDef, pickEventKind, wantedStars } from '../src/systems/events.js';

void test('events: invitation kinds all have shout/thanks/reward, no penalty ttl', () => {
  assert.ok(CITY_EVENTS.length >= 5);
  for (const e of CITY_EVENTS) {
    assert.ok(e.shout.length > 0 && e.thanks.length > 0);
    assert.ok(e.caps > 0 && e.happiness > 0 && e.ttl >= 90);
    assert.equal(eventDef(e.kind), e);
  }
});

void test('events: rotation never repeats last kind', () => {
  for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
    assert.notEqual(pickEventKind(roll, 'festival'), 'festival');
  }
  assert.equal(pickEventKind(0, null), CITY_EVENTS[0]?.kind);
});

void test('events: wanted stars scale with offenses', () => {
  assert.equal(wantedStars(0), 0);
  assert.equal(wantedStars(1), 1);
  assert.equal(wantedStars(3), 2);
  assert.equal(wantedStars(9), 3);
});

import {
  blocksAt,
  supportAt,
  stepVertical,
  jumpApex,
  JUMP_VY,
  POUNCE_VY,
  type Surface,
} from '../src/systems/vertical.js';

const carTop: Surface = { x: 0, z: 0, hw: 0.95, hd: 2.3, base: 0, top: 2.04, kind: 'car' };
const awning: Surface = { x: 10, z: 0, hw: 2, hd: 1.4, base: 2.9, top: 3.1, kind: 'awning' };
const roof: Surface = { x: 20, z: 0, hw: 2.5, hd: 2.5, base: 0, top: 5.8, kind: 'building' };

void test('vertical: jump apex reaches car/stall, pounce reaches awning/crate', () => {
  assert.ok(jumpApex(JUMP_VY) > 2.04, '原地跳要上得了車頂');
  assert.ok(jumpApex(POUNCE_VY) > 3.1, '跑撲要上得了雨棚');
  assert.ok(jumpApex(POUNCE_VY) < 5.8, '地面一跳不該直上屋頂，要連跳');
});

void test('vertical: wall blocks at ground, not when feet near top', () => {
  assert.equal(blocksAt(carTop, 0, 2.6, 0.55, 0), true, '地面撞車是牆');
  assert.equal(blocksAt(carTop, 0, 2.6, 0.55, 1.6), false, '腳近車頂可攀上');
  assert.equal(blocksAt(roof, 20, 2.9, 0.55, 3.1), true, '雨棚上跳不到屋頂邊仍是牆');
  assert.equal(blocksAt(roof, 20, 2.9, 0.55, 5.4), false, '腳近屋頂可站上');
});

void test('vertical: awning does not block walking underneath', () => {
  assert.equal(blocksAt(awning, 10, 0, 0.55, 0), false, '雨棚下能走');
  assert.equal(blocksAt(awning, 10, 0, 0.55, 2.0), true, '站在攤台上頭頂雨棚是牆，要跳');
});

void test('vertical: support picks highest reachable top, edge drops', () => {
  const surfaces = [carTop, awning, roof];
  assert.equal(supportAt(surfaces, 0, 0, 2.4).top, 2.04);
  assert.equal(supportAt(surfaces, 0, 0, 0).top, 0, '地面腳搆不到車頂支撐');
  assert.equal(supportAt(surfaces, 10, 0, 3.3).top, 3.1);
  assert.equal(supportAt(surfaces, 0, 3.5, 2.04).top, 0, '走出車尾邊緣沒支撐');
});

void test('vertical: land on top, walk off edge falls, no teleport from below', () => {
  const land = stepVertical(2.2, -6, 2.04, 1 / 30, false);
  assert.equal(land.state, 'grounded');
  assert.equal(land.y, 2.04);
  const edge = stepVertical(2.04, 0, 0, 1 / 30, true);
  assert.equal(edge.state, 'airborne', '走出邊緣要掉');
  const stepDown = stepVertical(1.4, 0, 0.7, 1 / 30, true);
  assert.equal(stepDown.state, 'grounded', '小落差貼地走');
  const below = stepVertical(2.1, -1, 3.1, 1 / 30, false);
  assert.equal(below.state, 'airborne', '雨棚下跳不能瞬移上棚');
});
