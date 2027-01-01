import assert from 'node:assert/strict';
import test from 'node:test';
import { interiorDef } from '../src/systems/interiors.js';
import {
  FORTUNES,
  TEMPLE,
  TEMPLE_LAYOUT,
  acknowledgeWish,
  arriveWorshipper,
  canInterpret,
  createTempleState,
  deferWorshipperSpawn,
  interpretFortune,
  interpretPreview,
  interactWorshipper,
  makeWish,
  noteIntentAbandoned,
  noteIntentDone,
  noteWishEvent,
  repayReward,
  repayWish,
  restoreTempleBook,
  scareWorshippers,
  serializeTempleBook,
  spawnWorshipper,
  templeBookEntry,
  tickTemple,
  wishCapsTarget,
  wishConditionMet,
  worshipperAvoidsTemple,
  worshipperById,
  worshippersInside,
  type TempleEvent,
  type TempleState,
  type Worshipper,
  type WorshipperIdentity,
} from '../src/systems/temple.js';

function rng32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wishState = (s: TempleState) => s.playerWish?.state;
const ident = (
  name: string,
  persona: WorshipperIdentity['persona'] = 'foodie',
  grudge = 0,
  grateful = 0,
): WorshipperIdentity => ({ key: name, name, persona, grudge, grateful });

/** 身體模擬：朝 path[0] 走，到站呼叫 arriveWorshipper（同 live 契約）。 */
function simulate(
  state: TempleState,
  seconds: number,
  rng: () => number,
  insideStars = 0,
): TempleEvent[] {
  const all: TempleEvent[] = [];
  const bodies = new Map<number, { x: number; z: number }>();
  const dt = 0.25;
  for (let t = 0; t < seconds; t += dt) {
    all.push(...tickTemple(state, dt, { stars: insideStars, playerInsideStars: insideStars }, rng));
    for (const ev of all.splice(0)) {
      if (ev.type === 'want-worshipper') {
        const w = spawnWorshipper(state, rng);
        if (!w) deferWorshipperSpawn(state, 5);
      }
      all.push(ev);
    }
    for (const w of [...state.worshippers]) {
      let body = bodies.get(w.id);
      if (!body) {
        body = { x: TEMPLE_LAYOUT.stagingOut.x, z: TEMPLE_LAYOUT.stagingOut.z + 6 };
        bodies.set(w.id, body);
      }
      const target = w.path[0];
      if (!target) continue;
      const dx = target.x - body.x;
      const dz = target.z - body.z;
      const dist = Math.hypot(dx, dz);
      const step = 5.4 * dt;
      if (dist <= step) {
        body.x = target.x;
        body.z = target.z;
        all.push(...arriveWorshipper(state, w.id, rng));
      } else {
        body.x += (dx / dist) * step;
        body.z += (dz / dist) * step;
      }
    }
  }
  return all;
}

/** 把一位香客推進到等解籤（身體瞬移到每個路徑點）。 */
function toInterpret(state: TempleState, w: Worshipper, rng: () => number): void {
  for (let guard = 0; guard < 400 && w.phase !== 'interpret'; guard++) {
    if (w.path.length > 0) arriveWorshipper(state, w.id, rng);
    else tickTemple(state, 0.5, { stars: 0 }, rng);
  }
  assert.equal(w.phase, 'interpret');
  assert.ok(w.fortune);
}

void test('佈局對齊 interiors temple def（蒲團/香爐/籤筒位置）', () => {
  const def = interiorDef('temple');
  assert.equal(def.doorX, TEMPLE_LAYOUT.doorX);
  const cushions = def.furniture.filter((f) => f.kind === 'cushion');
  assert.equal(cushions.length, TEMPLE_LAYOUT.cushions.length);
  for (const c of TEMPLE_LAYOUT.cushions)
    assert.ok(
      cushions.some((f) => f.x === c.x && f.z === c.z),
      `蒲團 ${String(c.x)},${String(c.z)}`,
    );
  const incense = def.furniture.find((f) => f.kind === 'incense');
  assert.deepEqual({ x: incense?.x, z: incense?.z }, { ...TEMPLE_LAYOUT.incense });
  const fortuneSpot = def.spots.find((s) => s.id === 'fortune');
  assert.deepEqual({ x: fortuneSpot?.x, z: fortuneSpot?.z }, { ...TEMPLE_LAYOUT.fortuneStand });
});

void test('籤有後果：四類籤對應四個真的去向，done 事件帶 nextIntent', () => {
  assert.equal(FORTUNES.treat.intent, 'eatery');
  assert.equal(FORTUNES.stock.intent, 'shop');
  assert.equal(FORTUNES.rub.intent, 'rub');
  assert.equal(FORTUNES.calm.intent, 'home');
  // 跑完整循環：每位拜完的香客離廟都有去向，且去向與籤一致
  const state = createTempleState();
  const events = simulate(state, 900, rng32(7));
  const drawn = events.filter((e) => e.type === 'fortune-drawn');
  const done = events.filter((e) => e.type === 'done' && e.fortune !== undefined);
  assert.ok(drawn.length >= 10, `抽籤 ${String(drawn.length)} 次`);
  assert.ok(done.length >= 8, `拜完離廟 ${String(done.length)} 位`);
  for (const ev of done) {
    assert.ok(ev.nextIntent, 'done 必須帶去向');
    assert.ok(ev.fortune);
    assert.equal(ev.nextIntent, FORTUNES[ev.fortune].intent);
  }
  const intents = new Set(done.map((e) => e.nextIntent));
  assert.ok(intents.size >= 3, `去向多樣性 ${[...intents].join(',')}`);
});

void test('玩家不在廟也照跑：平均廟內人數合理、不超過上限', () => {
  const state = createTempleState();
  const rng = rng32(11);
  let insideSum = 0;
  let samples = 0;
  let maxInside = 0;
  for (let t = 0; t < 1200; t += 5) {
    simulate(state, 5, rng);
    const inside = worshippersInside(state);
    insideSum += inside;
    samples++;
    maxInside = Math.max(maxInside, inside);
    assert.ok(state.worshippers.length <= TEMPLE.maxWorshippers);
  }
  const avg = insideSum / samples;
  assert.ok(avg > 0.8 && avg < 4.5, `平均廟內 ${avg.toFixed(2)} 人`);
  assert.ok(maxInside >= 2, '廟裡真的有人');
  assert.ok(state.stats.completed >= 15, `拜完 ${String(state.stats.completed)} 位`);
});

void test('客滿：蒲團+排隊位滿了 spawn 回 null，排隊遞補先來後到', () => {
  const state = createTempleState();
  const rng = rng32(3);
  const spawned: Worshipper[] = [];
  for (let i = 0; i < 8; i++) {
    const w = spawnWorshipper(state, rng, ident(`香客${String(i)}`));
    if (w) spawned.push(w);
  }
  // 2 蒲團 + 2 排隊 = 4 位，第五位客滿離開（不硬塞）
  assert.equal(spawned.length, 4);
  assert.equal(spawned.filter((w) => w.cushion >= 0).length, 2);
  assert.equal(spawned.filter((w) => w.queueSpot >= 0).length, 2);
  // 蒲團的人起身抽籤後，排最久的遞補
  const kneeler = spawned[0];
  assert.ok(kneeler);
  toInterpret(state, kneeler, rng);
  const queued = spawned.filter((w) => w.queueSpot >= 0);
  for (const q of queued) {
    q.entered = true;
    q.phase = 'queue';
    q.arrived = true;
    q.path = [];
  }
  const [firstQueued, secondQueued] = queued;
  assert.ok(firstQueued && secondQueued);
  firstQueued.phaseT = 30;
  secondQueued.phaseT = 5;
  const events = tickTemple(state, 0.1, { stars: 0 }, rng);
  const advance = events.find((e) => e.type === 'queue-advance');
  assert.ok(advance, '有人遞補蒲團');
  assert.equal(advance.worshipperId, firstQueued.id);
});

void test('排隊等太久離開：queue-left + 冷卻，改天再來', () => {
  const state = createTempleState();
  const rng = rng32(5);
  spawnWorshipper(state, rng, ident('甲'));
  spawnWorshipper(state, rng, ident('乙'));
  const waiter = spawnWorshipper(state, rng, ident('丙', 'grumpy'));
  assert.ok(waiter);
  waiter.entered = true;
  waiter.phase = 'queue';
  waiter.arrived = true;
  waiter.path = [];
  waiter.queuePatienceT = 0.1;
  const events = tickTemple(state, 0.25, { stars: 0 }, rng);
  assert.ok(events.some((e) => e.type === 'queue-left' && e.worshipperId === waiter.id));
  assert.equal(waiter.phase, 'leave');
  assert.ok(templeBookEntry(state, '丙').cooldownRemainSec > 0);
  assert.equal(templeBookEntry(state, '丙').lastOutcome, 'queue-left');
});

void test('解籤順籤而行：他真的去做（nextIntent）+ 感恩 + 帳本記好', () => {
  const state = createTempleState();
  const rng = rng32(21);
  const w = spawnWorshipper(state, rng, ident('阿明', 'foodie'));
  assert.ok(w);
  toInterpret(state, w, rng);
  assert.ok(canInterpret(state, w.id));
  const r = interpretFortune(state, w.id, 'follow');
  assert.ok(r.ok);
  assert.equal(r.gratefulDelta, 0, '順籤感恩不先結算，做完才入帳');
  assert.ok(w.fortune);
  assert.equal(r.nextIntent, FORTUNES[w.fortune].intent);
  assert.equal(w.phase, 'leave');
  const entry = templeBookEntry(state, '阿明');
  assert.equal(entry.interpretGood, 0, '還沒做完不記解得好');
  assert.equal(entry.pendingGrateful, 1);
  assert.equal(entry.pendingIntent, FORTUNES[w.fortune].intent);
  assert.equal(entry.intentsDone, 0);
  // 真完成才結算
  const done = noteIntentDone(state, '阿明', FORTUNES[w.fortune].intent);
  assert.ok(done.ok);
  assert.equal(done.gratefulDelta, 1);
  assert.equal(entry.interpretGood, 1);
  assert.equal(entry.intentsDone, 1);
  // 每趟一次 + 全域冷卻防刷
  assert.equal(interpretFortune(state, w.id, 'follow').ok, false);
  const w2 = spawnWorshipper(state, rng, ident('小花', 'dancer'));
  assert.ok(w2);
  toInterpret(state, w2, rng);
  assert.equal(canInterpret(state, w2.id), false, '解籤冷卻中標籤不承諾');
  assert.equal(interpretFortune(state, w2.id, 'follow').reason, 'cooldown');
});

void test('解籤勸放下：留下來聊不去做，人格決定關係（膽小感激/愛現不爽）', () => {
  for (const [persona, grateful, grudge] of [
    ['timid', 1, 0],
    ['showoff', 0, 1],
  ] as const) {
    const state = createTempleState();
    const rng = rng32(31);
    const w = spawnWorshipper(state, rng, ident('某人', persona));
    assert.ok(w);
    toInterpret(state, w, rng);
    const r = interpretFortune(state, w.id, 'let-go');
    assert.ok(r.ok);
    assert.equal(r.gratefulDelta, grateful, persona);
    assert.equal(r.grudgeDelta, grudge, persona);
    assert.equal(w.phase, 'chat', '留下來聊，不是離開去做');
    // 聊完回家（不去籤的去向）
    const events = simulate(state, 30, rng);
    const done = events.find((e) => e.type === 'done' && e.worshipperId === w.id);
    assert.equal(done?.nextIntent, 'home');
    const entry = templeBookEntry(state, '某人');
    assert.equal(entry.chats, 1);
    assert.equal(entry.lastOutcome, 'let-go');
    if (persona === 'timid') assert.equal(entry.interpretGood, 1);
    else assert.equal(entry.interpretBad, 1);
  }
});

void test('沒人解籤：窗口過了自己照籤走，去向照樣改變', () => {
  const state = createTempleState();
  const rng = rng32(41);
  const w = spawnWorshipper(state, rng, ident('阿國', 'grumpy'));
  assert.ok(w);
  toInterpret(state, w, rng);
  w.interpretT = 0.1;
  const events = tickTemple(state, 0.25, { stars: 0 }, rng);
  const self = events.find((e) => e.type === 'self-follow');
  assert.ok(self);
  assert.ok(w.fortune);
  assert.equal(self.nextIntent, FORTUNES[w.fortune].intent);
  assert.equal(w.phase, 'leave');
});

void test('愛現抽到下籤不認帳重抽一次，第二次為準；其他人格不重抽', () => {
  // 找一個會讓愛現先抽到 calm 的 rng 種子序列：直接掃種子
  let redrawSeen = false;
  for (let seed = 1; seed < 60 && !redrawSeen; seed++) {
    const state = createTempleState();
    const rng = rng32(seed);
    const w = spawnWorshipper(state, rng, ident('愛現仔', 'showoff'));
    assert.ok(w);
    const events: TempleEvent[] = [];
    for (let guard = 0; guard < 400 && w.phase !== 'interpret'; guard++) {
      if (w.path.length > 0) events.push(...arriveWorshipper(state, w.id, rng));
      else events.push(...tickTemple(state, 0.5, { stars: 0 }, rng));
    }
    if (events.some((e) => e.type === 'redraw')) {
      redrawSeen = true;
      assert.equal(w.redrawn, true);
      assert.equal(templeBookEntry(state, '愛現仔').redraws, 1);
      assert.ok(w.fortune, '重抽後有籤');
    }
  }
  assert.ok(redrawSeen, '掃種子應出現重抽');
  // 膽小抽到 calm 是常態，不重抽
  const state = createTempleState();
  const events = simulate(state, 600, rng32(99));
  assert.ok(events.filter((e) => e.type === 'fortune-drawn').length > 0);
  for (const w of state.worshippers) assert.equal(w.redrawn, w.persona === 'showoff' && w.redrawn);
});

void test('記仇拒絕解籤（淨記仇>=3）與迴避進廟（>=4）', () => {
  const state = createTempleState();
  const rng = rng32(51);
  const w = spawnWorshipper(state, rng, ident('結仇的', 'grumpy', 3, 0));
  assert.ok(w, '淨記仇 3 還進廟');
  toInterpret(state, w, rng);
  assert.equal(canInterpret(state, w.id), false);
  const r = interpretFortune(state, w.id, 'follow');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'refused');
  assert.equal(w.phase, 'interpret', '被拒絕不改變他的流程');
  // 淨記仇 4 直接不來
  assert.equal(worshipperAvoidsTemple(state, ident('更仇的', 'grumpy', 4, 0)), true);
  assert.equal(spawnWorshipper(state, rng, ident('更仇的', 'grumpy', 4, 0)), null);
  // 感恩可贖回：記仇 4 感恩 2 淨 2 就來
  assert.equal(worshipperAvoidsTemple(state, ident('贖回的', 'grumpy', 4, 2)), false);
});

void test('通緝拒絕解籤（1 星）與嚇跑清場（2 星）+ 目擊', () => {
  const state = createTempleState();
  const rng = rng32(61);
  const w = spawnWorshipper(state, rng, ident('香客甲', 'dancer'));
  assert.ok(w);
  toInterpret(state, w, rng);
  const witnessEv = tickTemple(state, 0.1, { stars: 1, playerInsideStars: 1 }, rng);
  assert.ok(
    witnessEv.some((e) => e.type === 'witnessed'),
    '1 星在廟內被香客目擊',
  );
  assert.equal(canInterpret(state, w.id), false);
  assert.equal(interpretFortune(state, w.id, 'follow').reason, 'wanted');
  // 2 星進廟：香客嚇跑、記仇寫回
  const events = tickTemple(state, 0.1, { stars: 2, playerInsideStars: 2 }, rng);
  assert.ok(events.some((e) => e.type === 'scared' && e.worshipperId === w.id));
  assert.equal(w.phase, 'leave');
  const scared = events.find((e) => e.type === 'scared');
  assert.equal(scared?.grudgeDelta, 1);
  // scareWorshippers：還沒進門的不記仇直接取消
  const state2 = createTempleState();
  const w2 = spawnWorshipper(state2, rng, ident('還沒進門', 'foodie'));
  assert.ok(w2);
  const ev2 = scareWorshippers(state2, rng);
  assert.ok(ev2.some((e) => e.type === 'done' && e.worshipperId === w2.id));
  assert.ok(!ev2.some((e) => e.type === 'scared'));
});

void test('衝撞香客記仇寫回帳本；膽小被撞嚇跑', () => {
  const state = createTempleState();
  const rng = rng32(71);
  const timid = spawnWorshipper(state, rng, ident('膽小鬼', 'timid'));
  const grumpy = spawnWorshipper(state, rng, ident('暴躁哥', 'grumpy'));
  assert.ok(timid && grumpy);
  for (const w of [timid, grumpy]) {
    w.entered = true;
    w.phase = 'kneel';
    w.arrived = true;
    w.path = [];
  }
  const r1 = interactWorshipper(state, timid.id, 'bump');
  assert.ok(r1.ok && r1.left, '膽小被撞嚇跑');
  assert.equal(r1.grudgeDelta, 1);
  assert.equal(templeBookEntry(state, '膽小鬼').bumps, 1);
  assert.equal(timid.phase, 'leave');
  const r2 = interactWorshipper(state, grumpy.id, 'bump');
  assert.ok(r2.ok && !r2.left, '暴躁哥先忍一次');
  assert.equal(r2.grudgeDelta, 1);
  grumpy.bumpCdT = 0;
  const r3 = interactWorshipper(state, grumpy.id, 'bump');
  assert.ok(r3.left, '再撞就怒離');
  assert.equal(templeBookEntry(state, '暴躁哥').bumps, 2);
});

void test('許願市民吃飽：條件達成→還願領獎勵+目擊感恩；未達成過期廟公伯講', () => {
  const state = createTempleState();
  const rng = rng32(81);
  const witness = spawnWorshipper(state, rng, ident('目擊者', 'dancer'));
  assert.ok(witness);
  witness.entered = true;
  witness.phase = 'kneel';
  const made = makeWish(state, 'fed', 5, 40);
  assert.ok(made.ok);
  assert.equal(made.cost, 5);
  assert.equal(makeWish(state, 'caps', 0, 40).reason, 'active', '同時只能一個願');
  assert.deepEqual(noteWishEvent(state, { eateryPaid: 1 }), []);
  const fulfilled = noteWishEvent(state, { eateryPaid: 1 });
  assert.ok(fulfilled.some((e) => e.type === 'wish-fulfilled'));
  const repay = repayWish(state, [{ key: '目擊者', name: '目擊者', dist: 5 }]);
  assert.ok(repay.ok);
  assert.equal(repay.capsBack, 2, '退一半不到');
  assert.equal(repay.happiness, 4);
  assert.equal(repay.witnessKey, '目擊者');
  assert.equal(state.playerWish, null);
  assert.equal(makeWish(state, 'fed', 0, 40).reason, 'cooldown', '還願後冷卻防刷');
  // 過期
  const state2 = createTempleState();
  makeWish(state2, 'fed', 20, 40);
  tickTemple(state2, 241, { stars: 0 }, rng);
  assert.equal(wishState(state2), 'expired');
  assert.equal(repayWish(state2).ok, false, '沒達成不能還願領獎');
  const ack = acknowledgeWish(state2);
  assert.ok(ack.ok && ack.line.includes('廟公伯'));
  assert.equal(state2.playerWish, null);
});

void test('許願全城平安：撐滿期限達成；通緝或怒離立刻破戒', () => {
  const rng = rng32(91);
  const ok = createTempleState();
  makeWish(ok, 'peace', 0, 0);
  tickTemple(ok, 100, { stars: 0 }, rng);
  assert.equal(wishState(ok), 'active');
  tickTemple(ok, 141, { stars: 0 }, rng);
  assert.equal(wishState(ok), 'fulfilled');
  assert.ok(ok.playerWish);
  assert.ok(wishConditionMet(ok.playerWish));
  const broken = createTempleState();
  makeWish(broken, 'peace', 5, 40);
  const ev = noteWishEvent(broken, { angryLeaves: 1 });
  assert.ok(ev.some((e) => e.type === 'wish-broken'));
  assert.equal(wishState(broken), 'broken');
  const wanted = createTempleState();
  makeWish(wanted, 'peace', 0, 0);
  tickTemple(wanted, 0.1, { stars: 1, playerInsideStars: 1 }, rng);
  assert.equal(wishState(wanted), 'broken', '通緝進廟破平安願');
});

void test('許願罐蓋自來：淨賺門檻隨香油錢提高，達成才還願', () => {
  assert.equal(wishCapsTarget(0), 10);
  assert.equal(wishCapsTarget(5), 15);
  assert.equal(wishCapsTarget(20), 30);
  const state = createTempleState();
  makeWish(state, 'caps', 20, 100);
  noteWishEvent(state, { netCapsDelta: 29 });
  assert.equal(wishState(state), 'active');
  noteWishEvent(state, { netCapsDelta: -5 });
  noteWishEvent(state, { netCapsDelta: 6 });
  assert.equal(wishState(state), 'fulfilled', '淨賺 30 達門檻');
  const repay = repayWish(state);
  assert.equal(repay.capsBack, 10);
  assert.equal(repay.happiness, 7);
  // 罐蓋不夠添香油錢
  const poor = createTempleState();
  assert.equal(makeWish(poor, 'caps', 20, 10).reason, 'caps');
  assert.equal(makeWish(poor, 'caps', 7, 100).reason, 'offering', '香油錢只收 0/5/20');
});

void test('香油錢經濟上限（退化模擬）：許願永遠是 sink，刷不回本', () => {
  // 最有利退化策略：每次都達成、立刻還願、冷卻一過就再許
  for (const offering of [0, 5, 20]) {
    const reward = repayReward(offering);
    assert.ok(reward.capsBack < offering || offering === 0, `offering ${String(offering)}`);
    assert.ok(reward.capsBack <= offering / 2);
  }
  const state = createTempleState();
  const rng = rng32(101);
  let caps = 1000;
  let happiness = 0;
  for (let round = 0; round < 50; round++) {
    const made = makeWish(state, 'fed', 20, caps);
    assert.ok(made.ok);
    caps -= made.cost;
    noteWishEvent(state, { eateryPaid: 2 });
    const repay = repayWish(state);
    assert.ok(repay.ok);
    caps += repay.capsBack;
    happiness += repay.happiness;
    tickTemple(state, TEMPLE.wishCooldownSec + 1, { stars: 0 }, rng);
  }
  assert.equal(caps, 1000 - 50 * 10, '每輪淨虧 10，刷 50 輪只會越刷越窮');
  assert.ok(happiness > 0, '幸福是唯一正收益，且有冷卻封頂');
  assert.equal(state.stats.offeringsTotal, 1000);
  assert.equal(state.stats.repayCapsTotal, 500);
});

void test('廟公伯帳本：來訪/籤/願/還願與否跨場次存檔往返，壞存檔不炸', () => {
  const state = createTempleState();
  const rng = rng32(111);
  const w = spawnWorshipper(state, rng, ident('常客伯', 'sleepy'));
  assert.ok(w);
  w.wish = 'fed';
  toInterpret(state, w, rng);
  w.fortune = 'treat'; // 固定籤向測結算（去小吃店）
  interpretFortune(state, w.id, 'follow');
  const entry = templeBookEntry(state, '常客伯');
  assert.equal(entry.lastWish, 'fed');
  assert.equal(entry.wishFulfilled, false, '到店門口不算，帳本不先結算');
  assert.equal(entry.intentsDone, 0);
  // 籤的去向真的完成（去小吃店吃完 paid）→ 願成真
  const done = noteIntentDone(state, '常客伯', 'eatery');
  assert.ok(done.ok && done.fulfilled);
  assert.equal(entry.wishFulfilled, true);
  assert.equal(entry.intentsDone, 1);
  makeWish(state, 'caps', 5, 40);
  noteWishEvent(state, { netCapsDelta: 3 });
  const saved = serializeTempleBook(state);
  const restored = createTempleState();
  assert.equal(restoreTempleBook(restored, JSON.parse(JSON.stringify(saved))), true);
  assert.deepEqual(restored.book['常客伯'], entry);
  assert.ok(restored.playerWish);
  assert.equal(restored.playerWish.kind, 'caps');
  assert.equal(restored.playerWish.netCaps, 3);
  assert.equal(restoreTempleBook(restored, null), false);
  assert.equal(restoreTempleBook(restored, 'garbage'), false);
  assert.equal(restoreTempleBook(restored, { book: { 壞人: 'x', 半壞: { visits: -3 } } }), true);
  assert.equal(restored.book['半壞']?.visits, 0);
});

void test('帳本被讀：上次還願成真/被撞/勸放下，下次進門講出來', () => {
  const state = createTempleState();
  const rng = rng32(121);
  const entry = templeBookEntry(state, '回頭客');
  entry.visits = 2;
  entry.lastWish = 'peace';
  entry.wishFulfilled = true;
  const w = spawnWorshipper(state, rng, ident('回頭客', 'timid'));
  assert.ok(w);
  const events: TempleEvent[] = [];
  for (let guard = 0; guard < 20 && !w.entered; guard++)
    events.push(...arriveWorshipper(state, w.id, rng));
  const mem = events.find((e) => e.type === 'memory-line');
  assert.ok(mem?.line?.includes('還願') === true, mem?.line);
  assert.ok(worshipperById(state, w.id));
});

void test('負向：意圖未完成不記 wishFulfilled，錯意圖/放棄不結算感恩', () => {
  const state = createTempleState();
  const rng = rng32(201);
  const w = spawnWorshipper(state, rng, ident('未完成', 'foodie'));
  assert.ok(w);
  w.wish = 'fed';
  toInterpret(state, w, rng);
  w.fortune = 'treat';
  interpretFortune(state, w.id, 'follow');
  const entry = templeBookEntry(state, '未完成');
  assert.equal(entry.wishFulfilled, false);
  assert.equal(noteIntentDone(state, '未完成', 'shop').ok, false, '錯意圖不結算');
  assert.equal(entry.intentsDone, 0);
  assert.equal(entry.pendingGrateful, 1, '掛帳還在');
  assert.ok(noteIntentAbandoned(state, '未完成', 'eatery'));
  assert.equal(entry.pendingGrateful, 0, '放棄感恩作廢');
  assert.equal(noteIntentDone(state, '未完成', 'eatery').ok, false, '放棄後補報不算');
  assert.equal(entry.wishFulfilled, false);
});

void test('負向：每人解籤冷卻——同一市民冷卻內再解籤不給感恩', () => {
  const state = createTempleState();
  const rng = rng32(211);
  const w = spawnWorshipper(state, rng, ident('常被解', 'timid'));
  assert.ok(w);
  toInterpret(state, w, rng);
  const r1 = interpretFortune(state, w.id, 'let-go');
  assert.equal(r1.gratefulDelta, 1, '第一次勸放下感激');
  const entry = templeBookEntry(state, '常被解');
  assert.ok(entry.interpretCooldownRemainSec > 0);
  // 清掉其他冷卻讓他再來一趟，只剩每人解籤冷卻擋感恩
  entry.cooldownRemainSec = 0;
  state.interpretCdT = 0;
  state.worshippers = state.worshippers.filter((o) => o.id !== w.id);
  const w2 = spawnWorshipper(state, rng, ident('常被解', 'timid'));
  assert.ok(w2);
  toInterpret(state, w2, rng);
  const preview = interpretPreview(state, w2.id);
  assert.equal(preview?.followLine.includes('不給感恩'), true, preview?.followLine);
  const r2 = interpretFortune(state, w2.id, 'follow');
  assert.ok(r2.ok);
  assert.equal(entry.pendingGrateful, 0, '冷卻中順籤不掛感恩');
  assert.ok(r2.line.includes('不記感恩'), r2.line);
});

void test('負向：通緝中許平安願被擋、不收香油錢；怒離破戒講明誰在哪', () => {
  const state = createTempleState();
  const blocked = makeWish(state, 'peace', 5, 40, 1);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'wanted');
  assert.equal(blocked.cost, 0);
  assert.equal(state.playerWish, null, '沒收錢也沒立刻破戒的願');
  assert.ok(makeWish(state, 'peace', 5, 40, 0).ok);
  const ev = noteWishEvent(state, {
    angryLeaves: 1,
    angryWho: '阿珠的客人',
    angryWhere: '超商貨架前',
  });
  const broken = ev.find((e) => e.type === 'wish-broken');
  assert.equal(broken?.line?.includes('阿珠的客人'), true, broken?.line);
  assert.equal(broken.line.includes('超商貨架前'), true, broken.line);
});

void test('存檔往返：願望進度（remainSec/eateryPaid/netCaps）與 interpretCdT 保留', () => {
  const state = createTempleState();
  makeWish(state, 'fed', 5, 40);
  noteWishEvent(state, { eateryPaid: 1, netCapsDelta: 7 });
  assert.ok(state.playerWish);
  state.playerWish.remainSec = 123.5;
  state.interpretCdT = 17;
  const restored = createTempleState();
  assert.equal(
    restoreTempleBook(restored, JSON.parse(JSON.stringify(serializeTempleBook(state)))),
    true,
  );
  assert.ok(restored.playerWish);
  assert.equal(restored.playerWish.remainSec, 123.5, '期限不重置');
  assert.equal(restored.playerWish.eateryPaid, 1);
  assert.equal(restored.playerWish.netCaps, 7);
  assert.equal(restored.interpretCdT, 17, '解籤冷卻不重置');
});

void test('解籤預覽：人格線索與兩邊後果先講清（記仇明說、做完才感恩）', () => {
  const state = createTempleState();
  const rng = rng32(221);
  const w = spawnWorshipper(state, rng, ident('愛現仔', 'showoff'));
  assert.ok(w);
  toInterpret(state, w, rng);
  const preview = interpretPreview(state, w.id);
  assert.ok(preview);
  assert.ok(preview.personaClue.includes('愛現'));
  assert.ok(preview.followLine.includes('做完才感恩'));
  assert.ok(preview.letGoLine.includes('記仇 +1'), preview.letGoLine);
  assert.ok(preview.letGoLine.includes('情報'));
});

void test('勸放下情報聊完才給；玩家走開提前結束不給情報', () => {
  const rng = rng32(231);
  const state = createTempleState();
  const w = spawnWorshipper(state, rng, ident('聊聊', 'dancer'));
  assert.ok(w);
  toInterpret(state, w, rng);
  interpretFortune(state, w.id, 'let-go', { intelLine: '跟你說，超商貨架快空了' });
  const events = simulate(state, 30, rng);
  assert.ok(
    events.some((e) => e.type === 'chat-line' && e.line?.includes('貨架快空') === true),
    '陪聊到底拿到情報',
  );
  const state2 = createTempleState();
  const w2 = spawnWorshipper(state2, rng, ident('被放生', 'dancer'));
  assert.ok(w2);
  toInterpret(state2, w2, rng);
  interpretFortune(state2, w2.id, 'let-go', { intelLine: '跟你說，超商貨架快空了' });
  const ev2 = tickTemple(state2, 0.25, { stars: 0, playerNearTemple: false }, rng);
  assert.equal(w2.phase, 'leave', '玩家不在場陪聊提前結束');
  assert.ok(!ev2.some((e) => e.line?.includes('貨架快空') === true), '沒聊完不給情報');
  assert.ok(ev2.some((e) => e.line?.includes('走開') === true));
});

void test('還願目擊須近距離：遠目擊者不算、台詞不說市民都看在眼裡', () => {
  const state = createTempleState();
  const rng = rng32(241);
  const w = spawnWorshipper(state, rng, ident('遠遠的', 'dancer'));
  assert.ok(w);
  w.entered = true;
  w.phase = 'kneel';
  makeWish(state, 'fed', 0, 0);
  noteWishEvent(state, { eateryPaid: 2 });
  const repay = repayWish(state, [{ key: '遠遠的', name: '遠遠的', dist: 30 }]);
  assert.ok(repay.ok);
  assert.equal(repay.witnessKey, undefined);
  assert.ok(!repay.line.includes('看在眼裡'), repay.line);
});

void test('解籤 modal 凍結上限 30 秒後窗口照走；人已離開台詞正確', () => {
  const state = createTempleState();
  const rng = rng32(251);
  const w = spawnWorshipper(state, rng, ident('等解籤', 'foodie'));
  assert.ok(w);
  toInterpret(state, w, rng);
  const before = w.interpretT;
  tickTemple(state, 10, { stars: 0, holdInterpretId: w.id }, rng);
  assert.equal(w.interpretT, before, '凍結期窗口不走');
  tickTemple(state, 25, { stars: 0, holdInterpretId: w.id }, rng);
  assert.ok(w.interpretT < before, '凍滿 30 秒窗口照走');
  w.phase = 'leave';
  const r = interpretFortune(state, w.id, 'follow');
  assert.equal(r.ok, false);
  assert.ok(r.line.includes('先走了'), r.line);
  assert.ok(!r.line.includes('還沒抽籤'));
});

void test('memory line 不先結算：沒做完不講真的照做了', () => {
  const state = createTempleState();
  const rng = rng32(261);
  const entry = templeBookEntry(state, '半途');
  entry.visits = 1;
  entry.lastFortune = 'treat';
  entry.lastOutcome = 'followed';
  entry.pendingIntent = 'eatery';
  entry.intentDoneForLastFortune = false;
  const w = spawnWorshipper(state, rng, ident('半途', 'foodie'));
  assert.ok(w);
  const events: TempleEvent[] = [];
  for (let guard = 0; guard < 20 && !w.entered; guard++)
    events.push(...arriveWorshipper(state, w.id, rng));
  const mem = events.find((e) => e.type === 'memory-line');
  assert.equal(mem?.line?.includes('還沒做完'), true, mem?.line);
  assert.notEqual(mem.line.includes('真的照做了'), true);
});

void test('解籤拒絕用恩怨現值：fresh 傳入立刻生效', () => {
  const state = createTempleState();
  const rng = rng32(271);
  const w = spawnWorshipper(state, rng, ident('翻臉', 'grumpy', 0, 0));
  assert.ok(w);
  toInterpret(state, w, rng);
  const r = interpretFortune(state, w.id, 'follow', { freshGrudge: 5, freshGrateful: 0 });
  assert.equal(r.reason, 'refused', '進廟後結的仇也算');
});
