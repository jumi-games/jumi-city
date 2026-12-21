// S0 核心測試：冪等矛盾、樂觀鎖全回滾、outbox、對帳 A-E、班次上限、公式例算。
import assert from 'node:assert';
import { idempotencyDecision, applyBatch, classifyReconcile, champMismatch,
         shiftSatisfiedCap, vaultBustP, vaultEV, densityD, bombCost, bombDividendEV }
  from './city-core.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 冪等：永久唯一，同鍵同內容回放、不同內容 409（不再有 7 天重用）
ok(idempotencyDecision(null, 'h').action === 'proceed', 'new key proceeds');
ok(idempotencyDecision({ request_hash: 'h', response: { a: 1 } }, 'h').action === 'replay', 'same replays');
const conf = idempotencyDecision({ request_hash: 'h' }, 'other');
ok(conf.action === 'conflict' && conf.status === 409, 'diff content 409');

// 樂觀鎖：版本不符整批回滾（事件/冪等/投影全不寫）
const s0 = { projection: { version: 3, last_event_id: 0 }, events: [],
             idempotency: new Map(), outbox: [] };
const ev = { type: 'vault_press', request_hash: 'h1' };
const bad = applyBatch(s0, { expectedVersion: 2, event: ev, idemKey: 'k1', adapterSettled: false });
ok(!bad.ok && bad.state.events.length === 0 && bad.state.idempotency.size === 0
   && bad.state.projection.version === 3, 'version conflict rolls back whole batch');
// adapter 已結算卻版本衝突 -> 必須寫 outbox，不准遺失
const settled = applyBatch(s0, { expectedVersion: 2, event: ev, idemKey: 'k1', adapterSettled: true });
ok(settled.outboxWritten && settled.state.outbox.length === 1
   && settled.state.events.length === 0, 'settled-but-unrecorded writes outbox');
// 成功路徑 + 同鍵重送只一筆事件
const good = applyBatch(s0, { expectedVersion: 3, event: ev, idemKey: 'k1' });
ok(good.ok && good.state.events.length === 1 && good.city_version === 4, 'batch applies');
const dup = applyBatch(good.state, { expectedVersion: 4, event: ev, idemKey: 'k1' });
ok(dup.action === 'replay' && dup.state.events.length === 1, 'duplicate key replays, no 2nd event');
// 100 次同鍵重送：恰 1 筆事件、99 份 duplicate（修正 SLICES 舊驗收「恰 19 份」）
let st = good.state, dups = 0;
for (let i = 0; i < 99; i++) {
  const r = applyBatch(st, { expectedVersion: st.projection.version, event: ev, idemKey: 'k1' });
  if (r.action === 'replay') dups++; st = r.state;
}
ok(st.events.length === 1 && dups === 99, `100 sends -> 1 event, 99 duplicates (got ${dups})`);

// 對帳 A-E
ok(classifyReconcile({ total: 10 }, { total: 10, matchedEvents: 0 }).type === 'A', 'A no delta');
ok(classifyReconcile({ total: 10 }, { total: 15, matchedEvents: 5 }).type === 'A', 'A matched');
ok(classifyReconcile({ total: 10 }, { total: 15, matchedEvents: 0 }).type === 'B', 'B backfill');
ok(classifyReconcile({ total: 10 }, { total: 9, matchedEvents: 0 }).type === 'C', 'C regressed freeze');
ok(classifyReconcile({ total: 10 }, { total: 2000, matchedEvents: 0 }).type === 'D', 'D explosion clamp');
ok(champMismatch('a', 'b') && !champMismatch('a', 'a'), 'E champ mismatch');

// 班次上限：舊參數 33（非 120）；裁決參數（初始5、4秒補位）=20
ok(shiftSatisfiedCap({ initial: 6, refillSec: 2.2 }) === 33, 'old shift cap 33 not 120');
ok(shiftSatisfiedCap() === 20, 'ruled shift cap 20');

// 公式例算（文件數字由此產生）
ok(Math.abs(densityD(75, 50, 20, 1) - 1.208) < 0.001, 'D example 1.208 not 1.28');
ok(Math.abs(vaultBustP(100) - 0.054) < 0.001, 'P=100 bust 5.4% not 9%');
ok(Math.abs(vaultBustP(600) - 0.52) < 0.001, 'P=600 bust 52%');
const evs = [250, 300, 400, 500, 600].map(P => vaultEV(P));
ok(Math.max(...evs) === vaultEV(500), 'EV peak at P=500 not 250-400');
// 埋彈裁決後不再正期望套利：P=500 成本 10、分紅 EV(3%) < 成本
ok(bombCost(500) === 10 && bombDividendEV(500) < bombCost(500),
   `bomb no longer +EV (cost ${bombCost(500)} vs EV ${bombDividendEV(500).toFixed(1)})`);

console.log(`city-core ALL PASS (${n} assertions)`);
