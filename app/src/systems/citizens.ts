import type { CitizenAction, CitizenComponent } from '../ecs/components.js';
import type { System } from '../ecs/world.js';

export const CITIZENS = {
  dayLengthSec: 240,
  hungerDecayPerSec: 0.35,
  energyDecayPerSec: 0.22,
  hungerThreshold: 65,
  energyThreshold: 25,
  walkSpeed: 6,
} as const;

export function phaseAtHour(hour: number): CitizenAction {
  if (hour < 5) return 'sleep';
  if (hour < 8) return 'commute';
  if (hour < 12) return 'work';
  if (hour < 14) return 'lunch';
  if (hour < 18) return 'work';
  if (hour < 22) return 'leisure';
  return 'home';
}
export const hourOfDay = (elapsedSec: number): number =>
  ((elapsedSec % CITIZENS.dayLengthSec) / CITIZENS.dayLengthSec) * 24;

export function decideAction(
  citizen: Pick<CitizenComponent, 'hunger' | 'energy'>,
  hour: number,
  crisisActive = false,
): CitizenAction {
  if (crisisActive) return 'evacuate';
  if (citizen.energy < CITIZENS.energyThreshold) return 'sleep';
  if (citizen.hunger > CITIZENS.hungerThreshold) return 'eat';
  return phaseAtHour(hour);
}
export function tickNeeds(citizen: Readonly<CitizenComponent>, dt: number): CitizenComponent {
  const sleeping = citizen.action === 'sleep';
  return {
    ...citizen,
    hunger: Math.min(100, citizen.hunger + CITIZENS.hungerDecayPerSec * dt),
    energy: sleeping
      ? Math.min(100, citizen.energy + 2.5 * dt)
      : Math.max(0, citizen.energy - CITIZENS.energyDecayPerSec * dt),
  };
}
export interface Clock {
  elapsed: number;
}
export function createCitizensSystem(clock: Readonly<Clock>): System {
  return (world, dt) => {
    const hour = hourOfDay(clock.elapsed);
    const crisisActive = world.query('crisis').some(([, c]) => c.active);
    for (const [, citizen] of world.query('citizen')) {
      Object.assign(citizen, tickNeeds(citizen, dt));
      citizen.action = decideAction(citizen, hour, crisisActive);
    }
  };
}
