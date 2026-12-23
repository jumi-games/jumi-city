import type { InputComponent, PositionComponent, VelocityComponent } from '../ecs/components.js';
import type { System } from '../ecs/world.js';
import { clamp } from '../shared/math.js';

export const PLAYER = {
  maxSpeed: 34,
  accel: 140,
  friction: 6,
  chargePerSec: 0.55,
  worldHalf: 308,
} as const;

export interface MovementStep {
  pos: PositionComponent;
  vel: VelocityComponent;
  speed: number;
}
export function stepMovement(
  pos: Readonly<PositionComponent>,
  vel: Readonly<VelocityComponent>,
  input: Readonly<Pick<InputComponent, 'x' | 'z'>>,
  dt: number,
): MovementStep {
  const len = Math.hypot(input.x, input.z);
  const dir = len > 1 ? { x: input.x / len, z: input.z / len } : input;
  let vx = vel.x + dir.x * PLAYER.accel * dt;
  let vz = vel.z + dir.z * PLAYER.accel * dt;
  const damp = Math.exp(-PLAYER.friction * dt);
  if (len === 0) {
    vx *= damp;
    vz *= damp;
  }
  const speed = Math.hypot(vx, vz);
  if (speed > PLAYER.maxSpeed) {
    vx = (vx / speed) * PLAYER.maxSpeed;
    vz = (vz / speed) * PLAYER.maxSpeed;
  }
  return {
    pos: {
      x: clamp(pos.x + vx * dt, -PLAYER.worldHalf, PLAYER.worldHalf),
      z: clamp(pos.z + vz * dt, -PLAYER.worldHalf, PLAYER.worldHalf),
    },
    vel: { x: vx, z: vz },
    speed: Math.hypot(vx, vz),
  };
}
export const stepCharge = (charge: number, holding: boolean, dt: number): number =>
  holding ? clamp(charge + PLAYER.chargePerSec * dt, 0, 1) : 0;
export const blastMultiplier = (charge: number): number => 1 + charge * 2.5;

export function createPlayerSystem(): System {
  return (world, dt) => {
    for (const [, player, pos, vel, input] of world.query(
      'player',
      'position',
      'velocity',
      'input',
    )) {
      const next = stepMovement(pos, vel, input, dt);
      Object.assign(pos, next.pos);
      Object.assign(vel, next.vel);
      player.charge = stepCharge(player.charge, input.charging, dt);
    }
  };
}
