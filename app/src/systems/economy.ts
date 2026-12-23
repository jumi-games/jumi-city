import type { VaultComponent } from '../ecs/components.js';
import type { System } from '../ecs/world.js';
import { clamp } from '../shared/math.js';

export const ECONOMY = {
  vaultCap: 600,
  baseBustP: 0.02,
  maxBustP: 0.85,
  bombBustBonus: 0.08,
  cashoutRatio: 0.6,
  dividendPoolRatio: 0.03,
  pressurePerSec: 2.5,
} as const;

export const vaultBustP = (pressure: number, bombs = 0): number =>
  clamp(
    ECONOMY.baseBustP + 0.5 * (pressure / ECONOMY.vaultCap) ** 1.5 + bombs * ECONOMY.bombBustBonus,
    ECONOMY.baseBustP,
    ECONOMY.maxBustP,
  );
export const vaultEV = (pressure: number, bombs = 0): number =>
  (1 - vaultBustP(pressure, bombs)) * ECONOMY.cashoutRatio * pressure;
export const bombCost = (pressure: number): number => Math.max(5, Math.ceil(pressure / 50));
export const bombDividendEV = (pressure: number, bombs = 1): number =>
  (vaultBustP(pressure, bombs) * (ECONOMY.dividendPoolRatio * pressure)) / Math.max(1, bombs);

export function tickEconomy(state: Readonly<VaultComponent>, dt: number): VaultComponent {
  const pressure = clamp(state.pressure + ECONOMY.pressurePerSec * dt, 0, ECONOMY.vaultCap);
  return { ...state, pressure, bustP: vaultBustP(pressure, state.bombs) };
}
export function createEconomySystem(): System {
  return (world, dt) => {
    for (const [, vault] of world.query('vault')) Object.assign(vault, tickEconomy(vault, dt));
  };
}
