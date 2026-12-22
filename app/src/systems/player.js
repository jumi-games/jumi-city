// 玩家系統：移動整合 + 蓄力。輸入（鍵盤/觸控/搖桿）由 main 收集成
// input component，這裡只做物理與規則，方便 bot 實測與重播。
export const PLAYER = Object.freeze({
  maxSpeed: 34,          // 世界單位/秒
  accel: 140,
  friction: 6,           // 1/秒指數衰減
  chargePerSec: 0.55,    // 蓄力 0-1
  worldHalf: 308,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 純函數移動步：input = {x,z} 方向（未正規化亦可），回傳新 pos/vel
export function stepMovement(pos, vel, input, dt) {
  const len = Math.hypot(input.x, input.z);
  const dir = len > 1 ? { x: input.x / len, z: input.z / len } : input;
  let vx = vel.x + dir.x * PLAYER.accel * dt;
  let vz = vel.z + dir.z * PLAYER.accel * dt;
  const damp = Math.exp(-PLAYER.friction * dt);
  if (len === 0) { vx *= damp; vz *= damp; }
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

// 蓄力引爆：按住累積、放開結算倍率（骨架；正式結算走 economy/server）
export const stepCharge = (charge, holding, dt) =>
  holding ? clamp(charge + PLAYER.chargePerSec * dt, 0, 1) : 0;

export const blastMultiplier = (charge) => 1 + charge * 2.5;

export function createPlayerSystem() {
  return (world, dt) => {
    for (const [, player, pos, vel, input] of
      world.query('player', 'position', 'velocity', 'input')) {
      const next = stepMovement(pos, vel, input, dt);
      Object.assign(pos, next.pos);
      Object.assign(vel, next.vel);
      player.charge = stepCharge(player.charge ?? 0, !!input.charging, dt);
    }
  };
}
