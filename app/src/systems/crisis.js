// 危機系統：事件升級/解除。真實恐懼進機制——危機不處理會擴大，
// 處理要花市民工時（opportunity cost），不是按按鈕就消失。
export const CRISIS = Object.freeze({
  escalationPerSec: 0.8,   // severity 0-100 自然升級
  resolvePerWorkerSec: 1.6,// 每位投入市民每秒壓制量
  maxSeverity: 100,
  disasterThreshold: 90,   // 超過判定災變（可輸後果）
  spawnIntervalSec: 75,    // 危機生成間隔骨架值
});

export const crisisLevel = (severity) =>
  severity >= CRISIS.disasterThreshold ? 'disaster'
  : severity >= 60 ? 'severe'
  : severity >= 30 ? 'warning'
  : severity > 0 ? 'minor' : 'none';

// 純函數 tick：workers = 投入處理的市民數；回傳新狀態
export function tickCrisis(state, dt, workers = 0) {
  if (!state.active) return state;
  const delta = (CRISIS.escalationPerSec - workers * CRISIS.resolvePerWorkerSec) * dt;
  const severity = Math.min(CRISIS.maxSeverity, Math.max(0, state.severity + delta));
  return {
    ...state,
    severity,
    active: severity > 0,
    resolved: severity === 0,
    disaster: severity >= CRISIS.disasterThreshold,
    level: crisisLevel(severity),
  };
}

// 壓制所需最少人力（淨下降 > 0）
export const minWorkersToContain = () =>
  Math.floor(CRISIS.escalationPerSec / CRISIS.resolvePerWorkerSec) + 1;

export function createCrisisSystem() {
  return (world, dt) => {
    const workers = world.query('citizen')
      .filter(([, c]) => c.action === 'evacuate' || c.action === 'respond').length;
    for (const [, crisis] of world.query('crisis')) {
      Object.assign(crisis, tickCrisis(crisis, dt, Math.min(workers, 4)));
    }
  };
}
