import assert from 'node:assert/strict';
import test from 'node:test';
import { interiorDef, isInside } from '../src/systems/interiors.js';
import {
  SHOP,
  SHOP_LAYOUT,
  acceptOrder,
  acceptOrderOffer,
  arriveCustomer,
  claimRegularGift,
  clerkGreetLine,
  clerkRelation,
  completeOrder,
  completeOrderDetailed,
  createShopState,
  customersInside,
  minOrderDeliverySec,
  notePlayerSpend,
  notePlayerVisit,
  noteWantedWitness,
  orderCarryKind,
  orderOffersPreview,
  orderRateCapPerHour,
  refuseOrderOffers,
  orderTarget,
  pickCounterInteract,
  priceFor,
  restoreClerkMemory,
  scareCustomers,
  serializeClerkMemory,
  spawnCustomer,
  spotLabelWithPrice,
  tickShop,
  type ShopState,
} from '../src/systems/shop.js';

/** 確定性 rng（mulberry32 同 live 演化模組的做法）。 */
function rng32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Body {
  x: number;
  z: number;
}

/**
 * 身體模擬：跟 live 膠水同契約——身體朝 path[0] 走（walkSpeed），
 * 到站呼叫 arriveCustomer。回傳期間所有事件型別計數。
 */
function simulate(
  state: ShopState,
  bodies: Map<number, Body>,
  seconds: number,
  rng: () => number,
  ctx: { playerNear: boolean; stars: number; startNow?: number },
): Record<string, number> {
  const counts: Record<string, number> = {};
  const dt = 0.1;
  let now = ctx.startNow ?? 0;
  for (let t = 0; t < seconds; t += dt) {
    now += dt;
    for (const ev of tickShop(
      state,
      dt,
      { playerNear: ctx.playerNear, stars: ctx.stars, now },
      rng,
    )) {
      counts[ev.type] = (counts[ev.type] ?? 0) + 1;
      if (ev.type === 'want-customer') {
        const c = spawnCustomer(state, { x: -3.4, z: 16 }, rng);
        if (c) bodies.set(c.id, { x: -3.4 + (rng() - 0.5) * 20, z: 18 + rng() * 14 });
      }
    }
    for (const c of [...state.customers]) {
      const body = bodies.get(c.id);
      const target = c.path[0];
      if (!body || !target) continue;
      const dx = target.x - body.x;
      const dz = target.z - body.z;
      const d = Math.hypot(dx, dz);
      const step = SHOP.walkSpeed * dt;
      if (d <= Math.max(step, 0.55)) {
        body.x = target.x;
        body.z = target.z;
        for (const ev of arriveCustomer(state, c.id, rng))
          counts[ev.type] = (counts[ev.type] ?? 0) + 1;
      } else {
        body.x += (dx / d) * step;
        body.z += (dz / d) * step;
      }
    }
  }
  return counts;
}

void test('shop: customers cycle browse->queue->checkout->leave without player', () => {
  const rng = rng32(20261227);
  const state = createShopState();
  const bodies = new Map<number, Body>();
  // 玩家完全不在場：循環必須自己跑（不是進門才生假人）
  const counts = simulate(state, bodies, 900, rng, { playerNear: false, stars: 0 });
  assert.ok(state.stats.spawned >= 40, `spawned ${String(state.stats.spawned)}`);
  assert.ok((counts['entered'] ?? 0) >= 30, `entered ${String(counts['entered'])}`);
  assert.ok(state.stats.served >= 30, `served ${String(state.stats.served)}`);
  assert.ok(state.stats.till >= state.stats.served * 3, 'till accumulates spend');
  assert.equal(state.stats.stuck, 0, 'no stuck customers in clean sim');
  assert.equal(counts['order-offered'] ?? 0, 0, 'no orders shouted to nobody');
  // 佇列永遠不超容量
  assert.ok(state.queue.length <= SHOP.queueCapacity);
});

void test('shop: queue capacity and patience make people leave angry', () => {
  const rng = rng32(7);
  const state = createShopState();
  // 手工塞滿：4 人排隊（含結帳）+ 1 人逛完要加入 -> 排太長離開
  const bodies = new Map<number, Body>();
  for (let i = 0; i < 5; i++) {
    const c = spawnCustomer(state, { x: 0, z: 16 }, rng);
    assert.ok(c);
    bodies.set(c.id, { x: 0, z: 16 });
  }
  const [a, b, c3, d, e] = state.customers;
  assert.ok(a && b && c3 && d && e);
  for (const c of [a, b, c3, d]) {
    c.phase = 'queue';
    c.arrived = true;
    c.path = [];
    state.queue.push(c.id);
  }
  e.phase = 'browse';
  e.arrived = true;
  e.timerT = 0.01;
  e.path = [];
  const events = tickShop(state, 0.1, { playerNear: false, stars: 0, now: 10 }, rng);
  assert.ok(events.some((ev) => ev.type === 'left-angry' && ev.customerId === e.id));
  assert.equal(e.phase, 'leave');
  assert.equal(state.queue.length, SHOP.queueCapacity);

  // 耐心耗盡：排隊者離開、站位遞補
  b.patienceT = 0.01;
  const ev2 = tickShop(state, 0.1, { playerNear: false, stars: 0, now: 11 }, rng);
  assert.ok(ev2.some((ev) => ev.type === 'left-angry' && ev.customerId === b.id));
  assert.equal(state.queue.length, SHOP.queueCapacity - 1);
  assert.ok(!state.queue.includes(b.id));
});

void test('shop: clerk memory stranger/regular/wanted changes price and greet', () => {
  const state = createShopState();
  const mem = state.memory;
  assert.equal(clerkRelation(mem, 0, 0), 'stranger');
  assert.equal(priceFor(2, 'stranger'), 2);
  // 來店 3 次（每次間隔 >=120 秒冷卻）-> 常客，買罐頭 2->1
  notePlayerVisit(state, 0, 0);
  notePlayerVisit(state, 130, 0);
  const third = notePlayerVisit(state, 260, 0);
  assert.equal(third.relation, 'regular');
  assert.equal(priceFor(2, 'regular'), 1);
  assert.equal(priceFor(4, 'regular'), 3);
  assert.equal(priceFor(0, 'regular'), 0);
  const greet = clerkGreetLine(mem, 270, 0, 0);
  assert.equal(greet.relation, 'regular');
  assert.ok(greet.line.includes('常客'));
  // 累計消費也能變常客（新狀態）
  const state2 = createShopState();
  notePlayerSpend(state2, SHOP.regularSpent);
  assert.equal(clerkRelation(state2.memory, 0, 0), 'regular');
  // 通緝中進店：wanted；星數退了記憶期內仍 wanted 且加價；過期恢復
  noteWantedWitness(state, 200);
  assert.equal(clerkRelation(mem, 210, 0), 'wanted');
  assert.equal(priceFor(2, 'wanted'), 3);
  assert.equal(clerkRelation(mem, 200 + SHOP.wantedMemorySec + 1, 0), 'regular');
  assert.equal(clerkRelation(mem, 9999, 2), 'wanted');
  const scared = clerkGreetLine(mem, 210, 0, 0);
  assert.equal(scared.relation, 'wanted');
});

void test('shop: counter orders pay near but never above event full-attendance', () => {
  // 真實最短送達：櫃台→門口 12.2/貓跑速 11≈1.1s，排隊首位貼櫃台≈0，
  // 加按鈕反應 0.5s。舊間隔 70s 上限 355/h 破表，現 80s 上限約 313/h。
  const minDelivery = minOrderDeliverySec();
  assert.ok(minDelivery <= 1.6, `min delivery ${String(minDelivery)}s`);
  const cap = orderRateCapPerHour(minDelivery);
  assert.ok(cap < 350, `cap ${String(cap)}/h must stay under event 350/h`);
  assert.ok(cap > 250, `cap ${String(cap)}/h should be worth doing`);

  // 刷單模擬：玩家真的用貓跑速在櫃台與交單點之間移動（貼身半徑內才交）
  const rng = rng32(99);
  const state = createShopState();
  const bodies = new Map<number, Body>();
  let caps = 0;
  let carrying: string | null = null;
  const player = { x: SHOP_LAYOUT.counter.x, z: SHOP_LAYOUT.counter.z };
  const dt = 0.25;
  for (let now = 0; now < 3600; now += dt) {
    tickShop(state, dt, { playerNear: true, stars: 0, now }, rng).forEach((ev) => {
      if (ev.type === 'want-customer') {
        const c = spawnCustomer(state, { x: -3.4, z: 16 }, rng);
        if (c) bodies.set(c.id, { x: -3.4, z: 20 });
      }
      if (ev.type === 'order-target-gone' || ev.type === 'order-expired') carrying = null;
    });
    for (const c of [...state.customers]) {
      const body = bodies.get(c.id);
      const target = c.path[0];
      if (!body || !target) continue;
      const d = Math.hypot(target.x - body.x, target.z - body.z);
      if (d <= Math.max(SHOP.walkSpeed * dt, 0.55)) {
        body.x = target.x;
        body.z = target.z;
        arriveCustomer(state, c.id, rng);
      } else {
        body.x += ((target.x - body.x) / d) * SHOP.walkSpeed * dt;
        body.z += ((target.z - body.z) / d) * SHOP.walkSpeed * dt;
      }
    }
    const body =
      state.order?.customerId !== null && state.order?.customerId !== undefined
        ? bodies.get(state.order.customerId)
        : undefined;
    const tgt = orderTarget(state, body);
    if (tgt) {
      const d = Math.hypot(tgt.x - player.x, tgt.z - player.z);
      if (d <= SHOP.orderInteractRadius) {
        if (
          state.orderOffers.length > 0 &&
          acceptOrderOffer(state, 'urgent', now, carrying) &&
          state.order
        )
          carrying = orderCarryKind(state.order);
        else if (state.order?.state === 'carrying') {
          const reward = completeOrder(state, now, rng, carrying);
          if (reward > 0) {
            caps += reward;
            carrying = null;
          }
        }
      } else {
        const step = Math.min(d, SHOP.catRunSpeed * dt);
        player.x += ((tgt.x - player.x) / d) * step;
        player.z += ((tgt.z - player.z) / d) * step;
      }
    } else {
      // 沒訂單時回櫃台等下一單（間隔期間移動不佔循環）
      const c = SHOP_LAYOUT.counter;
      const d = Math.hypot(c.x - player.x, c.z - player.z);
      if (d > 0.1) {
        const step = Math.min(d, SHOP.catRunSpeed * dt);
        player.x += ((c.x - player.x) / d) * step;
        player.z += ((c.z - player.z) / d) * step;
      }
    }
  }
  assert.ok(caps >= 200 && caps < 350, `counter farm ${String(caps)} caps/h`);
  assert.ok(state.stats.ordersDone >= 25, `orders ${String(state.stats.ordersDone)}`);
});

void test('shop: wanted player scares customers out, queue cleared', () => {
  const rng = rng32(3);
  const state = createShopState();
  const bodies = new Map<number, Body>();
  simulate(state, bodies, 120, rng, { playerNear: false, stars: 0 });
  assert.ok(customersInside(state) > 0, 'shop has people before scare');
  const events = scareCustomers(state, rng);
  // 還沒進門的 approach 客人就地取消（done、不記仇），進門者嚇跑
  assert.ok(events.some((ev) => ev.type === 'scared'));
  assert.ok(events.every((ev) => ev.type === 'scared' || ev.type === 'done'));
  assert.equal(state.queue.length, 0);
  assert.equal(customersInside(state), 0);
});

void test('shop: layout matches interiors store def, spots not buried', () => {
  const def = interiorDef('store');
  assert.equal(SHOP_LAYOUT.doorX, def.doorX);
  assert.equal(SHOP_LAYOUT.doorZ, def.d / 2);
  const points = [...SHOP_LAYOUT.browseSpots, ...SHOP_LAYOUT.queueSlots, SHOP_LAYOUT.doorInside];
  for (const p of points) {
    assert.ok(isInside(def, p.x, p.z), `inside ${String(p.x)},${String(p.z)}`);
    for (const f of def.furniture) {
      if (f.top <= 0.5) continue;
      const buried = Math.abs(p.x - f.x) < f.hw + 0.4 && Math.abs(p.z - f.z) < f.hd + 0.4;
      assert.ok(!buried, `${String(p.x)},${String(p.z)} buried in ${f.kind}`);
    }
  }
  // 訂單目標：未接單在櫃台附近
  const state = createShopState();
  state.order = { kind: 'door', customerId: null, reward: 7, state: 'offered', expiresAt: 999 };
  const t = orderTarget(state);
  assert.ok(t && Math.abs(t.x - SHOP_LAYOUT.counter.x) < 0.01);
});

void test('shop: door dance cannot farm visits or regular gift', () => {
  const state = createShopState();
  // 進出門舞蹈：10 秒內進門 20 次，只算 1 次來店
  for (let i = 0; i < 20; i++) notePlayerVisit(state, i * 0.5, 0);
  assert.equal(state.memory.visitCount, 1);
  assert.equal(clerkRelation(state.memory, 10, 0), 'stranger');
  // 冷卻內再進不更新計數時間：130 秒時可計第二次
  assert.equal(notePlayerVisit(state, 119, 0).counted, false);
  assert.equal(notePlayerVisit(state, 130, 0).counted, true);
  assert.equal(state.memory.visitCount, 2);
  // 禮物綁消費/訂單：刷進門到常客也沒禮物，消費達標才有，且只給一次
  notePlayerVisit(state, 260, 0);
  assert.equal(clerkRelation(state.memory, 260, 0), 'regular');
  for (let i = 0; i < 50; i++) notePlayerVisit(state, 260 + i, 0);
  assert.equal(claimRegularGift(state, 320, 0), false, 'no gift from door dance');
  notePlayerSpend(state, SHOP.giftSpendStep);
  assert.equal(claimRegularGift(state, 320, 0), true, 'gift from spending');
  assert.equal(claimRegularGift(state, 320, 0), false, 'gift once per milestone');
});

void test('shop: order double-dip blocked, target is customer body', () => {
  const rng = rng32(5);
  const state = createShopState();
  const c = spawnCustomer(state, { x: 0, z: 16 }, rng);
  assert.ok(c);
  state.order = { kind: 'queue', customerId: c.id, reward: 7, state: 'offered', expiresAt: 999 };
  // 嘴裡有東西不能接單
  assert.equal(acceptOrder(state, 0, 'can'), false);
  assert.equal(acceptOrder(state, 0, null), true);
  // 把罐頭送別人（carrying 變 null）再交單：不付錢，訂單保留
  assert.equal(completeOrder(state, 10, rng, null), 0);
  assert.deepEqual(state.order, {
    kind: 'queue',
    customerId: c.id,
    reward: 7,
    state: 'carrying',
    expiresAt: 999,
  });
  // 叼錯東西（parcel）也不付
  assert.equal(completeOrder(state, 10, rng, 'parcel'), 0);
  // 買罐頭補交才付
  assert.equal(completeOrder(state, 10, rng, 'can'), 7);
  assert.equal(state.order, null);
  // 交單目標指客人身體座標，不是站位點
  state.order = { kind: 'queue', customerId: c.id, reward: 7, state: 'carrying', expiresAt: 999 };
  const tgt = orderTarget(state, { x: 1.23, z: 4.56 });
  assert.deepEqual(tgt, { x: 1.23, z: 4.56 });
  // 櫃台優先序：貼買罐頭點不被訂單搶，貼訂單目標才接單，交單優先
  assert.equal(pickCounterInteract(1.9, 0.3, 7, false), 'spot');
  assert.equal(pickCounterInteract(0.3, 1.9, 7, false), 'order');
  assert.equal(pickCounterInteract(1.9, 0.3, 7, true), 'order');
  assert.equal(pickCounterInteract(7.5, null, 7, false), null, 'no 7.5m zero-move order');
  assert.equal(pickCounterInteract(SHOP.orderInteractRadius, null, 7, false), 'order');
});

void test('shop: wanted inside scares newcomers too, spawn blocked, 1-star witnessed', () => {
  const rng = rng32(11);
  const state = createShopState();
  const bodies = new Map<number, Body>();
  simulate(state, bodies, 120, rng, { playerNear: false, stars: 0 });
  assert.ok(customersInside(state) > 0);
  // 通緝玩家進店：tick 目擊+嚇跑（含路上 approach），新客不生成
  const ev1 = tickShop(
    state,
    0.1,
    { playerNear: true, stars: 2, now: 200, playerInsideStars: 2 },
    rng,
  );
  assert.ok(ev1.some((ev) => ev.type === 'witnessed'));
  assert.ok(ev1.some((ev) => ev.type === 'scared'));
  assert.equal(customersInside(state), 0);
  const spawnedBefore = state.stats.spawned;
  for (let t = 0; t < 60; t += 0.25) {
    const evs = tickShop(
      state,
      0.25,
      { playerNear: true, stars: 2, now: 200 + t, playerInsideStars: 2 },
      rng,
    );
    assert.ok(
      !evs.some((ev) => ev.type === 'want-customer'),
      'no new customers while wanted inside',
    );
    for (const c of [...state.customers]) {
      const body = bodies.get(c.id);
      const target = c.path[0];
      if (!body || !target) continue;
      const d = Math.hypot(target.x - body.x, target.z - body.z);
      if (d <= Math.max(SHOP.walkSpeed * 0.25, 0.55)) {
        body.x = target.x;
        body.z = target.z;
        arriveCustomer(state, c.id, rng);
      } else {
        body.x += ((target.x - body.x) / d) * SHOP.walkSpeed * 0.25;
        body.z += ((target.z - body.z) / d) * SHOP.walkSpeed * 0.25;
      }
    }
    assert.equal(customersInside(state), 0, 'nobody calmly browses with wanted player inside');
  }
  assert.equal(state.stats.spawned, spawnedBefore);
  // 已目擊成立後才進門的客人：進門即目擊+嚇跑，不 calm 逛貨架
  const late = spawnCustomer(state, { x: -3.4, z: 16 }, rng);
  assert.ok(late);
  late.path = [{ x: SHOP_LAYOUT.doorInside.x, z: SHOP_LAYOUT.doorInside.z, tag: 'door' }];
  const evLate = arriveCustomer(state, late.id, rng);
  assert.ok(evLate.some((ev) => ev.type === 'witnessed'));
  assert.ok(evLate.some((ev) => ev.type === 'scared'));
  assert.equal(late.phase, 'leave');

  // 1 星：阿珠+客人目擊（衰減不加速由 live witnessed 轉 hideWitnessed），客人 不逃
  const state1 = createShopState();
  const bodies1 = new Map<number, Body>();
  simulate(state1, bodies1, 120, rng, { playerNear: false, stars: 0 });
  const insideBefore = customersInside(state1);
  assert.ok(insideBefore > 0);
  const evStar1 = tickShop(
    state1,
    0.1,
    { playerNear: true, stars: 1, now: 300, playerInsideStars: 1 },
    rng,
  );
  assert.ok(
    evStar1.some((ev) => ev.type === 'witnessed'),
    '1-star witnessed in occupied shop',
  );
  assert.ok(!evStar1.some((ev) => ev.type === 'scared'), '1-star does not scare');
  assert.equal(customersInside(state1), insideBefore);
  assert.equal(state1.memory.lastWantedAt, 300, 'clerk remembers');
  // 空店 1 星進門：阿珠本人目擊記仇
  const empty = createShopState();
  notePlayerVisit(empty, 50, 1);
  assert.equal(empty.memory.lastWantedAt, 50);
  assert.equal(clerkRelation(empty.memory, 60, 0), 'wanted');
});

void test('shop: clerk memory persists across sessions via save/restore', () => {
  const state = createShopState();
  notePlayerVisit(state, 1000, 0);
  notePlayerVisit(state, 1200, 0);
  notePlayerSpend(state, 45);
  state.memory.ordersDone = 5;
  assert.equal(claimRegularGift(state, 1200, 0), true); // 消費里程碑
  assert.equal(claimRegularGift(state, 1200, 0), true); // 訂單里程碑
  assert.equal(claimRegularGift(state, 1200, 0), false);
  noteWantedWitness(state, 1250);
  const saved = serializeClerkMemory(state.memory, 1300);
  // 新場次時鐘重置（now=0）：還原後常客身分/記仇剩餘/冷卻都對
  const restored = createShopState();
  assert.equal(restoreClerkMemory(restored, JSON.parse(JSON.stringify(saved)) as unknown, 0), true);
  assert.equal(restored.memory.visitCount, 2);
  assert.equal(restored.memory.totalSpent, 45);
  assert.equal(restored.memory.ordersDone, 5);
  assert.equal(restored.memory.giftsGiven, 2);
  assert.equal(clerkRelation(restored.memory, 0, 0), 'wanted', 'grudge survives restart');
  assert.equal(clerkRelation(restored.memory, SHOP.wantedMemorySec, 0), 'regular');
  assert.equal(claimRegularGift(restored, SHOP.wantedMemorySec, 0), false, 'gift not re-farmable');
  // 來店冷卻剩餘：存檔時距上次計數 100 秒，剩 20 秒
  assert.equal(notePlayerVisit(restored, 10, 0).counted, false);
  assert.equal(notePlayerVisit(restored, 25, 0).counted, true);
  // 壞存檔不炸
  assert.equal(restoreClerkMemory(createShopState(), null, 0), false);
  assert.equal(restoreClerkMemory(createShopState(), 'junk', 0), false);
});

void test('shop: 1-star greet keeps relation line, price label shows actual', () => {
  const state = createShopState();
  notePlayerSpend(state, SHOP.regularSpent);
  const greet = clerkGreetLine(state.memory, 0, 1, 0);
  assert.equal(greet.relation, 'regular');
  assert.ok(greet.line.includes('常客'), 'three-state line not covered by 1-star line');
  assert.ok(greet.line.includes('記住了'));
  assert.equal(spotLabelWithPrice('🥫 買罐頭（2罐蓋）', 1), '🥫 買罐頭（1罐蓋）');
  assert.equal(spotLabelWithPrice('🍙 吃三角飯糰（4罐蓋）', 5), '🍙 吃三角飯糰（5罐蓋）');
});

/* ---- 2026-12-28 顧客是人：身份/互動/後果/庫存 ---- */
import {
  bookEntry,
  customerAvoidsShop,
  consumeStock,
  interactCustomer,
  isRegularCustomer,
  restoreShopBook,
  serializeShopBook,
  type CustomerIdentity,
} from '../src/systems/shop.js';

const AZHEN: CustomerIdentity = {
  key: '阿珍',
  name: '阿珍',
  persona: 'foodie',
  grudge: 0,
  grateful: 0,
};

function enterShop(state: ShopState, identity: CustomerIdentity | null, rng: () => number) {
  const c = spawnCustomer(state, { x: -3.4, z: 16 }, rng, identity);
  assert.ok(c);
  // 走完進店路徑（身體模擬同契約）
  for (let i = 0; i < 8 && c.path.length > 0; i++) arriveCustomer(state, c.id, rng);
  return c;
}

void test('shop people: identity persona shapes patience/spend, no duplicate citizen', () => {
  const rng = rng32(7);
  const state = createShopState();
  const foodie = spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN);
  assert.ok(foodie);
  assert.equal(foodie.identity?.name, '阿珍');
  assert.ok(foodie.spend >= 6, 'foodie spends more');
  assert.equal(
    spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN),
    null,
    'same citizen cannot be two customers',
  );
  const grumpy = spawnCustomer(state, { x: 0, z: 16 }, rng, {
    key: '老王',
    name: '老王',
    persona: 'grumpy',
    grudge: 3,
    grateful: 0,
  });
  assert.ok(grumpy);
  assert.equal(grumpy.mood, -1, 'hostile citizen enters wary');
  assert.ok(grumpy.patienceT < SHOP.patienceMax * 0.6, 'grumpy+hostile patience cut');
});

void test('shop people: regular customer greeted by name, book persists', () => {
  const rng = rng32(11);
  const state = createShopState();
  bookEntry(state, '阿珍').visits = SHOP.regularCustomerVisits;
  const c = spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN);
  assert.ok(c);
  assert.ok(isRegularCustomer(state, c));
  let greet = '';
  for (let i = 0; i < 8 && c.path.length > 0; i++)
    for (const ev of arriveCustomer(state, c.id, rng))
      if (ev.type === 'clerk-greet-customer') greet = ev.line ?? '';
  assert.ok(greet.includes('阿珍'), 'clerk greets regular by name');
  assert.equal(bookEntry(state, '阿珍').visits, SHOP.regularCustomerVisits + 1);
  const restored = createShopState();
  assert.equal(
    restoreShopBook(restored, JSON.parse(JSON.stringify(serializeShopBook(state))) as unknown),
    true,
  );
  assert.equal(bookEntry(restored, '阿珍').visits, SHOP.regularCustomerVisits + 1);
  assert.equal(restoreShopBook(createShopState(), 'junk'), false);
});

void test('shop people: give-can/help once per visit, rub gives no gratitude farm', () => {
  const rng = rng32(13);
  const state = createShopState();
  const c = enterShop(state, AZHEN, rng);
  assert.equal(c.phase, 'browse');
  const p0 = c.patienceT;
  const give = interactCustomer(state, c.id, 'give-can');
  assert.equal(give.ok, true);
  assert.equal(give.gratefulDelta, 1);
  assert.ok(give.line.includes('阿珍'));
  assert.ok(c.patienceT > p0);
  assert.equal(interactCustomer(state, c.id, 'give-can').ok, false, 'no gift farming');
  assert.equal(interactCustomer(state, c.id, 'help-checkout').ok, false, 'not queueing yet');
  const rub = interactCustomer(state, c.id, 'rub');
  assert.equal(rub.ok, true);
  assert.equal(rub.gratefulDelta, 0, 'rub is not gratitude currency');
  assert.equal(interactCustomer(state, c.id, 'rub').ok, false, 'rub cooldown');
  assert.equal(bookEntry(state, '阿珍').grateful, 1);
});

void test('shop people: repeated bumps make customer leave angry with grudge writeback', () => {
  const rng = rng32(17);
  const state = createShopState();
  const c = enterShop(
    state,
    { key: '小玉', name: '小玉', persona: 'timid', grudge: 0, grateful: 0 },
    rng,
  );
  const first = interactCustomer(state, c.id, 'bump');
  assert.equal(first.ok, true);
  assert.equal(first.grudgeDelta, 1);
  assert.equal(interactCustomer(state, c.id, 'bump').ok, false, 'bump cooldown anti-spam');
  c.bumpCdT = 0;
  const second = interactCustomer(state, c.id, 'bump');
  assert.equal(second.left, true, 'mood bottoms out -> leaves');
  assert.equal(c.phase, 'leave');
  assert.equal(bookEntry(state, '小玉').grudge, 2);
  assert.equal(bookEntry(state, '小玉').angryLeaves, 1);
});

void test('shop people: stock is real - checkout depletes, empty shelf sends browsers home, parcel restocks', () => {
  const rng = rng32(19);
  const state = createShopState();
  state.stock = 2;
  const c = enterShop(state, AZHEN, rng);
  c.items = 3;
  c.spend = 9;
  // 逛完 -> 排隊 -> 結帳（貨不夠少買）
  c.timerT = 0.01;
  tickShop(state, 0.1, { playerNear: false, stars: 0, now: 10 }, rng);
  for (let i = 0; i < 8 && c.path.length > 0; i++) arriveCustomer(state, c.id, rng);
  tickShop(state, 0.1, { playerNear: false, stars: 0, now: 11 }, rng);
  assert.equal(c.phase, 'checkout');
  state.restockT = -100; // 隔離補貨，只驗結帳扣貨
  const evs = tickShop(
    state,
    SHOP.checkoutSec + 0.1,
    { playerNear: false, stars: 0, now: 20 },
    rng,
  );
  const co = evs.find((ev) => ev.type === 'checkout');
  assert.ok(co);
  assert.equal(co.spend, 6, 'only 2 of 3 items in stock -> pays 6 not 9');
  assert.equal(state.stock, 0);
  assert.ok(evs.some((ev) => ev.type === 'stock-low'));
  // 空貨架：新客人逛完空手走
  const c2 = enterShop(state, null, rng);
  c2.timerT = 0.01;
  const evs2 = tickShop(state, 0.1, { playerNear: false, stars: 0, now: 30 }, rng);
  assert.ok(evs2.some((ev) => ev.type === 'stock-out'));
  assert.equal(c2.phase, 'leave');
  // 玩家買罐頭扣庫存、包裹訂單補貨
  state.stock = 5;
  assert.equal(consumeStock(state, 2), 2);
  assert.equal(state.stock, 3);
  state.order = { kind: 'door', customerId: null, reward: 7, state: 'carrying', expiresAt: 999 };
  assert.equal(completeOrder(state, 40, rng, 'parcel'), 7);
  assert.equal(state.stock, 3 + SHOP.parcelRestock);
});

void test('shop people: scared named customer writes grudge delta for citizen memory', () => {
  const rng = rng32(23);
  const state = createShopState();
  enterShop(state, AZHEN, rng);
  const evs = scareCustomers(state, rng);
  const scared = evs.find((ev) => ev.type === 'scared');
  assert.ok(scared);
  assert.equal(scared.citizenKey, '阿珍');
  assert.equal(scared.grudgeDelta, 1);
  assert.equal(bookEntry(state, '阿珍').scaredLeaves, 1);
});

void test('shop demand: need shapes browse/patience/items, hungry is fast and impatient', () => {
  const mk = (need: 'hungry' | 'stock-up') => {
    const state = createShopState();
    const c = spawnCustomer(state, { x: 0, z: 16 }, rng32(41), {
      ...AZHEN,
      need,
      hunger: need === 'hungry' ? 0.95 : 0.2,
    });
    assert.ok(c);
    return c;
  };
  const hungry = mk('hungry');
  const stockUp = mk('stock-up');
  assert.equal(hungry.need, 'hungry');
  assert.ok(hungry.timerT < stockUp.timerT, 'hungry browses faster');
  assert.ok(hungry.patienceT < stockUp.patienceT, 'hungry patience lower');
  assert.ok(stockUp.spend > hungry.spend, 'stock-up spends more');
});

void test('shop demand: grudge>=4 avoids shop, angry cooldown blocks then expires', () => {
  const rng = rng32(43);
  const state = createShopState();
  const hostile = { key: '老王', name: '老王', persona: 'grumpy' as const, grudge: 4, grateful: 0 };
  assert.equal(customerAvoidsShop(state, hostile), true);
  assert.equal(
    spawnCustomer(state, { x: 0, z: 16 }, rng, hostile),
    null,
    'avoidance is rule, not glue',
  );
  // 怒離冷卻：帳本冷卻中不進店，tick 遞減到期才回來
  bookEntry(state, '阿珍').cooldownRemainSec = 5;
  assert.equal(spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN), null);
  for (let i = 0; i < 60; i++)
    tickShop(state, 0.1, { playerNear: false, stars: 0, now: i * 0.1 }, rng);
  assert.ok(spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN), 'cooldown expired, returns');
});

void test('shop demand: ledger line is read aloud next visit (bumped/stock-out)', () => {
  const rng = rng32(47);
  const state = createShopState();
  const e = bookEntry(state, '阿珍');
  e.visits = 2;
  e.lastOutcome = 'bumped';
  const c = spawnCustomer(state, { x: 0, z: 16 }, rng, AZHEN);
  assert.ok(c);
  const lines: string[] = [];
  for (let i = 0; i < 8 && c.path.length > 0; i++)
    for (const ev of arriveCustomer(state, c.id, rng))
      if (ev.type === 'customer-memory-line') lines.push(ev.line ?? '');
  assert.ok(
    lines.some((l) => l.includes('上次市長撞我')),
    'customer says the ledger',
  );
});

void test('shop demand: checkout carries items home, needsMet and done report items', () => {
  const rng = rng32(53);
  const state = createShopState();
  const c = enterShop(state, { ...AZHEN, need: 'after-work', hunger: 0.8 }, rng);
  c.timerT = 0.01;
  tickShop(state, 0.1, { playerNear: false, stars: 0, now: 10 }, rng);
  for (let i = 0; i < 8 && c.path.length > 0; i++) arriveCustomer(state, c.id, rng);
  tickShop(state, 0.1, { playerNear: false, stars: 0, now: 11 }, rng);
  const evs = tickShop(
    state,
    SHOP.checkoutSec + 0.1,
    { playerNear: false, stars: 0, now: 20 },
    rng,
  );
  const co = evs.find((ev) => ev.type === 'checkout');
  assert.ok(co);
  assert.ok((co.items ?? 0) >= 1, 'bought something to carry');
  assert.equal(c.carryingItems, co.items);
  assert.ok((co.line ?? '').includes('回家'), 'after-work line says carry home');
  assert.equal(bookEntry(state, '阿珍').needsMet, 1);
  assert.equal(bookEntry(state, '阿珍').lastOutcome, 'served');
  let doneItems = -1;
  for (let i = 0; i < 8 && c.path.length > 0; i++)
    for (const ev of arriveCustomer(state, c.id, rng))
      if (ev.type === 'done') doneItems = ev.items ?? -1;
  assert.equal(doneItems, co.items, 'done still carrying the bag');
});

void test('shop demand: customers chat with each other, patience only, once per pair', () => {
  const rng = rng32(59);
  const state = createShopState();
  const a = enterShop(state, AZHEN, rng);
  const b = enterShop(
    state,
    { key: '小芬', name: '小芬', persona: 'dancer', grudge: 0, grateful: 0 },
    rng,
  );
  a.chatCdT = 0;
  b.chatCdT = 0;
  b.browseSpot = a.browseSpot; // 鄰居才聊天（距離門檻）
  a.timerT = 999;
  b.timerT = 999;
  const p0 = a.patienceT + b.patienceT;
  let chats = 0;
  for (let i = 0; i < 3000 && chats === 0; i++)
    for (const ev of tickShop(state, 0.1, { playerNear: false, stars: 0, now: i * 0.1 }, rng))
      if (ev.type === 'customer-chat') {
        chats++;
        assert.ok((ev.line ?? '').includes('小芬') || (ev.line ?? '').includes('阿珍'));
      }
  assert.equal(chats, 1, 'neighbours actually talk');
  assert.ok(a.patienceT + b.patienceT > p0, 'chat adds patience, not currency');
  assert.equal(bookEntry(state, '阿珍').chats + bookEntry(state, '小芬').chats, 2);
});

void test('shop demand: book save/restore keeps outcome/cooldown, sanitizes junk', () => {
  const state = createShopState();
  const e = bookEntry(state, '阿珍');
  e.lastOutcome = 'stock-out';
  e.cooldownRemainSec = 42;
  e.needsMet = 3;
  const restored = createShopState();
  assert.equal(
    restoreShopBook(restored, JSON.parse(JSON.stringify(serializeShopBook(state))) as unknown),
    true,
  );
  assert.equal(bookEntry(restored, '阿珍').lastOutcome, 'stock-out');
  assert.equal(bookEntry(restored, '阿珍').cooldownRemainSec, 42);
  const junk = createShopState();
  restoreShopBook(junk, {
    stock: 5,
    book: { 阿珍: { lastOutcome: 'hacked', cooldownRemainSec: 99999 } },
  });
  assert.equal(bookEntry(junk, '阿珍').lastOutcome, 'none');
  assert.ok(bookEntry(junk, '阿珍').cooldownRemainSec <= 300);
});

void test('shop demand red-team: avoidance is redeemable, gifted line survives checkout', () => {
  const rng = rng32(61);
  const state = createShopState();
  // 記仇 5 但感恩 2 -> 淨 3，不迴避（贖回路徑存在）
  const redeemed = {
    key: '老王',
    name: '老王',
    persona: 'grumpy' as const,
    grudge: 5,
    grateful: 2,
  };
  assert.equal(customerAvoidsShop(state, redeemed), false);
  assert.ok(spawnCustomer(state, { x: 0, z: 16 }, rng, redeemed));
  // 給罐頭後正常結帳：gifted 不被 served 蓋掉，下次進門講得出來且只講一次
  const s2 = createShopState();
  const c = enterShop(s2, AZHEN, rng);
  assert.equal(interactCustomer(s2, c.id, 'give-can').ok, true);
  c.timerT = 0.01;
  tickShop(s2, 0.1, { playerNear: false, stars: 0, now: 10 }, rng);
  for (let i = 0; i < 8 && c.path.length > 0; i++) arriveCustomer(s2, c.id, rng);
  tickShop(s2, 0.1, { playerNear: false, stars: 0, now: 11 }, rng);
  tickShop(s2, SHOP.checkoutSec + 0.1, { playerNear: false, stars: 0, now: 20 }, rng);
  assert.equal(bookEntry(s2, '阿珍').lastOutcome, 'gifted', 'served does not overwrite gifted');
  for (let i = 0; i < 8 && c.path.length > 0; i++) arriveCustomer(s2, c.id, rng);
  s2.customers = s2.customers.filter((o) => o.id !== c.id);
  const c2 = spawnCustomer(s2, { x: 0, z: 16 }, rng, AZHEN);
  assert.ok(c2);
  const lines: string[] = [];
  for (let i = 0; i < 8 && c2.path.length > 0; i++)
    for (const ev of arriveCustomer(s2, c2.id, rng))
      if (ev.type === 'customer-memory-line') lines.push(ev.line ?? '');
  assert.ok(
    lines.some((l) => l.includes('送我的罐頭')),
    'gifted line actually spoken',
  );
  assert.equal(bookEntry(s2, '阿珍').lastOutcome, 'none', 'said once, then page turned');
});

void test('order choice: two offers, guest pays less but grateful, urgent restocks', () => {
  const rng = rng32(4242);
  const state = createShopState();
  const azhen = enterShop(state, { ...AZHEN, grudge: 2 }, rng);
  state.orderT = 0;
  const evs = tickShop(state, 0.1, { playerNear: true, stars: 0, now: 100 }, rng);
  assert.ok(evs.some((e) => e.type === 'order-offered'));
  assert.equal(state.orderOffers.length, 2, 'urgent + guest both offered');
  const preview = orderOffersPreview(state, 100);
  assert.equal(preview.length, 2);
  assert.ok(preview.some((o) => o.flavor === 'urgent' && o.reward === 9));
  assert.ok(
    preview.some((o) => o.detail.includes('記著你的仇')),
    'preview tells relation',
  );
  // 挑指定客人單：另一單改派不記仇，送達感恩+1 進帳本
  assert.equal(acceptOrderOffer(state, 'guest', 101, 'can'), false, 'mouth full blocked');
  assert.equal(acceptOrderOffer(state, 'guest', 101, null), true);
  assert.equal(state.orderOffers.length, 0);
  assert.equal(state.memory.ordersRefused, 0, 'unchosen offer is not a refusal');
  const r = completeOrderDetailed(state, 110, rng, 'can');
  assert.equal(r.reward, SHOP.guestOrderReward);
  assert.equal(r.gratefulDelta, 1);
  assert.equal(r.citizenKey, '阿珍');
  assert.equal(bookEntry(state, '阿珍').ordersReceived, 1);
  // 同一人冷卻內再送：只有工錢，感恩不農
  state.order = {
    kind: 'queue',
    customerId: azhen.id,
    reward: 5,
    state: 'carrying',
    expiresAt: 999,
    flavor: 'guest',
    customerName: '阿珍',
    customerKey: '阿珍',
  };
  const r2 = completeOrderDetailed(state, 120, rng, 'can');
  assert.equal(r2.reward, 5);
  assert.equal(r2.gratefulDelta, 0, 'grateful cooldown blocks farming same guest');
  // 急單：工錢 9 + 補貨，下一單間隔等比拉長
  state.stock = 10;
  state.order = {
    kind: 'door',
    customerId: null,
    reward: 9,
    state: 'carrying',
    expiresAt: 999,
    flavor: 'urgent',
  };
  const r3 = completeOrderDetailed(state, 130, rng, 'parcel');
  assert.equal(r3.reward, 9);
  assert.equal(state.stock, 10 + SHOP.parcelRestock);
  assert.ok(state.orderT >= SHOP.orderIntervalMin * (9 / 7), 'urgent interval scaled');
});

void test('order choice: refuse/ignore enter clerk memory, streak 3 pauses offers', () => {
  const rng = rng32(777);
  const state = createShopState();
  enterShop(state, AZHEN, rng);
  const offer = (now: number) => {
    state.orderT = 0;
    tickShop(state, 0.1, { playerNear: true, stars: 0, now }, rng);
    assert.ok(state.orderOffers.length > 0, 'offers shouted');
  };
  offer(0);
  const refused = refuseOrderOffers(state, 1, rng);
  assert.ok(refused.ok && refused.line.includes('記住'));
  assert.equal(state.memory.ordersRefused, 1);
  assert.equal(state.memory.orderRefuseStreak, 1);
  // 裝沒聽見：兩單都過期（玩家在附近）
  offer(100);
  // 在店內聽滿 20 秒以上才算裝沒聽見（路過不算）
  for (let now = 100.5; now <= 130; now += 0.5)
    tickShop(state, 0.5, { playerNear: true, stars: 0, now }, rng);
  const evs = tickShop(state, 0.1, { playerNear: true, stars: 0, now: 200 }, rng);
  assert.ok(evs.some((e) => e.type === 'order-ignored'));
  assert.equal(state.memory.ordersIgnored, 1);
  assert.equal(state.memory.orderRefuseStreak, 2);
  // 第三次拒：阿珠暫時不喊，間隔拉到冷卻
  offer(300);
  refuseOrderOffers(state, 301, rng);
  assert.equal(state.memory.orderRefuseStreak, 3);
  assert.equal(state.orderT, SHOP.orderRefuseCooldownSec);
  // 完成一單歸零連續紀錄；記憶存檔跨場次
  state.order = {
    kind: 'door',
    customerId: null,
    reward: 9,
    state: 'carrying',
    expiresAt: 999,
    flavor: 'urgent',
  };
  completeOrderDetailed(state, 310, rng, 'parcel');
  assert.equal(state.memory.orderRefuseStreak, 0);
  const saved = serializeClerkMemory(state.memory, 310);
  const restored = createShopState();
  assert.ok(restoreClerkMemory(restored, saved, 0));
  assert.equal(restored.memory.ordersRefused, 2);
  assert.equal(restored.memory.ordersIgnored, 1);
  // 急單先過期、客人單還在：不算忽略
  const s2 = createShopState();
  enterShop(s2, AZHEN, rng);
  s2.orderT = 0;
  tickShop(s2, 0.1, { playerNear: true, stars: 0, now: 0 }, rng);
  const evs2 = tickShop(s2, 0.1, { playerNear: true, stars: 0, now: 50 }, rng);
  assert.ok(evs2.some((e) => e.type === 'order-offer-expired'));
  assert.equal(s2.orderOffers.length, 1, 'guest offer survives urgent expiry');
  assert.equal(s2.memory.ordersIgnored, 0);
  // 玩家不在附近過期不記忽略（沒聽見不是裝沒聽見）
  const evs3 = tickShop(s2, 0.1, { playerNear: false, stars: 0, now: 100 }, rng);
  assert.ok(!evs3.some((e) => e.type === 'order-ignored'));
  assert.equal(s2.memory.ordersIgnored, 0);
});

void test('order choice: guest leaving is not ignoring, cooldown guest not offered', () => {
  const rng = rng32(31337);
  const state = createShopState();
  const c = enterShop(state, AZHEN, rng);
  state.orderT = 0;
  tickShop(state, 0.1, { playerNear: true, stars: 0, now: 0 }, rng);
  assert.equal(state.orderOffers.length, 2);
  // 急單先過期，客人接著離店：不記忽略、不加 streak
  tickShop(state, 0.1, { playerNear: true, stars: 0, now: 50 }, rng);
  assert.equal(state.orderOffers.length, 1);
  c.phase = 'leave';
  const evs = tickShop(state, 0.1, { playerNear: true, stars: 0, now: 51 }, rng);
  assert.ok(!evs.some((e) => e.type === 'order-ignored'));
  assert.equal(state.memory.ordersIgnored, 0);
  assert.equal(state.memory.orderRefuseStreak, 0);
  // 感恩冷卻中的客人不再被指定（不湊假抉擇），只喊急單
  const s2 = createShopState();
  enterShop(s2, AZHEN, rng);
  bookEntry(s2, '阿珍').orderGratefulCooldownRemainSec = 600;
  s2.orderT = 0;
  tickShop(s2, 0.1, { playerNear: true, stars: 0, now: 0 }, rng);
  assert.equal(s2.orderOffers.length, 1);
  assert.equal(s2.orderOffers[0]?.flavor, 'urgent');
  // 拒單冷卻存檔：重整不繞過
  const s3 = createShopState();
  s3.memory.orderRefuseStreak = 3;
  s3.orderT = 300;
  const saved = serializeClerkMemory(s3.memory, 0, s3.orderT);
  const restored = createShopState();
  assert.ok(restoreClerkMemory(restored, saved, 0));
  assert.equal(restored.orderT, 300);
});
