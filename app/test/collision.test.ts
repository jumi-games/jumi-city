import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aabbFromCenter,
  effectiveRadius,
  moveWithCollision,
  resolvePenetration,
  slideVelocity,
} from '../src/systems/collision.js';
import { stepMovement } from '../src/systems/player.js';

// 東邊一道牆：x 9..11、z -10..10、高 20（建築尺度）。角色停在牆面外 effectiveRadius 處。
const wall = aabbFromCenter(10, 0, 1, 10, 20);
const faceX = wall.minX - effectiveRadius();

void test('collision 正面擋：直撞停在牆面外 offset 處，重複推不穿不抖', () => {
  const hit = moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 0 }, [wall]);
  assert.ok(hit.hitX && !hit.hitZ);
  assert.ok(Math.abs(hit.pos.x - faceX) < 1e-9, `停在 ${String(faceX)}，實際 ${String(hit.pos.x)}`);
  assert.equal(hit.pos.z, 0);
  assert.deepEqual(hit.normal, { x: -1, z: 0 });
  const again = moveWithCollision(hit.pos, { x: 20, z: 0 }, [wall]);
  assert.deepEqual(again.pos, hit.pos, '貼牆再推位置不變');
});

void test('collision 斜滑：斜撞牆法線分量被吃掉、切線照走不黏牆', () => {
  const hit = moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 5 }, [wall]);
  assert.ok(hit.hitX && !hit.hitZ);
  assert.ok(Math.abs(hit.pos.x - faceX) < 1e-9);
  assert.equal(hit.pos.z, 5, '沿牆滑滿切線位移');
  // 貼牆後繼續斜推：x 不進牆、z 繼續滑
  const slide = moveWithCollision(hit.pos, { x: 3, z: 3 }, [wall]);
  assert.ok(Math.abs(slide.pos.x - faceX) < 1e-9);
  assert.equal(slide.pos.z, 8);
  // 速度分解同理：法線清零、切線保留；離牆速度不被吸回
  assert.deepEqual(slideVelocity({ x: 10, z: 3 }, { x: -1, z: 0 }), { x: 0, z: 3 });
  assert.deepEqual(slideVelocity({ x: -10, z: 3 }, { x: -1, z: 0 }), { x: -10, z: 3 });
  // slide=false：撞牆整步黏住，另一軸也不走
  const stuck = moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 5 }, [wall], { slide: false });
  assert.equal(stuck.pos.z, 0);
});

void test('collision 角落：兩牆口袋兩軸都擋，連推十次位置穩定不穿牆', () => {
  const northWall = aabbFromCenter(0, 10, 10, 1, 20);
  const faceZ = northWall.minZ - effectiveRadius();
  let pos = { x: 0, z: 0 };
  for (let i = 0; i < 10; i++) {
    const hit = moveWithCollision(pos, { x: 20, z: 20 }, [wall, northWall]);
    assert.ok(hit.hitX && hit.hitZ, '兩軸都擋');
    pos = hit.pos;
    assert.ok(Math.abs(pos.x - faceX) < 1e-9 && Math.abs(pos.z - faceZ) < 1e-9, '停在牆角');
  }
  // 出生壓進建築：沿最小穿透軸推出，不卡死在牆裡
  const freed = resolvePenetration({ x: 9.2, z: 0 }, [wall]);
  assert.ok(Math.abs(freed.x - faceX) < 1e-9, '推出到最近的西牆面');
});

void test('collision 高速不穿隧：單步位移 500 撞 0.5 厚薄牆照停，正反向皆然', () => {
  const thin = aabbFromCenter(50, 0, 0.25, 10, 20);
  const hit = moveWithCollision({ x: 0, z: 0 }, { x: 500, z: 0 }, [thin]);
  assert.ok(hit.hitX);
  assert.ok(Math.abs(hit.pos.x - (thin.minX - effectiveRadius())) < 1e-9);
  const back = moveWithCollision({ x: 100, z: 0 }, { x: -500, z: 0 }, [thin]);
  assert.ok(back.hitX);
  assert.ok(Math.abs(back.pos.x - (thin.maxX + effectiveRadius())) < 1e-9);
});

void test('collision autostep：台階 ≤0.35 跨得上不擋、高牆擋；腳站高處矮盒不擋', () => {
  const step = aabbFromCenter(10, 0, 1, 10, 0.35);
  const over = moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 0 }, [step]);
  assert.ok(!over.hitX && over.pos.x === 20, '低台階直接跨過');
  const tall = aabbFromCenter(10, 0, 1, 10, 0.4);
  assert.ok(moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 0 }, [tall]).hitX, '超過門檻就擋');
  const onRoof = moveWithCollision({ x: 0, z: 0 }, { x: 20, z: 0 }, [wall], { feetY: 20 });
  assert.ok(!onRoof.hitX, '腳在屋頂高，建築不再擋');
});

void test('player 接碰撞：stepMovement 撞建築停住、法線速度清零、切線速度保留', () => {
  const next = stepMovement({ x: faceX - 0.2, z: 0 }, { x: 30, z: 12 }, { x: 0, z: 0 }, 1 / 60, [
    wall,
  ]);
  assert.ok(next.pos.x <= faceX + 1e-9, '不進牆');
  assert.equal(next.vel.x, 0, '撞牆方向速度清零，不累積推牆');
  assert.ok(next.vel.z > 0 && next.pos.z > 0, '沿牆方向照滑');
  // 無建築資料時行為不變（舊呼叫端相容）
  const free = stepMovement({ x: 0, z: 0 }, { x: 30, z: 0 }, { x: 0, z: 0 }, 1 / 60);
  assert.ok(free.pos.x > 0 && free.vel.x > 0);
});
