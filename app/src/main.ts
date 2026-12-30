// 焗米貓城模組化入口（骨架）：Three 渲染 + ECS 世界 + systems 串接。
// 渲染進 src/render/（待建），規則進 src/systems/，本檔只做組裝與主迴圈。
import * as THREE from 'three';
import { createWorld, Position, Velocity } from './ecs/world.js';
import { createRng } from './shared/rng.js';
import {
  boostedDistricts,
  createEconomy,
  refreshDerived,
  tickEconomy,
  tryBoostDistrict,
  type BoostDistrict,
} from './systems/economy.js';
import { createCitizensSystem, hourOfDay, type Clock } from './systems/citizens.js';
import { createCrisisSystem } from './systems/crisis.js';
import { createExploreSystem } from './systems/explore.js';
import { createPlayerSystem } from './systems/player.js';
import { aabbFromCenter } from './systems/collision.js';
import { createHud } from './ui/hud.js';

function requireElement(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

const app = requireElement('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141a2e);
scene.fog = new THREE.Fog(0x141a2e, 320, 1100);
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 2400);
camera.position.set(0, 150, 190);
camera.lookAt(0, 0, 0);
scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x3a2a1a, 0.9));
const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
sun.position.set(160, 260, 90);
scene.add(sun);

const rand = createRng(20261223);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(900, 900),
  new THREE.MeshStandardMaterial({ color: 0x232838 }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

interface Block {
  x: number;
  z: number;
  h: number;
}
const N = 44;
const P = 18;
const blocks: Block[] = [];
for (let i = 0; i < N; i++) {
  for (let j = 0; j < N; j++) {
    if (rand() < 0.22) continue;
    blocks.push({
      x: (i - (N - 1) / 2) * P,
      z: (j - (N - 1) / 2) * P,
      h: 6 + rand() * rand() * 70,
    });
  }
}
/** 建築 footprint 半寬：渲染盒與碰撞 AABB 共用同一常數，改尺寸不會一邊忘改。 */
const BUILDING_HALF = 4.5;
const cityMesh = new THREE.InstancedMesh(
  new THREE.BoxGeometry(BUILDING_HALF * 2, 1, BUILDING_HALF * 2),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }),
  blocks.length,
);
{
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  blocks.forEach((b, k) => {
    dummy.position.set(b.x, b.h / 2, b.z);
    dummy.scale.set(1, b.h, 1);
    dummy.updateMatrix();
    cityMesh.setMatrixAt(k, dummy.matrix);
    cityMesh.setColorAt(k, color.setHSL(0.62 + rand() * 0.12, 0.35, 0.32 + rand() * 0.25));
  });
}
scene.add(cityMesh);

const world = createWorld();
const clock: Clock = { elapsed: 0 };
// 經濟系統（與 live 同一實作）：罐蓋錢包與 live 共用 city_caps。
function loadCaps(): number {
  try {
    const v: unknown = JSON.parse(localStorage.getItem('city_caps') ?? 'null');
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v | 0) : 40;
  } catch {
    return 40;
  }
}
const economy = createEconomy(loadCaps());
function saveCaps(): void {
  try {
    localStorage.setItem('city_caps', JSON.stringify(economy.caps));
  } catch {
    /* 存檔失敗不擋遊戲 */
  }
}
saveCaps();
const playerId = world.addEntity({
  player: { coins: 0, charge: 0 },
  position: Position(0, 60),
  velocity: Velocity(),
  input: { x: 0, z: 0, charging: false },
});
world.addEntity({ crisis: { active: false, severity: 0, level: 'none' } });

const LANDMARKS: readonly { name: string; x: number; z: number }[] = [
  { name: '金庫圓頂', x: 154, z: -182 },
  { name: '車站鐘塔', x: 0, z: -210 },
  { name: '市場拱門', x: -231, z: 14 },
  { name: '公園池塘', x: -210, z: 196 },
  { name: '燈籠街', x: 84, z: 84 },
];
for (const lm of LANDMARKS) {
  world.addEntity({
    landmark: { name: lm.name, discovered: false },
    position: Position(lm.x, lm.z),
  });
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.2, 60, 10),
    new THREE.MeshBasicMaterial({ color: 0xffb74d, transparent: true, opacity: 0.5 }),
  );
  beacon.position.set(lm.x, 30, lm.z);
  scene.add(beacon);
}

const CITIZEN_COUNT = 120;
for (let k = 0; k < CITIZEN_COUNT; k++) {
  world.addEntity({
    citizen: { hunger: rand() * 60, energy: 40 + rand() * 60, action: 'work' },
    position: Position((rand() - 0.5) * 560, (rand() - 0.5) * 560),
    velocity: Velocity(),
  });
}
const citizenMesh = new THREE.InstancedMesh(
  new THREE.CapsuleGeometry(0.7, 1.4, 3, 8),
  new THREE.MeshStandardMaterial({ color: 0xffd9a0 }),
  CITIZEN_COUNT,
);
scene.add(citizenMesh);

const playerMarker = new THREE.Mesh(
  new THREE.SphereGeometry(2.4, 20, 16),
  new THREE.MeshBasicMaterial({ color: 0xff8c42 }),
);
scene.add(playerMarker);

// 建築碰撞：同一份 blocks 資料轉 AABB（top=樓高，autostep 判定用）餵玩家移動，
// 渲染與規則看同一批建築，不再穿牆。約 1500 盒全掃，單玩家 60Hz 成本可忽略；
// 市民也要碰撞時再上空間雜湊。
const buildingColliders = blocks.map((b) =>
  aabbFromCenter(b.x, b.z, BUILDING_HALF, BUILDING_HALF, b.h),
);
world
  .addSystem(createPlayerSystem(buildingColliders))
  .addSystem(createCitizensSystem(clock))
  .addSystem(createCrisisSystem())
  .addSystem(
    createExploreSystem((lm) => {
      console.info(`[explore] 發現 ${lm.name}`);
    }),
  );

const keys = new Set<string>();
const BOOST_KEYS: Readonly<Record<string, BoostDistrict>> = {
  Digit1: 'market',
  Digit2: 'night',
  Digit3: 'port',
};
window.addEventListener('keydown', (e: KeyboardEvent) => {
  keys.add(e.code);
  const district = BOOST_KEYS[e.code];
  if (district !== undefined && tryBoostDistrict(economy, district).ok) saveCaps();
});
window.addEventListener('keyup', (e: KeyboardEvent) => {
  keys.delete(e.code);
});
function pollInput(): void {
  const input = world.requireComponent(playerId, 'input');
  input.x =
    (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
    (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  input.z =
    (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) -
    (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  input.charging = keys.has('Space');
}
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const hud = createHud(requireElement('hud'));
const dummy = new THREE.Object3D();
const cameraTarget = new THREE.Vector3();
let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function frame(now: number): void {
  requestAnimationFrame(frame);
  acc += Math.min((now - last) / 1000, 0.25);
  last = now;
  pollInput();
  while (acc >= STEP) {
    clock.elapsed += STEP;
    world.step(STEP);
    const econ = tickEconomy(economy, STEP, { running: true });
    if (econ.capsEarned > 0) saveCaps();
    for (const [, citizen, pos] of world.query('citizen', 'position')) {
      const wander = citizen.action === 'sleep' ? 0 : 3.2;
      pos.x += Math.sin(clock.elapsed * 0.4 + pos.z * 0.05) * wander * STEP;
      pos.z += Math.cos(clock.elapsed * 0.33 + pos.x * 0.05) * wander * STEP;
    }
    acc -= STEP;
  }

  const pos = world.requireComponent(playerId, 'position');
  const player = world.requireComponent(playerId, 'player');
  playerMarker.position.set(pos.x, 3 + player.charge * 4, pos.z);
  playerMarker.scale.setScalar(1 + player.charge * 0.9);
  camera.position.lerp(cameraTarget.set(pos.x, 150, pos.z + 190), 0.04);
  camera.lookAt(pos.x, 0, pos.z);

  world.query('citizen', 'position').forEach(([, , p], k) => {
    dummy.position.set(p.x, 1.6, p.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    citizenMesh.setMatrixAt(k, dummy.matrix);
  });
  citizenMesh.instanceMatrix.needsUpdate = true;

  refreshDerived(economy);
  const landmarks = world.query('landmark').map(([, l]) => l);
  const boostNames: Readonly<Record<BoostDistrict, string>> = {
    market: '市場加速',
    night: '夜市加速',
    port: '港邊加速',
  };
  hud.update({
    coins: player.coins,
    happiness: economy.happiness,
    stock: economy.stock,
    price: economy.price,
    population: economy.population,
    caps: economy.caps,
    boostLabel: boostedDistricts(economy)
      .map((k) => boostNames[k])
      .join(' '),
    discovered: landmarks.filter((l) => l.discovered).length,
    totalLandmarks: landmarks.length,
    hour: hourOfDay(clock.elapsed),
  });
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
