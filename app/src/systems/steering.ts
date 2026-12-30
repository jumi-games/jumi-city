/**
 * NPC steering（純函數，無 three/DOM）。
 * 學自開源 source（2026-12-30 讀原始碼）：Mugen87/yuka (MIT)
 * src/steering/behaviors/{Wander,Separation,Arrive}Behavior.js——
 * wander = 前方圓上抖動目標、separation = 鄰居反距離推力、arrive = 減速半徑。
 * 本檔為焗米自寫 2D 版，觀念致謝上游 MIT 專案。
 */
export interface Vec2 {
  x: number;
  z: number;
}
const len = (v: Vec2): number => Math.hypot(v.x, v.z);
const norm = (v: Vec2): Vec2 => {
  const l = len(v) || 1e-6;
  return { x: v.x / l, z: v.z / l };
};
/** 鄰居越近推越強（1/d），同位置給固定小推力不爆 NaN。 */
export function separationForce(pos: Vec2, neighbors: readonly Vec2[], radius: number): Vec2 {
  let x = 0;
  let z = 0;
  for (const n of neighbors) {
    const d = { x: pos.x - n.x, z: pos.z - n.z };
    const l = len(d);
    if (l > radius) continue;
    const dir = l === 0 ? { x: 1, z: 0 } : norm(d);
    const w = 1 / Math.max(l, 0.05);
    x += dir.x * w;
    z += dir.z * w;
  }
  return { x, z };
}
/** 到目標：減速半徑外全速、內線性減速，到了停。回傳期望速度。 */
export function arriveVelocity(
  pos: Vec2,
  target: Vec2,
  maxSpeed: number,
  slowRadius: number,
): Vec2 {
  const d = { x: target.x - pos.x, z: target.z - pos.z };
  const l = len(d);
  if (l < 0.05) return { x: 0, z: 0 };
  const speed = maxSpeed * Math.min(1, l / Math.max(slowRadius, 1e-6));
  const dir = norm(d);
  return { x: dir.x * speed, z: dir.z * speed };
}
/** Wander 狀態：目標點在前方圓上隨機抖動再投影回圓，力指向該點。rng 注入保 deterministic。 */
export interface WanderState {
  angle: number;
}
export function wanderForce(
  heading: Vec2,
  state: WanderState,
  rng: () => number,
  opts: { radius?: number; distance?: number; jitter?: number; dt?: number } = {},
): { force: Vec2; state: WanderState } {
  const radius = opts.radius ?? 1;
  const distance = opts.distance ?? 5;
  const jitter = (opts.jitter ?? 5) * (opts.dt ?? 1 / 60);
  const angle = state.angle + (rng() * 2 - 1) * jitter;
  const h = norm(heading);
  const side = { x: -h.z, z: h.x };
  const local = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  const target = {
    x: h.x * distance + h.x * local.x + side.x * local.z,
    z: h.z * distance + h.z * local.x + side.z * local.z,
  };
  return { force: norm(target), state: { angle } };
}
/** 合成：arrive 主力 + separation 避擠 + wander 閒晃，夾 maxForce。 */
export function steerCitizen(
  pos: Vec2,
  target: Vec2,
  neighbors: readonly Vec2[],
  wander: WanderState,
  rng: () => number,
  dt: number,
): { velocity: Vec2; wander: WanderState } {
  const arrive = arriveVelocity(pos, target, 6, 4);
  const sep = separationForce(pos, neighbors, 2.5);
  const w = wanderForce(arrive.x || arrive.z ? arrive : { x: 1, z: 0 }, wander, rng, { dt });
  const idle = len(arrive) < 0.1;
  const v = {
    x: arrive.x + sep.x * 1.5 + (idle ? w.force.x * 1.2 : 0),
    z: arrive.z + sep.z * 1.5 + (idle ? w.force.z * 1.2 : 0),
  };
  const l = len(v);
  const capped = l > 6 ? { x: (v.x / l) * 6, z: (v.z / l) * 6 } : v;
  return { velocity: capped, wander: w.state };
}
