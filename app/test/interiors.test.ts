import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INTERIORS,
  createInteriorState,
  decideActivity,
  doorPoint,
  hideWitnessedByClerk,
  interiorDef,
  isInside,
  markVisited,
  wallBoxes,
  wantedDecaySec,
} from '../src/systems/interiors.js';

void test('interiors: door gap in south wall, other walls solid, cat fits', () => {
  for (const def of INTERIORS) {
    const walls = wallBoxes(def);
    assert.equal(walls.length, 5, def.kind);
    // 門洞寬 >=3.2（貓半徑 0.55 + 市民身體），車半寬 1.05 雙圓進不去
    assert.ok(def.doorW >= 3.2 && def.doorW <= 3.8, def.kind);
    // 門中心點不在任何牆盒內（真的走得進去）
    const dz = def.d / 2;
    for (const w of walls) {
      const inWall = Math.abs(def.doorX - w.x) < w.hw && Math.abs(dz - w.z) < w.hd;
      assert.ok(!inWall, `${def.kind} door blocked`);
    }
    // 南牆兩段合計覆蓋門洞以外
    const south = walls.filter((w) => Math.abs(w.z - dz) < 0.01);
    const covered = south.reduce((s, w) => s + w.hw * 2, 0);
    assert.ok(Math.abs(covered + def.doorW - def.w) < 0.01, def.kind);
    // 門外落點在室外、門內一步在室內
    const dp = doorPoint(def);
    assert.ok(!isInside(def, dp.x, dp.z), def.kind);
    assert.ok(isInside(def, def.doorX, def.d / 2 - 1), def.kind);
    assert.ok(!isInside(def, 0, def.d / 2 + 0.5), def.kind);
  }
});

void test('interiors: furniture inside footprint, aisles walkable, tops jumpable', () => {
  for (const def of INTERIORS) {
    for (const f of def.furniture) {
      assert.ok(Math.abs(f.x) + f.hw <= def.w / 2, `${def.kind}:${f.kind} x`);
      assert.ok(Math.abs(f.z) + f.hd <= def.d / 2, `${def.kind}:${f.kind} z`);
      // 頂面在跳躍可達範圍（撲跳 apex 約 3.27，站得上去）
      assert.ok(f.top >= 0.4 && f.top <= 3.0, `${def.kind}:${f.kind} top`);
    }
    // 每個活動點站在家具旁可達：點本身不埋進家具盒（半徑 0.55）
    for (const s of def.spots) {
      assert.ok(isInside(def, s.x, s.z), `${def.kind}:${s.id} inside`);
      for (const f of def.furniture) {
        if (f.top <= 0.5) continue; // 墊子本來就坐上去
        const buried = Math.abs(s.x - f.x) < f.hw + 0.4 && Math.abs(s.z - f.z) < f.hd + 0.4;
        assert.ok(!buried, `${def.kind}:${s.id} buried in ${f.kind}`);
      }
    }
    // 店員在櫃台後（北半部），不擋門
    assert.ok(def.clerkAt.z < 0, def.kind);
  }
});

void test('interiors: activity cooldown/caps/carry rules, no free farm', () => {
  const store = interiorDef('store');
  const state = createInteriorState();
  const browse = store.spots.find((s) => s.id === 'browse');
  assert.ok(browse);
  const first = decideActivity(store, browse, state, 100, 40, null, 0);
  assert.ok(first.ok && first.capsDelta === 2);
  const again = decideActivity(store, browse, state, 110, 40, null, 0);
  assert.ok(!again.ok && again.reason === 'cooldown' && again.waitSec > 200);
  const later = decideActivity(store, browse, state, 100 + 241, 40, null, 0);
  assert.ok(later.ok);

  const buy = store.spots.find((s) => s.id === 'buy-can');
  assert.ok(buy);
  const bought = decideActivity(store, buy, state, 500, 40, null, 0);
  assert.ok(bought.ok && bought.capsDelta === -2 && bought.carry === 'can');
  const carrying = decideActivity(store, buy, state, 501, 40, 'can', 0);
  assert.ok(!carrying.ok && carrying.reason === 'carrying');
  const broke = decideActivity(store, buy, state, 502, 1, null, 0);
  assert.ok(!broke.ok && broke.reason === 'caps');

  // 免費賺罐蓋的點冷卻都 >=240s；全圖輪刷上限 < 150 罐蓋/時
  let capsPerHour = 0;
  for (const def of INTERIORS) {
    for (const s of def.spots) {
      if (s.caps > 0 && s.cost === 0) {
        assert.ok(s.cooldown >= 240, `${def.kind}:${s.id}`);
        capsPerHour += (s.caps / s.cooldown) * 3600;
      }
      // 花錢點幸福效率不爆表（<=2 幸福/罐蓋）
      if (s.cost > 0) assert.ok(s.happiness / s.cost <= 2, `${def.kind}:${s.id}`);
    }
  }
  assert.ok(capsPerHour < 150, `farm ${String(capsPerHour)}/h`);
});

void test('interiors: first visit bonus once, hideout decay by stars', () => {
  const state = createInteriorState();
  assert.equal(markVisited(state, 'store'), 2);
  assert.equal(markVisited(state, 'store'), 0);
  assert.equal(markVisited(state, 'temple'), 2);
  assert.equal(wantedDecaySec(false, 1), 45);
  assert.equal(wantedDecaySec(false, 3), 45);
  assert.ok(wantedDecaySec(true, 1) < wantedDecaySec(true, 2));
  assert.ok(wantedDecaySec(true, 2) < wantedDecaySec(true, 3));
  assert.ok(wantedDecaySec(true, 3) < 45);
  // 目擊進門躲藏無效;2 星以上店員拒絕買賣/打工,休息可以
  assert.equal(wantedDecaySec(true, 1, true), 45);
  const store2 = interiorDef('store');
  const st2 = createInteriorState();
  const buy2 = store2.spots.find((s) => s.id === 'buy-can');
  const rest2 = store2.spots.find((s) => s.id === 'rest');
  assert.ok(buy2 && rest2);
  const refused = decideActivity(store2, buy2, st2, 0, 40, null, 0, 2);
  assert.ok(!refused.ok && refused.reason === 'wanted');
  const quiet = decideActivity(store2, rest2, st2, 0, 40, null, 0, 3);
  assert.ok(quiet.ok);
});

void test('interiors: clerk witness blocks hideout wash in every interior', () => {
  // 超商阿珠立刻目擊（1 星空店也算）；廟殿/小吃店約 8 秒後察覺
  assert.equal(hideWitnessedByClerk('store', 1, 0), true);
  assert.equal(hideWitnessedByClerk('temple', 1, 0), false);
  assert.equal(hideWitnessedByClerk('temple', 1, 7.9), false);
  assert.equal(hideWitnessedByClerk('temple', 1, 8), true);
  assert.equal(hideWitnessedByClerk('eatery', 3, 8), true);
  assert.equal(hideWitnessedByClerk('eatery', 0, 999), false);
  // 目擊後衰減不加速：換哪間躲都 45 秒/筆同室外
  for (const kind of ['store', 'temple', 'eatery'] as const) {
    const witnessed = hideWitnessedByClerk(kind, 2, 30);
    assert.equal(wantedDecaySec(true, 2, witnessed), 45, kind);
  }
});
