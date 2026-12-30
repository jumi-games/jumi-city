import assert from 'node:assert/strict';
import test from 'node:test';
import { interiorDef } from '../src/systems/interiors.js';
import {
  EATERY,
  EATERY_LAYOUT,
  arriveDiner,
  chooseSeat,
  createEateryState,
  dinerAvoidsEatery,
  dinerBookEntry,
  dinersInside,
  dishById,
  favoriteDish,
  interactDiner,
  restoreEateryBook,
  scareDiners,
  seatPoint,
  serializeEateryBook,
  spawnDiner,
  tickEatery,
  type DinerIdentity,
  type EateryState,
} from '../src/systems/eatery.js';

function rng32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ident = (name: string, persona: DinerIdentity['persona'] = 'foodie'): DinerIdentity => ({
  key: name,
  name,
  persona,
  grudge: 0,
  grateful: 0,
  need: 'hungry',
  hunger: 0.8,
});

/** 身體模擬：朝 path[0] 走，到站呼叫 arriveDiner（同 live 契約）。 */
function simulate(
  state: EateryState,
  seconds: number,
  rng: () => number,
  insideStars = 0,
): Record<string, number> {
  const counts: Record<string, number> = {};
  const bodies = new Map<number, { x: number; z: number }>();
  const dt = 0.25;
  for (let t = 0; t < seconds; t += dt) {
    const events = tickEatery(
      state,
      dt,
      { stars: insideStars, playerInsideStars: insideStars },
      rng,
    );
    for (const ev of events) {
      counts[ev.type] = (counts[ev.type] ?? 0) + 1;
      if (ev.type === 'want-diner') {
        const d = spawnDiner(state, rng, ident('客' + String(state.nextId), 'foodie'));
        if (d) bodies.set(d.id, { x: 3.4, z: 16 });
      }
    }
    for (const d of [...state.diners]) {
      const body = bodies.get(d.id) ?? { x: 3.4, z: 16 };
      bodies.set(d.id, body);
      const target = d.path[0];
      if (!target) continue;
      const dx = target.x - body.x;
      const dz = target.z - body.z;
      const dist = Math.hypot(dx, dz);
      const step = 5 * dt;
      if (dist <= step) {
        body.x = target.x;
        body.z = target.z;
        for (const ev of arriveDiner(state, d.id, rng))
          counts[ev.type] = (counts[ev.type] ?? 0) + 1;
      } else {
        body.x += (dx / dist) * step;
        body.z += (dz / dist) * step;
      }
    }
  }
  return counts;
}

void test('佈局與 interiors eatery def 對齊（門/桌子）', () => {
  const def = interiorDef('eatery');
  assert.equal(EATERY_LAYOUT.doorX, def.doorX);
  assert.equal(EATERY_LAYOUT.doorZ, def.d / 2);
  const tables = def.furniture.filter((f) => f.kind === 'table');
  assert.equal(tables.length, EATERY_LAYOUT.tables.length);
  for (const t of EATERY_LAYOUT.tables)
    assert.ok(
      tables.some((f) => f.x === t.x && f.z === t.z),
      '桌子對齊',
    );
  // 座位不埋進桌盒
  for (let ti = 0; ti < 4; ti++)
    for (let seat = 0; seat < 2; seat++) {
      const p = seatPoint(ti, seat);
      const t = EATERY_LAYOUT.tables[ti] as { x: number; z: number };
      assert.ok(Math.abs(p.z - t.z) > 0.9);
    }
});

void test('活人循環：進店坐下點餐等菜吃完付錢離店（玩家不在）', () => {
  const state = createEateryState();
  const counts = simulate(state, 600, rng32(7));
  assert.ok((counts['seated'] ?? 0) >= 8, 'seated 次數');
  assert.ok((counts['dish-served'] ?? 0) >= 8);
  assert.ok((counts['paid'] ?? 0) >= 6);
  assert.ok(state.stats.till > 0);
  assert.ok(dinersInside(state) >= 0);
});

void test('併桌：空桌先坐空桌，客滿才併；膽小拒併陌生人', () => {
  const state = createEateryState();
  const rng = rng32(3);
  const first = spawnDiner(state, rng, ident('阿珍'));
  assert.ok(first);
  assert.equal(first.shared, false);
  // 把四張桌各坐一位
  for (const name of ['老王', '小芬', '阿國']) {
    const d = spawnDiner(state, rng, ident(name));
    assert.ok(d);
    assert.equal(d.shared, false);
  }
  // 第五位必須併桌
  const fifth = spawnDiner(state, rng, ident('美玲', 'showoff'));
  assert.ok(fifth);
  assert.equal(fifth.shared, true);
  // 膽小的新客：只剩併桌選項時拒併（chooseSeat 回 null）
  const timidChoice = chooseSeat(state, ident('小玉', 'timid'), 'timid', rng);
  assert.equal(timidChoice, null);
  // 但跟熟桌友就願意併
  const mate = state.diners.find((d) => d.table !== fifth.table && d.identity !== null);
  assert.ok(mate?.identity);
  dinerBookEntry(state, '小玉').lastTablemate = mate.identity.name;
  // 熟桌友那桌還有空位時膽小願意；若該桌已被併滿則仍可能 null
  const mateTableFull = state.diners.filter((d) => d.table === mate.table).length >= 2;
  if (!mateTableFull) assert.ok(chooseSeat(state, ident('小玉', 'timid'), 'timid', rng));
});

void test('阿嬤記口味：點過兩次變老樣子，常客加蛋', () => {
  const state = createEateryState();
  const entry = dinerBookEntry(state, '阿珍');
  entry.visits = 5;
  entry.servedVisits = 5;
  entry.dishCounts['dry-noodle'] = 4;
  entry.dishCounts['lu-rou'] = 1;
  assert.equal(favoriteDish(entry), 'dry-noodle');
  let usualSeen = 0;
  for (let i = 0; i < 20; i++) {
    const s2 = createEateryState();
    const e2 = dinerBookEntry(s2, '阿珍');
    e2.visits = 5;
    e2.servedVisits = 5;
    e2.dishCounts['dry-noodle'] = 4;
    const d = spawnDiner(s2, rng32(i + 1), ident('阿珍'));
    assert.ok(d);
    assert.equal(d.egg, true, '常客加蛋');
    if (d.usual) {
      usualSeen++;
      assert.equal(d.dish, 'dry-noodle');
    }
  }
  assert.ok(usualSeen >= 10, '老樣子機率約 75%');
  // 新客不加蛋、無老樣子
  const fresh = spawnDiner(createEateryState(), rng32(1), ident('新人'));
  assert.ok(fresh);
  assert.equal(fresh.egg, false);
  assert.equal(fresh.usual, false);
});

void test('廚房佇列：一次一道，等太久怒離+冷卻迴避', () => {
  const state = createEateryState();
  const rng = rng32(11);
  const a = spawnDiner(state, rng, ident('阿珍'));
  const b = spawnDiner(state, rng, ident('老王', 'grumpy'));
  assert.ok(a && b);
  // 兩人都走到座位坐下
  for (const d of [a, b]) while (d.path.length > 0) arriveDiner(state, d.id, rng);
  assert.equal(a.phase, 'waiting');
  assert.deepEqual(state.kitchen, [a.id, b.id]);
  // 老王耐心耗盡先走，廚房佇列移除他
  b.patienceT = 0.1;
  const events = tickEatery(state, 0.25, { stars: 0 }, rng);
  assert.ok(events.some((e) => e.type === 'left-angry' && e.dinerId === b.id));
  assert.equal(b.phase, 'leave');
  assert.deepEqual(state.kitchen, [a.id]);
  assert.ok(dinerAvoidsEatery(state, ident('老王', 'grumpy')), '怒離冷卻中迴避');
  // 阿珍的菜煮好上桌
  state.cookT = 0.1;
  const ev2 = tickEatery(state, 0.25, { stars: 0 }, rng);
  assert.ok(ev2.some((e) => e.type === 'dish-served' && e.dinerId === a.id));
  assert.equal(a.phase, 'eating');
});

void test('吃完付錢：帳本記菜色、解飢餓、恩怨淡化', () => {
  const state = createEateryState();
  const rng = rng32(5);
  const who = ident('阿珍');
  who.grudge = 2;
  const d = spawnDiner(state, rng, who);
  assert.ok(d);
  while (d.path.length > 0) arriveDiner(state, d.id, rng);
  d.phase = 'eating';
  d.eatT = 0.1;
  state.kitchen = [];
  const events = tickEatery(state, 0.25, { stars: 0 }, rng);
  const paid = events.find((e) => e.type === 'paid');
  assert.ok(paid);
  assert.equal(paid.spend, dishById(d.dish).price);
  assert.ok((paid.hungerClear ?? 0) >= 0.45);
  assert.equal(paid.grudgeDelta, -1);
  const entry = dinerBookEntry(state, '阿珍');
  assert.equal(entry.dishCounts[d.dish], 1);
  assert.equal(entry.totalSpend, dishById(d.dish).price);
});

void test('併桌聊天：同桌坐定聊一次，補耐心記桌友', () => {
  const state = createEateryState();
  const rng = rng32(9);
  // 塞滿四桌後第五位併桌
  const names = ['阿珍', '老王', '小芬', '阿國'];
  for (const n of names) spawnDiner(state, rng, ident(n));
  const fifth = spawnDiner(state, rng, ident('美玲', 'showoff'));
  assert.equal(fifth?.shared, true);
  for (const d of [...state.diners]) while (d.path.length > 0) arriveDiner(state, d.id, rng);
  const mate = state.diners.find((d) => d.id !== fifth.id && d.table === fifth.table);
  assert.ok(mate);
  assert.equal(dinerBookEntry(state, '美玲').lastTablemate, '', '聊過才記桌友');
  let chats = 0;
  for (let t = 0; t < 120 && chats === 0; t += 0.25) {
    const evs = tickEatery(state, 0.25, { stars: 0 }, rng);
    chats += evs.filter((e) => e.type === 'table-chat').length;
    // 防止有人吃完離店干擾：把 eatT 拉長
    for (const d of state.diners) if (d.phase === 'eating') d.eatT = 999;
  }
  assert.ok(chats >= 1, '併桌應該聊起來');
  assert.ok(state.stats.sharedChats >= 1);
  assert.equal(dinerBookEntry(state, '美玲').lastTablemate, mate.identity?.name);
});

void test('通緝：1 星目擊、2 星嚇跑清場，未進門不記仇', () => {
  const state = createEateryState();
  const rng = rng32(13);
  const seated = spawnDiner(state, rng, ident('阿珍'));
  const approaching = spawnDiner(state, rng, ident('老王'));
  assert.ok(seated && approaching);
  while (seated.path.length > 0) arriveDiner(state, seated.id, rng);
  const ev1 = tickEatery(state, 0.25, { stars: 1, playerInsideStars: 1 }, rng);
  assert.ok(ev1.some((e) => e.type === 'witnessed'));
  assert.equal(seated.phase, 'waiting', '1 星不逃');
  const ev2 = tickEatery(state, 0.25, { stars: 2, playerInsideStars: 2 }, rng);
  assert.ok(ev2.some((e) => e.type === 'scared' && e.dinerId === seated.id));
  assert.equal(seated.phase, 'leave');
  assert.equal(approaching.phase, 'done', '未進門就地取消');
  assert.equal(state.kitchen.length, 0);
  assert.ok(dinerAvoidsEatery(state, ident('阿珍')), '嚇跑冷卻迴避');
  // scareDiners 直接呼叫也安全（空場）
  assert.deepEqual(scareDiners(createEateryState(), rng), []);
});

void test('互動：幫端菜只在煮他的菜時、撞翻湯怒離記仇', () => {
  const state = createEateryState();
  const rng = rng32(17);
  const a = spawnDiner(state, rng, ident('阿珍'));
  const b = spawnDiner(state, rng, ident('小芬', 'dancer'));
  assert.ok(a && b);
  for (const d of [a, b]) while (d.path.length > 0) arriveDiner(state, d.id, rng);
  // 廚房在煮 a 的菜：幫 b 端菜無效，幫 a 有效且加速
  assert.equal(interactDiner(state, b.id, 'help-serve').ok, false);
  state.cookT = 10;
  const help = interactDiner(state, a.id, 'help-serve');
  assert.equal(help.ok, true);
  assert.ok(state.cookT < 10);
  assert.equal(interactDiner(state, a.id, 'help-serve').ok, false, '每趟一次');
  // 吃飯中被撞翻湯：怒離
  a.phase = 'eating';
  const bump = interactDiner(state, a.id, 'bump');
  assert.equal(bump.ok, true);
  assert.equal(bump.left, true);
  assert.equal(bump.grudgeDelta, 1);
  assert.equal(a.phase, 'leave');
});

void test('迴避與存檔：淨記仇門檻、壞存檔夾值', () => {
  const state = createEateryState();
  const hostile = ident('老王', 'grumpy');
  hostile.grudge = EATERY.avoidGrudge;
  assert.equal(dinerAvoidsEatery(state, hostile), true);
  hostile.grateful = 2;
  assert.equal(dinerAvoidsEatery(state, hostile), false, '感恩可贖回');
  const entry = dinerBookEntry(state, '阿珍');
  entry.visits = 3;
  entry.dishCounts['lu-rou'] = 3;
  entry.lastTablemate = '老王';
  const saved = serializeEateryBook(state);
  const restored = createEateryState();
  assert.equal(restoreEateryBook(restored, saved), true);
  assert.equal(restored.book['阿珍']?.dishCounts['lu-rou'], 3);
  assert.equal(
    restoreEateryBook(restored, { book: { x: { visits: -5, dishCounts: 'bad' } } }),
    true,
  );
  assert.equal(restored.book['x']?.visits, 0);
  assert.equal(restoreEateryBook(restored, null), false);
});

void test('紅隊回歸：隊首離開不繼承 cookT、第三次來不謊報加蛋', () => {
  const state = createEateryState();
  const rng = rng32(23);
  const a = spawnDiner(state, rng, ident('阿珍'));
  const b = spawnDiner(state, rng, ident('小芬', 'dancer'));
  assert.ok(a && b);
  for (const d of [a, b]) while (d.path.length > 0) arriveDiner(state, d.id, rng);
  state.cookT = 14;
  a.patienceT = 0.01;
  tickEatery(state, 0.25, { stars: 0 }, rng);
  assert.equal(a.phase, 'leave');
  assert.equal(state.cookT, 0, '下一位不繼承殘餘煮菜秒數');
  // 第三次來（servedVisits=2）：egg=false，阿嬤台詞不准說加蛋
  const s2 = createEateryState();
  const e2 = dinerBookEntry(s2, '老王');
  e2.visits = 2;
  e2.servedVisits = 2;
  e2.dishCounts['lu-rou'] = 2;
  const d2 = spawnDiner(s2, rng32(4), ident('老王', 'grumpy'));
  assert.ok(d2);
  assert.equal(d2.egg, false);
  let greet = '';
  while (d2.path.length > 0)
    for (const ev of arriveDiner(s2, d2.id, rng32(4)))
      if (ev.type === 'order-line') greet = ev.line ?? '';
  assert.ok(!greet.includes('加蛋'), '沒加蛋就不准說加蛋：' + greet);
});
