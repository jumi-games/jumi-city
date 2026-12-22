// 經濟系統：金庫（vault）蓄力引爆核心。公式與 tools/city-core.mjs 對齊，
// 搬移時以該檔為準，本檔是前端即時模擬版（server 結算仍是權威）。
export const ECONOMY = Object.freeze({
  vaultCap: 600,          // 金庫壓力正規化上限 P
  baseBustP: 0.02,        // 引爆機率下限
  maxBustP: 0.85,         // 引爆機率上限
  bombBustBonus: 0.08,    // 每顆埋彈增加的引爆機率
  cashoutRatio: 0.6,      // 收手拿走比例
  dividendPoolRatio: 0.03,// 埋彈分紅池（裁決 10% -> 3%）
  pressurePerSec: 2.5,    // 自然蓄壓速度
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const vaultBustP = (pressure, bombs = 0) =>
  clamp(
    ECONOMY.baseBustP + 0.5 * (pressure / ECONOMY.vaultCap) ** 1.5 + bombs * ECONOMY.bombBustBonus,
    ECONOMY.baseBustP, ECONOMY.maxBustP,
  );

export const vaultEV = (pressure, bombs = 0) =>
  (1 - vaultBustP(pressure, bombs)) * ECONOMY.cashoutRatio * pressure;

export const bombCost = (pressure) => Math.max(5, Math.ceil(pressure / 50));

export const bombDividendEV = (pressure, bombs = 1) =>
  vaultBustP(pressure, bombs) * (ECONOMY.dividendPoolRatio * pressure) / Math.max(1, bombs);

// 純函數 tick：回傳新狀態，不改輸入（可測、可重播）
export function tickEconomy(state, dt) {
  const pressure = clamp(state.pressure + ECONOMY.pressurePerSec * dt, 0, ECONOMY.vaultCap);
  return { ...state, pressure, bustP: vaultBustP(pressure, state.bombs ?? 0) };
}

export function createEconomySystem() {
  return (world, dt) => {
    for (const [, vault] of world.query('vault')) {
      Object.assign(vault, tickEconomy(vault, dt));
    }
  };
}
