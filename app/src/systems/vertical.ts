/**
 * 垂直碰撞 / 站上模型規則（2026-12-24 使用者親玩裁決）。
 *
 * 原話：「跳起來 跳不到場景上／或是其他模型互動」。
 * 舊版跳躍只有拋物線動畫：腳永遠落回 y=0，水平碰撞不看高度，
 * 車頂、攤位、箱子、屋頂全都站不上去，模型只是擋路的牆。
 *
 * 本模組是純規則層（零 import，可單檔編譯給 live）：
 * 每個可站表面是一個 AABB（可帶 heading 旋轉）+ base（底面高）
 * + top（頂面高）。base 讓雨棚/肩膀這種「頭頂有東西、腳下能走」
 * 的形狀成立：地面貓頭高約 1.35，base 高於頭就不擋路；
 * 跳到 top 附近（STEP_UP 內）就攀上去站穩。
 * 世界內呈現（落塵、攤主喊話、推箱子、市民甩貓）由 live 膠水負責。
 */

export interface Surface {
  x: number;
  z: number;
  /** 半寬（local x）。 */
  hw: number;
  /** 半深（local z）。 */
  hd: number;
  /** 底面高度：低於貓頭就不擋地面通行（雨棚、肩膀）。 */
  base: number;
  /** 頂面高度：站上去時腳的 y。 */
  top: number;
  /** 旋轉角（rad），0 = 軸對齊。local +z 為前方。 */
  heading?: number;
  kind?: string;
}

/** 貓攀爬容忍：腳離頂面這麼近就搆得上去（貓不是人，爪子扒邊緣爬上去）。 */
export const STEP_UP = 0.8;
/** 走下小落差直接貼地（下樓梯不騰空）；超過就真的掉下去。 */
export const STEP_DOWN = 0.95;
/** 地面貓頭高：base 高於此不擋路。 */
export const CAT_HEAD = 1.35;
/** 跳躍重力：比舊版 26 重一點，落地乾脆不飄。 */
export const GRAVITY = 30;
/** 原地跳初速：apex = 12²/60 = 2.4，夠上車頂(2.04)/攤台(2.0)。 */
export const JUMP_VY = 12;
/** 跑撲跳初速：apex = 14²/60 ≈ 3.27，夠上雨棚(3.1)/貨箱堆(2.84)。 */
export const POUNCE_VY = 14;

export function jumpApex(vy: number): number {
  return (vy * vy) / (2 * GRAVITY);
}

/** 點是否在表面 footprint 內（margin 向外擴張，負值內縮）。 */
export function insideSurface(s: Surface, x: number, z: number, margin = 0): boolean {
  const dx = x - s.x;
  const dz = z - s.z;
  const h = s.heading ?? 0;
  const c = Math.cos(h);
  const sn = Math.sin(h);
  // 世界→local：前方 = (sin h, cos h)，右方 = (cos h, -sin h)
  const lx = dx * c - dz * sn;
  const lz = dx * sn + dz * c;
  return Math.abs(lx) <= s.hw + margin && Math.abs(lz) <= s.hd + margin;
}

/**
 * 這個表面現在擋不擋路：footprint 重疊（半徑 r）且
 * 頂面高過腳+攀爬容忍、底面低於貓頭，才是牆。
 * 腳已在頂面附近或以上 → 不擋（站上去/跳過去）；
 * 底面在頭頂以上 → 不擋（走過去，雨棚下/市民肩下）。
 */
export function blocksAt(s: Surface, x: number, z: number, r: number, feetY: number): boolean {
  if (s.top <= feetY + STEP_UP) return false;
  if (s.base >= feetY + CAT_HEAD) return false;
  return insideSurface(s, x, z, r);
}

/**
 * 腳下支撐：footprint 內、top 不高於 feetY+STEP_UP 的最高表面。
 * 回傳 top 與表面本身；都沒有就是地面 0 / null。
 * margin 內縮讓站在邊緣外一點點就掉下去，不黏邊。
 */
export function supportAt<T extends Surface>(
  surfaces: readonly T[],
  x: number,
  z: number,
  feetY: number,
): { top: number; surface: T | null } {
  let top = 0;
  let surface: T | null = null;
  for (const s of surfaces) {
    if (s.top > feetY + STEP_UP) continue;
    if (s.top <= top) continue;
    if (!insideSurface(s, x, z, -0.08)) continue;
    top = s.top;
    surface = s;
  }
  return { top, surface };
}

export type VerticalStep =
  | { state: 'grounded'; y: number; vy: 0; landed: boolean }
  | { state: 'airborne'; y: number; vy: number; landed: false };

/**
 * 一步垂直物理：給目前 y/vy 與腳下支撐 top，回新狀態。
 * - 騰空：重力積分；下落穿過支撐面 → 落地（landed）。
 * - 貼地：支撐小落差貼著走；支撐突然消失（走出邊緣）→ 騰空掉落。
 * - 支撐比腳高（攀上車頂邊緣）→ 直接站上去。
 */
export function stepVertical(
  y: number,
  vy: number,
  supportTop: number,
  dt: number,
  grounded: boolean,
): VerticalStep {
  if (grounded && vy <= 0) {
    if (supportTop >= y - STEP_DOWN) {
      return { state: 'grounded', y: supportTop, vy: 0, landed: false };
    }
    // 走出邊緣：開始掉落
    return { state: 'airborne', y, vy: 0, landed: false };
  }
  const nextVy = vy - GRAVITY * dt;
  const nextY = y + nextVy * dt;
  // 落地前提：上一刻腳已在支撐面附近或以上。
  // 在雨棚下原地跳，腳還在棚面下方就開始下落，不能瞬移到棚頂。
  if (nextVy <= 0 && nextY <= supportTop && y >= supportTop - STEP_UP) {
    return { state: 'grounded', y: supportTop, vy: 0, landed: true };
  }
  return { state: 'airborne', y: nextY, vy: nextVy, landed: false };
}
