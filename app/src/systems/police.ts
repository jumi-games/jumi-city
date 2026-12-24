/**
 * 警察系統 + 市民群體反應 + 司機肇事反應規則（2026-12-24 GTA 對標下一輪）。
 *
 * 使用者標準：「GTA 那這個為標準繼續修」。上一輪誠實缺口：警察只有
 * 建國一人徒步追、無警車/路障；市民圍觀只有喊話、無群體行為；
 * 駕駛撞人只煞停、不下車查看也不逃逸。本模組把三者的決策做成
 * 純規則（零 import，可單檔編譯給 live）：
 * - 警車編制：通緝星 → 追逐車/路障數；沿路網追逐的轉向目標
 *   （遠距離走道路、近距離切直線攔截）、車輛運動學（轉向率/加減速/
 *   倒車脫困）、路障落點（玩家前方路口橫停）、逮捕判定與罰款。
 * - 市民群體：圍觀半圓站位、成群逃跑（遠離威脅 + 互相推擠分離）、
 *   排隊站位與緩慢前進、群體台詞。
 * - 司機肇事：下車查看 vs 肇事逃逸的機率決策（依車速/通緝）、
 *   車牌生成（市民喊車牌用）、司機台詞。
 * 世界內呈現（警燈、警笛、拍照閃光、司機下車走路）由 live 膠水負責。
 */

export interface Vec {
  x: number;
  z: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** 角度差正規化到 (-π, π]。 */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/* ================= 警車編制 / 罰款 ================= */

export interface PolicePlan {
  /** 追逐警車數。 */
  chaseCars: number;
  /** 路障組數（警車橫停 + 三角錐封路）。 */
  roadblocks: number;
  /** 每組路障三角錐數（3 星升級：錐更多、封更滿）。 */
  conesPerBlock: number;
  /** 警車極速（世界單位/秒；玩家汽車 42、機車 48，警車靠攔截不靠直線）。 */
  copMaxSpeed: number;
}

/** 通緝星 → 警力編制：2 星一台追 + 一組路障；3 星兩台追 + 路障升級。 */
export function policePlan(stars: number): PolicePlan {
  if (stars >= 3) return { chaseCars: 2, roadblocks: 1, conesPerBlock: 9, copMaxSpeed: 41 };
  if (stars === 2) return { chaseCars: 1, roadblocks: 1, conesPerBlock: 6, copMaxSpeed: 36 };
  return { chaseCars: 0, roadblocks: 0, conesPerBlock: 0, copMaxSpeed: 0 };
}

/** 被捕罰款（罐蓋）：星越多罰越重，呼叫端再 min(錢包)。 */
export function fineFor(stars: number): number {
  if (stars >= 3) return 35;
  if (stars === 2) return 20;
  if (stars === 1) return 10;
  return 0;
}

/**
 * 逮捕成立判定：警員已下車貼近、玩家徒步且速度慢（跑得掉就不算抓到，
 * GTA 式：被逼停/下車才逮捕，高速駕駛中只能攔截逼停）。
 */
export function arrestReady(officerDist: number, playerSpeed: number, inVehicle: boolean): boolean {
  return !inVehicle && officerDist < 4.4 && playerSpeed < 7.5;
}

/** 警笛雙音頻率（Hz）：0.36 秒一切換，膠水層用振盪器合成。 */
export function sirenFreq(t: number): number {
  return Math.floor(t / 0.36) % 2 === 0 ? 720 : 960;
}

/* ================= 路網追逐 ================= */

/** 道路中心線座標：路網 pitch 間隔、線在 pitch 整數倍（roadCoord 對齊）。 */
export function nearestRoadLine(c: number, pitch: number): number {
  return Math.round(c / pitch) * pitch;
}

/**
 * 靠右車道偏移量：大道/次要/巷弄分級（k = 線序號，pitch 18、N 44 時
 * k = round(c/pitch) + 22）。偏移不能吃進建築面（巷弄淨寬 5.6）。
 */
export function laneForCoord(c: number, pitch: number): number {
  const k = Math.round(c / pitch) + 22;
  if (k % 8 === 0) return 4.8; // 大道外側車道
  if (k % 4 === 0) return 1.45; // 次要路
  return 0.8; // 巷弄共享路面
}

/** 警車出生點：玩家後方 dist 處、吸附到最近道路中心線（不憑空出現在巷內）。 */
export function copSpawnPoint(
  player: Vec,
  playerHeading: number,
  pitch: number,
  dist: number,
  side: number,
): Vec {
  const bx = player.x - Math.sin(playerHeading) * dist + Math.cos(playerHeading) * side;
  const bz = player.z - Math.cos(playerHeading) * dist - Math.sin(playerHeading) * side;
  const xv = nearestRoadLine(bx, pitch);
  const zh = nearestRoadLine(bz, pitch);
  // 吸附到離出生點較近的那條路
  return Math.abs(bx - xv) < Math.abs(bz - zh) ? { x: xv, z: bz } : { x: bx, z: zh };
}

/** 攔截瞄準點：往玩家速度方向預判 lead 秒（切到前方逼停的幾何核心）。 */
export function interceptPoint(player: Vec, pvx: number, pvz: number, lead: number): Vec {
  return { x: player.x + pvx * lead, z: player.z + pvz * lead };
}

export type CopRole = 'chase' | 'block';
export type CopDriveMode = 'road' | 'direct' | 'block-ahead';

export interface CopTarget extends Vec {
  mode: CopDriveMode;
}

/**
 * 警車這一刻該朝哪開：
 * - 遠（>30）：沿路網走（靠右車道、路口轉彎），不穿建築抄捷徑。
 * - 近：切直線攔截，瞄玩家前方預判點。
 * - block 角色且已跑到玩家前方：停在玩家正前方 11 單位煞停封路（逼停）。
 */
export function copDriveTarget(
  cop: Vec,
  player: Vec,
  pvx: number,
  pvz: number,
  pitch: number,
  role: CopRole,
): CopTarget {
  const dx = player.x - cop.x;
  const dz = player.z - cop.z;
  const dist = Math.hypot(dx, dz);
  const pSpeed = Math.hypot(pvx, pvz);

  if (role === 'block' && pSpeed > 6) {
    const ahead = ((cop.x - player.x) * pvx + (cop.z - player.z) * pvz) / pSpeed;
    if (ahead > 4 && dist < 42) {
      // 已在玩家前方：去玩家正前方煞停，讓玩家撞上/繞開/停下
      return {
        x: player.x + (pvx / pSpeed) * 12,
        z: player.z + (pvz / pSpeed) * 12,
        mode: 'block-ahead',
      };
    }
  }

  if (dist < 30) {
    const lead = pSpeed > 4 ? clamp(dist / 46, 0.25, 1.05) : 0;
    const p = interceptPoint(player, pvx, pvz, lead);
    return { x: p.x, z: p.z, mode: 'direct' };
  }

  // 沿路網：判斷警車在哪條路上（車道偏移內算在路上）
  const xv = nearestRoadLine(cop.x, pitch);
  const zh = nearestRoadLine(cop.z, pitch);
  const onV = Math.abs(cop.x - xv) < 3.6; // 在垂直路（沿 z 走）
  const onH = Math.abs(cop.z - zh) < 3.6; // 在水平路（沿 x 走）
  const playerLineX = nearestRoadLine(player.x, pitch);
  const playerLineZ = nearestRoadLine(player.z, pitch);

  // 沿水平路往玩家所在的垂直路口開（靠右：往 +x 車道在 +z 側）
  const alongH = (): CopTarget => {
    const dirX = Math.sign(playerLineX - cop.x) || 1;
    return {
      x: playerLineX,
      z: zh + dirX * laneForCoord(zh, pitch),
      mode: 'road',
    };
  };
  // 沿垂直路往玩家所在的水平路口開（往 +z 車道在 -x 側）
  const alongV = (): CopTarget => {
    const dirZ = Math.sign(playerLineZ - cop.z) || 1;
    return {
      x: xv - dirZ * laneForCoord(xv, pitch),
      z: playerLineZ,
      mode: 'road',
    };
  };

  if (onH && onV) {
    // 路口：往差距大的軸轉
    return Math.abs(dz) >= Math.abs(dx) ? alongV() : alongH();
  }
  if (onH) {
    // 已在玩家垂直路附近就轉進去，否則先開到那個路口
    if (Math.abs(cop.x - playerLineX) < 4.5) return alongV();
    return alongH();
  }
  if (onV) {
    if (Math.abs(cop.z - playerLineZ) < 4.5) return alongH();
    return alongV();
  }
  // 不在路上（被撞偏/出生吸附外）：先回到最近的路
  return Math.abs(cop.x - xv) < Math.abs(cop.z - zh)
    ? { x: xv, z: cop.z, mode: 'road' }
    : { x: cop.x, z: zh, mode: 'road' };
}

export interface CopState {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

export interface CopStep extends CopState {
  /** 與目標距離（步進前）。 */
  dist: number;
  /** 已抵達目標半徑內（膠水層據此下車逮捕/煞停）。 */
  arrived: boolean;
}

/**
 * 警車一步運動學：轉向率隨速度變鈍、加減速有上限、朝向誤差大先減速、
 * 目標在正後方且近距離時倒車（被玩家甩到車尾不原地打轉）。
 * arriveR > 0 時接近目標減速停穩（逮捕/封路）；= 0 則全速攔截撞擊。
 */
export function stepCop(
  cop: CopState,
  target: Vec,
  dt: number,
  maxSpeed: number,
  arriveR: number,
): CopStep {
  const dx = target.x - cop.x;
  const dz = target.z - cop.z;
  const dist = Math.hypot(dx, dz);
  const want = Math.atan2(dx, dz);
  const err = angleDiff(want, cop.heading);

  // 倒車：目標在正後方、距離近、車速低 → 倒著貼過去再轉正
  const reversing = Math.abs(err) > 2.35 && dist < 15 && Math.abs(cop.speed) < 6;
  let speed = cop.speed;
  let heading = cop.heading;
  if (reversing) {
    speed = clamp(speed - 20 * dt, -9, maxSpeed);
    heading += clamp(-err, -1, 1) * 1.5 * dt * Math.sign(speed || -1);
  } else {
    const turnRate = clamp(2.7 - Math.abs(speed) * 0.045, 1.05, 2.7);
    heading += clamp(err, -turnRate * dt, turnRate * dt);
    let desired = maxSpeed * clamp(1 - Math.abs(err) / Math.PI, 0.22, 1);
    if (arriveR > 0) desired = Math.min(desired, Math.max(0, (dist - arriveR) * 1.15));
    const accel = desired > speed ? 27 : 46; // 煞車比加速兇
    speed += clamp(desired - speed, -accel * dt, accel * dt);
  }
  return {
    x: cop.x + Math.sin(heading) * speed * dt,
    z: cop.z + Math.cos(heading) * speed * dt,
    heading,
    speed,
    dist,
    arrived: dist <= Math.max(arriveR, 2.2),
  };
}

/**
 * 路障落點：玩家前方 ahead 處吸附到最近路口，警車橫停封住該路口
 * 進出方向。axis = 被封道路的走向（'z' = 垂直路，玩家沿 z 來）。
 */
export function roadblockSpot(
  player: Vec,
  playerHeading: number,
  pitch: number,
  ahead: number,
): { x: number; z: number; axis: 'x' | 'z'; carHeading: number } {
  const fx = Math.sin(playerHeading);
  const fz = Math.cos(playerHeading);
  const px = player.x + fx * ahead;
  const pz = player.z + fz * ahead;
  const axis: 'x' | 'z' = Math.abs(fz) >= Math.abs(fx) ? 'z' : 'x';
  if (axis === 'z') {
    // 封垂直路：落點在該路中心線、最近的水平路口；警車橫停（車頭朝 ±x）
    return {
      x: nearestRoadLine(px, pitch),
      z: nearestRoadLine(pz, pitch),
      axis,
      carHeading: Math.PI / 2,
    };
  }
  return {
    x: nearestRoadLine(px, pitch),
    z: nearestRoadLine(pz, pitch),
    axis,
    carHeading: 0,
  };
}

/* ================= 市民群體行為 ================= */

export interface CrowdSlot extends Vec {
  /** 站定後面向（圍觀看中心、排隊看攤位）。 */
  heading: number;
}

/**
 * 圍觀半圓站位：市民站在事件中心外 radius 處、朝向 sideAngle 那一側
 * 張開 ±78° 半圓，全部面向中心（指指點點/拍照的幾何）。
 */
export function gatherSlots(
  cx: number,
  cz: number,
  count: number,
  radius: number,
  sideAngle: number,
): CrowdSlot[] {
  const slots: CrowdSlot[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const ang = sideAngle + (t - 0.5) * 2.72; // ±78°
    const r = radius + (i % 2) * 1.7; // 前後兩排，不擠成一線
    const x = cx + Math.sin(ang) * r;
    const z = cz + Math.cos(ang) * r;
    slots.push({ x, z, heading: Math.atan2(cx - x, cz - z) });
  }
  return slots;
}

/**
 * 成群逃跑一步：遠離威脅 + 鄰居太近互相推擠分離（散開不疊人）。
 * 回傳新位置與朝向；moved = 本步位移（QA 量逃跑位移用）。
 */
export function fleeStep(
  pos: Vec,
  threat: Vec,
  neighbors: readonly Vec[],
  dt: number,
  speed: number,
): { x: number; z: number; heading: number; moved: number } {
  let vx = pos.x - threat.x;
  let vz = pos.z - threat.z;
  const d = Math.hypot(vx, vz) || 1;
  vx /= d;
  vz /= d;
  // 推擠：1.7 內鄰居往外推，越近推越兇
  for (const n of neighbors) {
    const nx = pos.x - n.x;
    const nz = pos.z - n.z;
    const nd = Math.hypot(nx, nz);
    if (nd > 0.01 && nd < 1.7) {
      const push = ((1.7 - nd) / 1.7) * 1.15;
      vx += (nx / nd) * push;
      vz += (nz / nd) * push;
    }
  }
  const vl = Math.hypot(vx, vz) || 1;
  const step = speed * dt;
  return {
    x: pos.x + (vx / vl) * step,
    z: pos.z + (vz / vl) * step,
    heading: Math.atan2(vx, vz),
    moved: step,
  };
}

/**
 * 排隊站位：anchor = 攤位前第一位，隊伍沿 dirAngle 往後排，
 * advance（0–1）讓整隊緩慢往前挪一格（買完一位前進一位的動畫量）。
 */
export function queueSlots(
  anchor: Vec,
  dirAngle: number,
  count: number,
  spacing: number,
  advance: number,
): CrowdSlot[] {
  const bx = Math.sin(dirAngle);
  const bz = Math.cos(dirAngle);
  const slots: CrowdSlot[] = [];
  for (let i = 0; i < count; i++) {
    const back = Math.max(0, i - advance) * spacing;
    slots.push({
      x: anchor.x + bx * back,
      z: anchor.z + bz * back,
      heading: Math.atan2(-bx, -bz), // 面向攤位
    });
  }
  return slots;
}

const GATHER_LINES = [
  '哇！市長又搞事了',
  '快拍快拍！這要上新聞',
  '圍觀圍觀，別擠我',
  '焗米出手必屬精品',
  '這貓城天天有戲看',
] as const;

const FLEE_LINES = ['快跑啊！', '救命！別推我！', '市長又暴走了！', '閃開閃開！'] as const;

const QUEUE_SCOLDS = [
  '排隊啦市長！',
  '插隊喔！後面排去！',
  '我們排很久了欸',
  '市長也要排隊啦',
] as const;

function pickLine(lines: readonly string[], seed: number): string {
  const idx = Math.abs(Math.floor(seed)) % lines.length;
  return lines[idx] ?? lines[0] ?? '';
}

export function gatherLine(seed: number): string {
  return pickLine(GATHER_LINES, seed);
}

export function fleeLine(seed: number): string {
  return pickLine(FLEE_LINES, seed);
}

export function queueScoldLine(seed: number): string {
  return pickLine(QUEUE_SCOLDS, seed);
}

/* ================= 司機肇事反應 ================= */

export type DriverAction = 'stop-check' | 'flee';

/**
 * 司機撞到焗米後的決策：下車查看道歉 vs 肇事逃逸。
 * 逃逸機率隨車速上升（開越快越心虛）、通緝中更怕被攔（+0.15）；
 * roll 為 [0,1) 隨機數由呼叫端注入（可測、兩種結果都真的會發生）。
 */
export function driverDecision(roll: number, speed: number, stars: number): DriverAction {
  const fleeP = clamp(0.3 + Math.max(0, speed - 9) * 0.022 + (stars >= 2 ? 0.15 : 0), 0.3, 0.72);
  return roll < fleeP ? 'flee' : 'stop-check';
}

/** 車牌（市民喊肇逃車牌用）：種子決定，格式 ABC-1234。 */
export function plateFor(seed: number): string {
  let s = Math.abs(Math.floor(seed)) + 7;
  const next = (): number => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s;
  };
  const letter = (): string => String.fromCharCode(65 + (next() % 26));
  const num = String(next() % 10000).padStart(4, '0');
  return `${letter()}${letter()}${letter()}-${num}`;
}

const DRIVER_APOLOGY = [
  '對不起對不起！市長你沒事吧？',
  '天啊我撞到焗米了！要不要去醫院？',
  '我真的沒看到！賠你罐頭好不好？',
] as const;

const DRIVER_FLEE_SHOUT = [
  '肇事逃逸！記車牌！',
  '撞了就跑！太過分了！',
  '快記車牌！報警抓他！',
] as const;

export function driverApologyLine(seed: number): string {
  return pickLine(DRIVER_APOLOGY, seed);
}

export function driverFleeShoutLine(seed: number, plate: string): string {
  return `${pickLine(DRIVER_FLEE_SHOUT, seed)} ${plate}！`;
}
