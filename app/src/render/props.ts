/**
 * 道具渲染層（2026-12-23 sculta，2026-12-27 起 Blender 資產同管線）。
 *
 * 道具 GLB 由 assets-src/props/gen_props.py 用 sculta CLI（外部工具，
 * GPL-3.0，引擎不進 runtime）量產，資產在 city3d/props/。
 * 本模組把每個 GLB 的所有 part 依「自發光 / 非自發光」合併成兩份
 * 頂點色幾何，再用 InstancedMesh 擺任意多個：一種道具固定 2 個
 * draw call，不因擺放數量膨脹。render 只畫圖，不改遊戲狀態；
 * 擺放座標與碰撞由呼叫端（live 膠水）決定。
 *
 * 單一真相：本檔是唯一實作。live 單檔 import 由本檔以
 * `npm run build:live` 編譯出的 `city3d/props.js`（check-live-sync
 * 閘門驗證同步）。import specifier（three / three/addons/）由 live
 * importmap 解析，app/ 由 Vite 解析，兩邊同一份程式碼。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface PropPlacement {
  x: number;
  z: number;
  /** Y 軸旋轉（弧度）。道具正面朝 +Z（sculta -Y 經 Y-up 轉換）。 */
  ry: number;
  scale: number;
}

export interface PropDef {
  /** GLB URL（相對 live 頁面）。 */
  url: string;
  placements: readonly PropPlacement[];
}

export interface PropsState {
  /** 成功載入的道具種類數。 */
  loaded: number;
  /** 載入失敗的道具種類數（誠實計數，不假裝）。 */
  failed: number;
  /** 已擺放的道具實例總數。 */
  instances: number;
  /** 自發光材質，呼叫端依晝夜調 color 倍率（白天暗、夜晚亮）。 */
  glowMats: THREE.MeshBasicMaterial[];
}

export function createPropsState(): PropsState {
  return { loaded: 0, failed: 0, instances: 0, glowMats: [] };
}

const EMISSIVE_EPS = 0.02;

function isEmissive(mat: THREE.Material): boolean {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  const e = mat.emissive;
  return e.r + e.g + e.b > EMISSIVE_EPS;
}

type PropMesh = THREE.Mesh;

function isPropMesh(o: THREE.Object3D): o is PropMesh {
  return (o as { isMesh?: boolean }).isMesh === true;
}

function bakedGeometry(mesh: PropMesh, world: THREE.Matrix4): THREE.BufferGeometry {
  const src = mesh.geometry;
  const geo = new THREE.BufferGeometry();
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const count = pos.count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const base = mat instanceof THREE.MeshStandardMaterial ? mat.color : new THREE.Color(0xffffff);
  // 自發光 part 用 emissive 色當頂點色，夜裡以 MeshBasicMaterial 亮起來；
  // 非自發光用 base color。GLB 顏色為 linear，three 讀入已是 linear。
  const tint =
    mat instanceof THREE.MeshStandardMaterial && isEmissive(mat)
      ? mat.emissive.clone().lerp(base, 0.35)
      : base;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(world);
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(world);
    positions.set([v.x, v.y, v.z], i * 3);
    if (src.hasAttribute('normal')) {
      n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      normals.set([n.x, n.y, n.z], i * 3);
    }
    colors.set([tint.r, tint.g, tint.b], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const index = src.getIndex();
  if (index !== null) geo.setIndex(index.clone());
  return geo;
}

function addInstanced(
  scene: THREE.Scene,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  placements: readonly PropPlacement[],
  shadow: boolean,
): void {
  // 空間 chunk (130u 格) + 緊包圍球: 實例散布全城但視錐外不畫
  // (2026-12-27 env2: 全城道具 frustumCulled=false 是 spawn tris 大戶)
  geo.computeBoundingSphere();
  const geoR = geo.boundingSphere ? geo.boundingSphere.radius : 4;
  const geoY = geo.boundingSphere ? geo.boundingSphere.center.y : 2;
  const chunks = new Map<string, PropPlacement[]>();
  for (const pl of placements) {
    const key = `${String(Math.floor(pl.x / 130))},${String(Math.floor(pl.z / 130))}`;
    const list = chunks.get(key);
    if (list) list.push(pl);
    else chunks.set(key, [pl]);
  }
  const dummy = new THREE.Object3D();
  for (const list of chunks.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    let cx = 0;
    let cz = 0;
    let maxScale = 0;
    list.forEach((pl, i) => {
      dummy.position.set(pl.x, 0, pl.z);
      dummy.rotation.set(0, pl.ry, 0);
      dummy.scale.setScalar(pl.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      cx += pl.x;
      cz += pl.z;
      maxScale = Math.max(maxScale, pl.scale);
    });
    cx /= list.length;
    cz /= list.length;
    let r = 4;
    for (const pl of list) r = Math.max(r, Math.hypot(pl.x - cx, pl.z - cz));
    mesh.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(cx, geoY * maxScale, cz),
      r + geoR * maxScale + 1,
    );
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/**
 * 載入全部道具定義並 instanced 擺放。失敗的種類計入 state.failed，
 * 不擋遊戲（道具是裝飾層，缺了城市照玩）。
 */
export function loadProps(scene: THREE.Scene, defs: readonly PropDef[], state: PropsState): void {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder); // Blender 道具 meshopt 壓縮 (2026-12-27)
  const solidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.08,
  });
  for (const def of defs) {
    if (def.placements.length === 0) continue;
    loader.load(
      def.url,
      (gltf) => {
        const solid: THREE.BufferGeometry[] = [];
        const glow: THREE.BufferGeometry[] = [];
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if (!isPropMesh(o)) return;
          const mat = Array.isArray(o.material) ? o.material[0] : o.material;
          const geo = bakedGeometry(o, o.matrixWorld);
          if (mat !== undefined && isEmissive(mat)) glow.push(geo);
          else solid.push(geo);
        });
        const solidGeo = solid.length > 0 ? mergeGeometries(solid) : null;
        if (solidGeo !== null) {
          addInstanced(scene, solidGeo, solidMat, def.placements, true);
        }
        const glowGeo = glow.length > 0 ? mergeGeometries(glow) : null;
        if (glowGeo !== null) {
          const glowMat = new THREE.MeshBasicMaterial({
            vertexColors: true,
            toneMapped: false,
          });
          state.glowMats.push(glowMat);
          addInstanced(scene, glowGeo, glowMat, def.placements, false);
        }
        state.loaded++;
        state.instances += def.placements.length;
      },
      undefined,
      () => {
        state.failed++;
      },
    );
  }
}
