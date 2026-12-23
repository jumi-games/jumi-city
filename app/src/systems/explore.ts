import type { LandmarkComponent, PositionComponent } from '../ecs/components.js';
import type { EntityId, System } from '../ecs/world.js';
import { distance, type Vec2 } from '../shared/math.js';

export const EXPLORE = { discoverRadius: 26, rewardPerLandmark: 40, worldHalf: 308 } as const;
export { distance };
export interface LandmarkPoint extends Vec2 {
  id: EntityId;
  discovered: boolean;
}
export const inDiscoverRange = (playerPos: Vec2, landmark: Vec2): boolean =>
  distance(playerPos, landmark) <= EXPLORE.discoverRadius;

export function scanDiscoveries(
  playerPos: Vec2,
  landmarks: readonly LandmarkPoint[],
): { foundIds: EntityId[]; reward: number } {
  const found = landmarks.filter((l) => !l.discovered && inDiscoverRange(playerPos, l));
  return { foundIds: found.map((l) => l.id), reward: found.length * EXPLORE.rewardPerLandmark };
}
export const explorationRatio = (
  landmarks: readonly Pick<LandmarkComponent, 'discovered'>[],
): number =>
  landmarks.length === 0 ? 0 : landmarks.filter((l) => l.discovered).length / landmarks.length;

export function createExploreSystem(
  onDiscover: (landmark: LandmarkComponent) => void = () => undefined,
): System {
  return (world) => {
    const player = world.query('player', 'position')[0];
    if (!player) return;
    const [, playerState, pos] = player;
    const landmarks: LandmarkPoint[] = world
      .query('landmark', 'position')
      .map(([id, lm, p]: [EntityId, LandmarkComponent, PositionComponent]) => ({
        id,
        discovered: lm.discovered,
        x: p.x,
        z: p.z,
      }));
    const { foundIds, reward } = scanDiscoveries(pos, landmarks);
    for (const id of foundIds) {
      const lm = world.requireComponent(id, 'landmark');
      lm.discovered = true;
      onDiscover(lm);
    }
    if (reward > 0) playerState.coins += reward;
  };
}
