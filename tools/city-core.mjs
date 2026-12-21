// 貓城 S0 共享狀態核心（純函式，無 I/O）：冪等裁決、對帳分類、樂觀鎖批次、
// 班次合理性上限、經濟公式例算。server（/api/city）與 CI 共用同一份邏輯，
// 文件範例數字由這裡產生，不手算（外部審 S1-3/S1-6 的修法）。
import { createHash } from 'node:crypto';

export const hashRequest = (body) =>
  createHash('sha256').update(JSON.stringify(body)).digest('hex');

// 冪等裁決（C-冪等矛盾修復）：鍵永久唯一、永不回收重用。
// 舊規格「7 天後可重用」與事件表永久唯一索引矛盾，已廢止：
// 同鍵同內容 -> 回放原回應；同鍵不同內容 -> 409；新動作必須用新鍵。
export function idempotencyDecision(prior, requestHash) {
  if (!prior) return { action: 'proceed' };
  if (prior.request_hash === requestHash)
    return { action: 'replay', response: prior.response, duplicate: true };
  return { action: 'conflict', status: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' };
}

// 樂觀鎖批次模擬：條件 UPDATE 影響 0 列在 SQL 不是錯誤，
// 所以版本檢查必須做成「令整批失敗」的條件（CHECK 約束/RAISE），
// 否則事件+冪等已提交、投影沒更新，重試又撞冪等鍵（外部審 S1-2）。
// 本函式示範正確語意：版本不符 -> 整批回滾（事件、冪等、投影全不寫），
// 且若 adapter 已結算，必須寫 outbox 補償，不准回 409 了事。
export function applyBatch(state, { expectedVersion, event, idemKey, adapterSettled }) {
  if (state.idempotency.has(idemKey)) {
    const prior = state.idempotency.get(idemKey);
    return { ok: false, ...idempotencyDecision(prior, event.request_hash), state };
  }
  if (state.projection.version !== expectedVersion) {
    const next = adapterSettled
      ? { ...state, outbox: [...state.outbox, { topic: 'reconcile.now', event }] }
      : state;
    return { ok: false, action: 'version-conflict', status: 409,
             code: 'VERSION_CONFLICT', settled: !!adapterSettled,
             outboxWritten: !!adapterSettled, state: next };
  }
  const next = {
    projection: { ...state.projection, version: expectedVersion + 1,
                  last_event_id: state.events.length + 1 },
    events: [...state.events, event],
    idempotency: new Map(state.idempotency).set(idemKey,
      { request_hash: event.request_hash, response: { ok: true } }),
    outbox: state.outbox,
  };
  return { ok: true, state: next, city_version: next.projection.version };
}

// 對帳分類 A-E（ARCH §6.4 深化）：計數器差異不一律補事件。
export function classifyReconcile(last, now, { hourlyPressCap = 60 } = {}) {
  if (now.total < last.total) return { type: 'C', action: 'alert-freeze' }; // 倒退
  const delta = now.total - last.total;
  if (delta === 0) return { type: 'A', action: 'update-summary' };
  if (now.matchedEvents >= delta) return { type: 'A', action: 'update-summary' };
  if (delta > hourlyPressCap * 10)
    return { type: 'D', action: 'backfill-clamped-alert', happinessClamp: 15 };
  return { type: 'B', action: 'backfill', source: 'reconciled' };
}
// 擂主不一致（E 類）獨立判：旗子與既有榜不同且無 champ_changed 事件。
export const champMismatch = (projChamp, boardChamp) =>
  !!boardChamp && projChamp !== boardChamp;

// 班次合理性上限（外部審 S1-4）：不是 60/0.5=120。
// 同時最多 maxConcurrent、缺額每 refillSec 補一位、初始 initial 位，
// 60 秒內到達總數即滿足數的物理上限；再乘容差 1.0（上限本身已寬鬆）。
export function shiftSatisfiedCap({ seconds = 60, initial = 5, refillSec = 4.0 } = {}) {
  return initial + Math.floor(seconds / refillSec);
}
// 舊參數（同時 6、2.2 秒補位）上限 = 6+27=33，文件曾寫 120，防線形同虛設。

// 經濟公式（PRD §5.2 目標模型；現行結算以既有系統 server 值為準，見裁決 C1/C2）
export const vaultBustP = (P, bombs = 0) =>
  Math.min(0.85, Math.max(0.02, 0.02 + 0.5 * (P / 600) ** 1.5 + bombs * 0.08));
export const vaultEV = (P, bombs = 0) => (1 - vaultBustP(P, bombs)) * 0.6 * P;
export const densityD = (L, N, F, C) =>
  Math.min(1.6, Math.max(0.6, 0.6 + L / 200 + N / 250 - F / 300 + C * 0.1));
// 埋彈套利檢查：分紅期望 vs 成本（成本隨 P 上升的裁決公式）
export const bombCost = (P) => Math.max(5, Math.ceil(P / 50));
export const bombDividendEV = (P, bombs = 1) =>
  vaultBustP(P, bombs) * (0.03 * P) / bombs; // 裁決：分紅池 10% -> 3%
