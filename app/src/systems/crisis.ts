import type { CrisisComponent, CrisisLevel } from '../ecs/components.js';
import type { System } from '../ecs/world.js';

export const CRISIS = {
  escalationPerSec: 0.8,
  resolvePerWorkerSec: 1.6,
  maxSeverity: 100,
  disasterThreshold: 90,
  spawnIntervalSec: 75,
} as const;

export const crisisLevel = (severity: number): CrisisLevel =>
  severity >= CRISIS.disasterThreshold
    ? 'disaster'
    : severity >= 60
      ? 'severe'
      : severity >= 30
        ? 'warning'
        : severity > 0
          ? 'minor'
          : 'none';

export function tickCrisis(
  state: Readonly<CrisisComponent>,
  dt: number,
  workers = 0,
): CrisisComponent {
  if (!state.active) return { ...state };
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
export const minWorkersToContain = (): number =>
  Math.floor(CRISIS.escalationPerSec / CRISIS.resolvePerWorkerSec) + 1;

export function createCrisisSystem(): System {
  return (world, dt) => {
    const workers = world
      .query('citizen')
      .filter(([, c]) => c.action === 'evacuate' || c.action === 'respond').length;
    for (const [, crisis] of world.query('crisis')) {
      Object.assign(crisis, tickCrisis(crisis, dt, Math.min(workers, 4)));
    }
  };
}
