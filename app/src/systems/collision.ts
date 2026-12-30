/**
 * 角色碰撞（純函數，無 three/DOM）：圓形角色 vs 軸對齊盒（AABB）建築。
 *
 * 學自開源 source（2026-12-30 讀原始碼，見 oss-learn3 研究筆記），自寫實作、不抄碼：
 * - dimforge/rapier（Apache-2.0）KinematicCharacterController 參數觀念：
 *   offset＝與牆保持身高 1% 間隙（預設 Relative(0.01)）、slide＝撞牆只吃掉
 *   法線分量、切線分量保留（沿牆滑不黏牆）、autostep＝低於門檻的台階
 *   自動跨上不擋路。snap-to-ground（下台階貼地）需要垂直移動才成立，
 *   app 玩家目前只有平面移動，故不宣告假參數，等跳躍進 app 再接。
 * - phaserjs/phaser（MIT）Arcade 物理觀念：分軸分離——X、Z 兩軸分開
 *   解算，不解衝量只推開；分離後留一小段 bias 間隙防黏（此處由 offset 擔任）。
 *
 * 解算方式（自寫）：角色當半徑 r 的圓，盒子以 r+offset 向外擴張後
 * 角色退化成一個點；每軸用掃掠（sweep）夾住位移，位移再大也停在牆面，
 * 不靠子步進，所以高速不會穿隧。起始位置若已陷進盒內（出生點壓到建築），
 * 先沿最小穿透軸推出，避免卡死。
 * 擴張盒的角是方的（圓角被方形化）：貼著建築凸角滑時會比真圓多擋
 * 約 (√2−1)·r，換來的是角落行為穩定不抖；街道寬 9、r=0.9 下無感。
 */
import { CAT_HEAD } from './vertical.js';

export interface AabbCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** 頂面高度（地面為 0）。省略＝無限高，永遠擋；≤ 腳高+autostep 則跨得上去、不擋。 */
  top?: number;
}

export interface CollisionOptions {
  /** 角色半徑。預設 CHARACTER_COLLISION.radius。 */
  radius?: number;
  /** 身高，只用來算 offset 間隙。預設貓頭高 CAT_HEAD（與 vertical.ts 同一把尺）。 */
  height?: number;
  /** 與牆間隙的絕對值；省略＝height × offsetRatio（Rapier Relative(0.01) 觀念）。 */
  offset?: number;
  /** true＝撞牆沿牆滑（預設）；false＝撞牆整步黏住（另一軸也不走）。 */
  slide?: boolean;
  /** 自動跨上的台階高上限。預設 0.35；注意這是走路台階，不是 vertical.ts 的攀爬容忍 STEP_UP=0.8。 */
  autostep?: number;
  /** 腳的高度。預設 0（地面）。站在屋頂時傳屋頂高，矮於腳+autostep 的盒子就不擋。 */
  feetY?: number;
}

export const CHARACTER_COLLISION = {
  radius: 0.9,
  height: CAT_HEAD,
  /** Rapier offset 預設 Relative(0.01)：間隙＝身高 1%。 */
  offsetRatio: 0.01,
  autostep: 0.35,
} as const;

/** 中心＋半寬深建盒（建築資料多半是中心點＋尺寸，轉換集中一處不散寫）。 */
export function aabbFromCenter(
  centerX: number,
  centerZ: number,
  halfX: number,
  halfZ: number,
  top?: number,
): AabbCollider {
  const box: AabbCollider = {
    minX: centerX - halfX,
    maxX: centerX + halfX,
    minZ: centerZ - halfZ,
    maxZ: centerZ + halfZ,
  };
  if (top !== undefined) box.top = top;
  return box;
}

/** 實際碰撞半徑＝身體半徑＋offset 間隙。 */
export function effectiveRadius(options?: CollisionOptions): number {
  const radius = Math.max(0, options?.radius ?? CHARACTER_COLLISION.radius);
  const height = options?.height ?? CHARACTER_COLLISION.height;
  const offset = Math.max(0, options?.offset ?? height * CHARACTER_COLLISION.offsetRatio);
  return radius + offset;
}

/** 這個盒子在目前腳高擋不擋路：頂面跨得上去（autostep）就不擋。 */
export function blocksAtFeet(box: AabbCollider, feetY: number, autostep: number): boolean {
  return box.top === undefined || box.top > feetY + autostep;
}

interface Resolved {
  r: number;
  slide: boolean;
  autostep: number;
  feetY: number;
}
function resolve(options?: CollisionOptions): Resolved {
  return {
    r: effectiveRadius(options),
    slide: options?.slide ?? true,
    autostep: options?.autostep ?? CHARACTER_COLLISION.autostep,
    feetY: options?.feetY ?? 0,
  };
}

export interface Vec {
  x: number;
  z: number;
}

/**
 * 已陷進盒內時沿最小穿透軸推出到牆面。推完可能又陷進鄰盒（牆角口袋），
 * 故迭代幾輪；上限 4 輪防兩盒夾縫來回彈（夾縫比角色窄時停在最後位置，
 * 不無限抖）。沒陷進任何盒時原樣回傳。
 */
export function resolvePenetration(
  pos: Readonly<Vec>,
  colliders: readonly AabbCollider[],
  options?: CollisionOptions,
): Vec {
  const p = resolve(options);
  return depenetrate(pos.x, pos.z, colliders, p);
}

function depenetrate(
  startX: number,
  startZ: number,
  colliders: readonly AabbCollider[],
  p: Resolved,
): Vec {
  let x = startX;
  let z = startZ;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const box of colliders) {
      if (!blocksAtFeet(box, p.feetY, p.autostep)) continue;
      const loX = box.minX - p.r;
      const hiX = box.maxX + p.r;
      const loZ = box.minZ - p.r;
      const hiZ = box.maxZ + p.r;
      if (x <= loX || x >= hiX || z <= loZ || z >= hiZ) continue;
      const pushLeft = x - loX;
      const pushRight = hiX - x;
      const pushDown = z - loZ;
      const pushUp = hiZ - z;
      const smallest = Math.min(pushLeft, pushRight, pushDown, pushUp);
      if (smallest === pushLeft) x = loX;
      else if (smallest === pushRight) x = hiX;
      else if (smallest === pushDown) z = loZ;
      else z = hiZ;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}

const EPS = 1e-9;

/** 沿 X 軸掃掠：z 在擴張盒範圍內（嚴格內部，貼邊滑行不算擋）且路徑跨過牆面就停在牆面。 */
function sweepX(
  x: number,
  z: number,
  dx: number,
  colliders: readonly AabbCollider[],
  p: Resolved,
): { x: number; hit: boolean } {
  let nextX = x + dx;
  let hit = false;
  for (const box of colliders) {
    if (!blocksAtFeet(box, p.feetY, p.autostep)) continue;
    if (z <= box.minZ - p.r || z >= box.maxZ + p.r) continue;
    if (dx > 0) {
      const face = box.minX - p.r;
      if (x <= face + EPS && nextX > face) {
        nextX = face;
        hit = true;
      }
    } else if (dx < 0) {
      const face = box.maxX + p.r;
      if (x >= face - EPS && nextX < face) {
        nextX = face;
        hit = true;
      }
    }
  }
  return { x: nextX, hit };
}

function sweepZ(
  x: number,
  z: number,
  dz: number,
  colliders: readonly AabbCollider[],
  p: Resolved,
): { z: number; hit: boolean } {
  let nextZ = z + dz;
  let hit = false;
  for (const box of colliders) {
    if (!blocksAtFeet(box, p.feetY, p.autostep)) continue;
    if (x <= box.minX - p.r || x >= box.maxX + p.r) continue;
    if (dz > 0) {
      const face = box.minZ - p.r;
      if (z <= face + EPS && nextZ > face) {
        nextZ = face;
        hit = true;
      }
    } else if (dz < 0) {
      const face = box.maxZ + p.r;
      if (z >= face - EPS && nextZ < face) {
        nextZ = face;
        hit = true;
      }
    }
  }
  return { z: nextZ, hit };
}

export interface CollisionMove {
  pos: Vec;
  hitX: boolean;
  hitZ: boolean;
  /**
   * 被擋方向的反向（牆面法線的軸向分量）：hitX 時 x=−sign(delta.x)，餘類推。
   * 兩軸都擋（牆角）時兩個分量都非零，不是單位向量，呼叫端要當兩面牆處理。
   */
  normal: Vec;
}

/**
 * 分軸分離移動：位移較大的軸先走（Phaser 重力軸優先的平面版），
 * 一軸被牆吃掉、另一軸照走＝沿牆滑。slide=false 時第一軸撞牆就整步停。
 */
export function moveWithCollision(
  pos: Readonly<Vec>,
  delta: Readonly<Vec>,
  colliders: readonly AabbCollider[],
  options?: CollisionOptions,
): CollisionMove {
  const p = resolve(options);
  const start = depenetrate(pos.x, pos.z, colliders, p);
  let { x, z } = start;
  let hitX = false;
  let hitZ = false;
  if (Math.abs(delta.x) >= Math.abs(delta.z)) {
    const sweptX = sweepX(x, z, delta.x, colliders, p);
    x = sweptX.x;
    hitX = sweptX.hit;
    if (p.slide || !hitX) {
      const sweptZ = sweepZ(x, z, delta.z, colliders, p);
      z = sweptZ.z;
      hitZ = sweptZ.hit;
    }
  } else {
    const sweptZ = sweepZ(x, z, delta.z, colliders, p);
    z = sweptZ.z;
    hitZ = sweptZ.hit;
    if (p.slide || !hitZ) {
      const sweptX = sweepX(x, z, delta.x, colliders, p);
      x = sweptX.x;
      hitX = sweptX.hit;
    }
  }
  const end = depenetrate(x, z, colliders, p);
  return {
    pos: end,
    hitX,
    hitZ,
    normal: {
      x: hitX ? -Math.sign(delta.x) : 0,
      z: hitZ ? -Math.sign(delta.z) : 0,
    },
  };
}

/**
 * Rapier slide 分解：速度拆成法線分量＋切線分量，撞牆只吃掉法線分量。
 * normal 須為單位向量；速度本來就離牆（dot ≥ 0）時原樣回傳，不吸回牆。
 */
export function slideVelocity(vel: Readonly<Vec>, normal: Readonly<Vec>): Vec {
  const dot = vel.x * normal.x + vel.z * normal.z;
  if (dot >= 0) return { x: vel.x, z: vel.z };
  return { x: vel.x - dot * normal.x, z: vel.z - dot * normal.z };
}
