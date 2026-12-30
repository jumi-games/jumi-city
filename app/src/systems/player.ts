import type { InputComponent, PositionComponent, VelocityComponent } from '../ecs/components.js';
import type { System } from '../ecs/world.js';
import { clamp } from '../shared/math.js';
import { moveWithCollision, slideVelocity, type AabbCollider } from './collision.js';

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
  colliders: readonly AabbCollider[] = [],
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
  // 先夾世界邊界再解碰撞：邊界夾完的位置若壓進建築，碰撞會把它推出來。
  const target = {
    x: clamp(pos.x + vx * dt, -PLAYER.worldHalf, PLAYER.worldHalf),
    z: clamp(pos.z + vz * dt, -PLAYER.worldHalf, PLAYER.worldHalf),
  };
  const moved = moveWithCollision(pos, { x: target.x - pos.x, z: target.z - pos.z }, colliders);
  // 撞牆只吃掉法線速度、切線保留（沿牆滑）；牆角兩軸都擋就全停。
  let outVel = { x: vx, z: vz };
  if (moved.hitX && moved.hitZ) outVel = { x: 0, z: 0 };
  else if (moved.hitX || moved.hitZ) outVel = slideVelocity(outVel, moved.normal);
  return {
    pos: moved.pos,
    vel: outVel,
    speed: Math.hypot(outVel.x, outVel.z),
  };
}
export const stepCharge = (charge: number, holding: boolean, dt: number): number =>
  holding ? clamp(charge + PLAYER.chargePerSec * dt, 0, 1) : 0;
export const blastMultiplier = (charge: number): number => 1 + charge * 2.5;

/** colliders＝建築 AABB（組裝層由建築資料轉入）；不傳＝無碰撞，舊行為。 */
export function createPlayerSystem(colliders: readonly AabbCollider[] = []): System {
  return (world, dt) => {
    for (const [, player, pos, vel, input] of world.query(
      'player',
      'position',
      'velocity',
      'input',
    )) {
      const next = stepMovement(pos, vel, input, dt, colliders);
      Object.assign(pos, next.pos);
      Object.assign(vel, next.vel);
      player.charge = stepCharge(player.charge, input.charging, dt);
    }
  };
}
