// 市民系統：作息相位 + 需求衰減 + 行為決策。渲染（instanced 小人）不在這裡，
// 這裡只算「市民想去哪」，移動由 Velocity/Position 在 main 的整合步執行。
export const CITIZENS = Object.freeze({
  dayLengthSec: 240,        // 一個遊戲日秒數
  hungerDecayPerSec: 0.35,  // 0-100
  energyDecayPerSec: 0.22,
  hungerThreshold: 65,      // 超過就去找吃的
  energyThreshold: 25,      // 低於就回家睡
  walkSpeed: 6,             // 世界單位/秒
});

// hour: 0-24 -> 作息相位（與舊版 M11 相位行為對齊的骨架版）
export function phaseAtHour(hour) {
  if (hour < 5) return 'sleep';
  if (hour < 8) return 'commute';
  if (hour < 12) return 'work';
  if (hour < 14) return 'lunch';
  if (hour < 18) return 'work';
  if (hour < 22) return 'leisure';
  return 'home';
}

export const hourOfDay = (elapsedSec) =>
  ((elapsedSec % CITIZENS.dayLengthSec) / CITIZENS.dayLengthSec) * 24;

// 純函數決策：需求優先於作息（餓了先吃、累了先睡），危機時疏散優先一切
export function decideAction(citizen, hour, crisisActive = false) {
  if (crisisActive) return 'evacuate';
  if (citizen.energy < CITIZENS.energyThreshold) return 'sleep';
  if (citizen.hunger > CITIZENS.hungerThreshold) return 'eat';
  return phaseAtHour(hour);
}

export function tickNeeds(citizen, dt) {
  const sleeping = citizen.action === 'sleep';
  return {
    ...citizen,
    hunger: Math.min(100, citizen.hunger + CITIZENS.hungerDecayPerSec * dt),
    energy: sleeping
      ? Math.min(100, citizen.energy + 2.5 * dt)
      : Math.max(0, citizen.energy - CITIZENS.energyDecayPerSec * dt),
  };
}

export function createCitizensSystem(clock) {
  // clock: { elapsed } 由 main 推進；crisis 狀態經 world 上的 crisis component 讀
  return (world, dt) => {
    const hour = hourOfDay(clock.elapsed);
    const crisisActive = world.query('crisis').some(([, c]) => c.active);
    for (const [, citizen] of world.query('citizen')) {
      Object.assign(citizen, tickNeeds(citizen, dt));
      citizen.action = decideAction(citizen, hour, crisisActive);
    }
  };
}
