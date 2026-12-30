/**
 * 四足步態（純函數，無 three/DOM）。
 * 學自開源 source（2026-12-30 讀原始碼，非 README）：
 * Fahadub/blender-auto-animator (MIT) auto_animator/aa_gait.py 的核心觀念——
 * 支撐期腳跟地面同速往後（不滑腳）、擺動期 Hermite 曲線離地前送、
 * duty factor 決定步態（walk 0.64 / trot 0.46 / gallop 0.30）。
 * 本檔為焗米自寫 TypeScript 實作，參數觀念致謝上游 MIT 專案。
 * 2026-12-30 第二輪讀碼：chvmp/libchamp (BSD-3) Raibert 步長觀念——
 * 步幅隨速度、phase 推進率由速度反推（支撐腳地面速度＝身體速度），
 * 修掉 reach 宣告未用、呼叫端亂給 phase 必滑腳的缺口。觀念致謝，不抄碼。
 */
export interface GaitParams {
  duty: number; // 支撐期佔週期比例
  lift: number; // 抬腳高度（腿長比例）
  reach: number; // 步幅（腿長倍數）
}
export const CAT_GAITS = {
  walk: { duty: 0.64, lift: 0.13, reach: 1.1 },
  trot: { duty: 0.46, lift: 0.19, reach: 1.65 },
  gallop: { duty: 0.3, lift: 0.24, reach: 2.4 },
} as const satisfies Record<string, GaitParams>;
export type CatGaitName = keyof typeof CAT_GAITS;
/** 四足落腳相位：walk 四拍（左後→左前→右後→右前），trot 對角同步，gallop 前後成組。 */
export const LEG_PHASE: Record<CatGaitName, Record<'FL' | 'FR' | 'HL' | 'HR', number>> = {
  walk: { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 },
  trot: { FL: 0, HR: 0, FR: 0.5, HL: 0.5 },
  gallop: { HL: 0, HR: 0.1, FL: 0.55, FR: 0.65 },
};
export interface FootPose {
  forward: number; // 步幅比例，+ 前
  height: number; // 腿長比例，0 貼地
  grounded: boolean;
}
/**
 * phase 0..1，0 = 落腳瞬間。支撐期 forward 線性後退（地面同速，不滑）；
 * 擺動期 Hermite 前送+抬腳。forward 以腿長為單位，支撐期總行程 = reach，
 * 所以 reach 真的決定步幅（舊版宣告了沒用，步幅被 duty 綁死）。
 */
export function footPose(gait: GaitParams, phase: number): FootPose {
  const p = ((phase % 1) + 1) % 1;
  const scale = gait.reach / gait.duty; // 支撐期斜率：reach 行程 / duty 相位
  const front = gait.reach / 2;
  if (p <= gait.duty) return { forward: front - p * scale, height: 0, grounded: true };
  const u = (p - gait.duty) / (1 - gait.duty);
  const back = -front;
  const v = -scale * (1 - gait.duty); // 離地/落腳速度 = 地面速度，銜接不跳
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
  const h10 = u ** 3 - 2 * u ** 2 + u;
  const h01 = -2 * u ** 3 + 3 * u ** 2;
  const h11 = u ** 3 - u ** 2;
  return {
    forward: h00 * back + h10 * v + h01 * front + h11 * v,
    height: gait.lift * Math.sin(Math.PI * u),
    grounded: false,
  };
}
/**
 * 速度→phase 推進（Raibert 觀念）：支撐腳相對身體後退速度必須等於身體速度，
 * 否則滑腳。phaseRate = speed·duty / (legLength·reach)（週期/秒）。
 * legLength 與 speed 同單位（公尺、公尺/秒）。
 */
export function advancePhase(
  gait: GaitParams,
  phase: number,
  speed: number,
  legLength: number,
  dt: number,
): number {
  if (!(legLength > 0) || !(dt > 0)) return phase;
  const rate = (Math.abs(speed) * gait.duty) / (legLength * gait.reach);
  return phase + rate * dt;
}
/** 依速度選步態（公尺/秒，貓尺度）：慢 walk、中 trot、快 gallop。 */
export function gaitForSpeed(speed: number): CatGaitName {
  const s = Math.abs(speed);
  if (s < 1.6) return 'walk';
  if (s < 4.5) return 'trot';
  return 'gallop';
}
export interface BodyPose {
  bob: number; // 上下起伏（腿長比例）
  pitch: number; // 前後俯仰（弧度）
}
/** 身體起伏：walk/trot 每週期兩起伏，gallop 一起伏加俯仰（脊柱彎伸）。 */
export function bodyPose(name: CatGaitName, phase: number): BodyPose {
  const p = ((phase % 1) + 1) % 1;
  if (name === 'gallop')
    return {
      bob: 0.09 * Math.sin(2 * Math.PI * p),
      pitch: 0.16 * Math.sin(2 * Math.PI * (p - 0.15)),
    };
  const amp = name === 'trot' ? 0.035 : 0.02;
  return { bob: amp * Math.sin(4 * Math.PI * p), pitch: 0.02 * Math.sin(4 * Math.PI * p) };
}
export function catLegs(
  name: CatGaitName,
  phase: number,
): Record<'FL' | 'FR' | 'HL' | 'HR', FootPose> {
  const gait = CAT_GAITS[name];
  const out = {} as Record<'FL' | 'FR' | 'HL' | 'HR', FootPose>;
  for (const leg of ['FL', 'FR', 'HL', 'HR'] as const)
    out[leg] = footPose(gait, phase + LEG_PHASE[name][leg]);
  return out;
}
