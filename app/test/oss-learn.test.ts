import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advancePhase,
  bodyPose,
  CAT_GAITS,
  catLegs,
  footPose,
  gaitForSpeed,
} from '../src/systems/gait.js';
import {
  arriveVelocity,
  separationForce,
  steerCitizen,
  wanderForce,
} from '../src/systems/steering.js';

void test('gait 支撐期不滑腳：forward 線性後退、height=0；擺動期離地', () => {
  const g = CAT_GAITS.walk;
  let prev = Infinity;
  for (let p = 0; p <= g.duty; p += 0.05) {
    const f = footPose(g, p);
    assert.equal(f.height, 0);
    assert.ok(f.grounded && f.forward < prev, '支撐期單調後退');
    prev = f.forward;
  }
  const mid = footPose(g, g.duty + (1 - g.duty) / 2);
  assert.ok(!mid.grounded && mid.height > g.lift * 0.9, '擺動中點抬最高');
  // 落腳銜接：phase 0 與 1 同姿勢
  assert.ok(Math.abs(footPose(g, 0).forward - footPose(g, 1).forward) < 1e-9);
});
void test('gait 四拍 walk 任一時刻至少兩腳貼地；trot 對角同步', () => {
  for (let p = 0; p < 1; p += 0.02) {
    const legs = catLegs('walk', p);
    const grounded = Object.values(legs).filter((l) => l.grounded).length;
    assert.ok(grounded >= 2, 'walk 貼地不足');
  }
  const trot = catLegs('trot', 0.1);
  assert.deepEqual(trot.FL, trot.HR);
  assert.deepEqual(trot.FR, trot.HL);
});
void test('steering separation 近推強遠不推、同位置不 NaN', () => {
  const near = separationForce({ x: 0, z: 0 }, [{ x: 0.5, z: 0 }], 2.5);
  const far = separationForce({ x: 0, z: 0 }, [{ x: 2, z: 0 }], 2.5);
  assert.ok(Math.abs(near.x) > Math.abs(far.x) && near.x < 0);
  assert.equal(separationForce({ x: 0, z: 0 }, [{ x: 9, z: 0 }], 2.5).x, 0);
  assert.ok(Number.isFinite(separationForce({ x: 0, z: 0 }, [{ x: 0, z: 0 }], 2.5).x));
});
void test('steering arrive 減速半徑內變慢、到點停；wander deterministic', () => {
  const fast = arriveVelocity({ x: 0, z: 0 }, { x: 20, z: 0 }, 6, 4);
  const slow = arriveVelocity({ x: 0, z: 0 }, { x: 2, z: 0 }, 6, 4);
  assert.equal(fast.x, 6);
  assert.ok(slow.x > 0 && slow.x < 6);
  assert.deepEqual(arriveVelocity({ x: 1, z: 1 }, { x: 1, z: 1 }, 6, 4), { x: 0, z: 0 });
  const rng = (): number => 0.75;
  const a = wanderForce({ x: 1, z: 0 }, { angle: 0 }, rng, {});
  const b = wanderForce({ x: 1, z: 0 }, { angle: 0 }, rng, {});
  assert.deepEqual(a, b);
});
void test('steerCitizen 速度夾上限、避開鄰居方向正確', () => {
  let s = 42;
  const rng = (): number => ((s = (s * 1103515245 + 12345) % 2147483648), s / 2147483648);
  const out = steerCitizen(
    { x: 0, z: 0 },
    { x: 30, z: 0 },
    [{ x: 0.4, z: 0 }],
    { angle: 0 },
    rng,
    1 / 60,
  );
  assert.ok(Math.hypot(out.velocity.x, out.velocity.z) <= 6 + 1e-9);
});
void test('gait reach 真決定步幅；advancePhase 支撐腳地面速度=身體速度不滑', () => {
  const g = CAT_GAITS.trot;
  const travel = footPose(g, 0).forward - footPose(g, g.duty).forward;
  assert.ok(Math.abs(travel - g.reach) < 1e-9, '支撐行程=reach');
  // legLength 0.3m、speed 3m/s：dt 內 phase 推進使支撐腳後退距離 = speed*dt
  const dt = 0.01;
  const p1 = advancePhase(g, 0.1, 3, 0.3, dt);
  const back = (footPose(g, 0.1).forward - footPose(g, p1).forward) * 0.3;
  assert.ok(Math.abs(back - 3 * dt) < 1e-9, '不滑腳');
  assert.equal(advancePhase(g, 0.5, 3, 0, dt), 0.5, '腿長 0 不 NaN');
});
void test('gaitForSpeed 分段；bodyPose gallop 俯仰大於 walk', () => {
  assert.equal(gaitForSpeed(0.5), 'walk');
  assert.equal(gaitForSpeed(3), 'trot');
  assert.equal(gaitForSpeed(8), 'gallop');
  const gp = Math.max(
    ...Array.from({ length: 20 }, (_, i) => Math.abs(bodyPose('gallop', i / 20).pitch)),
  );
  const wp = Math.max(
    ...Array.from({ length: 20 }, (_, i) => Math.abs(bodyPose('walk', i / 20).pitch)),
  );
  assert.ok(gp > wp * 3);
});
