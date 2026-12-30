/**
 * 四足步態（純函數，無 three/DOM）。
 * 學自開源 source（2026-12-30 讀原始碼，非 README）：
 * Fahadub/blender-auto-animator (MIT) auto_animator/aa_gait.py 的核心觀念——
 * 支撐期腳跟地面同速往後（不滑腳）、擺動期 Hermite 曲線離地前送、
 * duty factor 決定步態（walk 0.64 / trot 0.46 / gallop 0.30）。
 * 本檔為焗米自寫 TypeScript 實作，參數觀念致謝上游 MIT 專案。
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
/** phase 0..1，0 = 落腳瞬間。支撐期 forward 線性後退（地面同速，不滑）；擺動期 Hermite 前送+抬腳。 */
export function footPose(gait: GaitParams, phase: number): FootPose {
  const p = ((phase % 1) + 1) % 1;
  const front = gait.duty / 2;
  if (p <= gait.duty) return { forward: front - p, height: 0, grounded: true };
  const u = (p - gait.duty) / (1 - gait.duty);
  const back = front - gait.duty;
  const v = -(1 - gait.duty); // 離地/落腳速度 = 地面速度，銜接不跳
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
