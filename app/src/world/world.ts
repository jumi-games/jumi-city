/**
 * 貓城世界地圖資料層（完整搬移自 live `city3d/index.html` 的
 * city grid & districts 段，數值與判定逐字不變）。
 *
 * 單一真相：本檔是唯一實作。app/ 直接 import；live 單檔 import 由本檔
 * 以 `npm run build:live` 編譯出的 `city3d/world.js`（check 閘門驗證
 * 產物與本檔同步，漂移即紅）。本檔刻意零 import，才能單檔編譯給 live。
 *
 * 44×44 blocks, pitch 14 → city is 616×616 units. i: west→east,
 * j: north→south. East strip is harbour + water.
 *
 * 純資料/純函數層：不碰 DOM / three。渲染（pads、建築、地標）由
 * 呼叫端讀這裡的資料畫，狀態不住在 mesh 裡。
 */

/** 八個陸地區（DIST / CENTERS 的鍵）。 */
export type LandDistrictKey =
  'home' | 'vault' | 'market' | 'night' | 'port' | 'station' | 'park' | 'nest';

/** districtAt 的回傳：八區之外，東側水域回 'water'（DIST 無此鍵）。 */
export type DistrictKey = LandDistrictKey | 'water';

export interface DistrictDef {
  name: string;
  sub: string;
  chip: string;
  pad: number;
  pal: readonly number[];
}

export const N = 44;
export const P = 14;
export const HALF = (N * P) / 2; // 308

export const cellX = (i: number): number => (i - (N - 1) / 2) * P;
export const cellZ = (j: number): number => (j - (N - 1) / 2) * P;
/** Road lines between blocks, k=0..44. */
export const roadCoord = (k: number): number => (k - N / 2) * P;

export const DIST: Record<LandDistrictKey, DistrictDef> = {
  home: {
    name: '住宅區',
    sub: '晾衣巷',
    chip: '#8d7fd6',
    pad: 0x2a2c4a,
    pal: [0x8d84c8, 0x7286c4, 0xa894c8, 0x7fa3b8, 0xc4b294, 0x9ab09a, 0xb88aa0],
  },
  vault: {
    name: '金庫區',
    sub: '圓頂金庫',
    chip: '#ffd23e',
    pad: 0x33302a,
    pal: [0x2e4a6e, 0x1f6e6a, 0x8a7434, 0x3a5a8a, 0x6e5a2e, 0x274b5e],
  },
  market: {
    name: '市場區',
    sub: '拱門市場',
    chip: '#2ec4a6',
    pad: 0x1e3a34,
    pal: [0x5aa888, 0xe0d4ae, 0x4f9a82, 0xc8b088, 0x7ab8a0],
  },
  night: {
    name: '夜市區',
    sub: '燈籠街',
    chip: '#ff5a3c',
    pad: 0x3d2026,
    pal: [0xa85a44, 0xb86a44, 0x9a5040, 0xc47a4a, 0x8a4a52],
  },
  port: {
    name: '港邊區',
    sub: '吊車與船',
    chip: '#3d8bfd',
    pad: 0x2c3440,
    pal: [0x5a7086, 0x8a5a44, 0x4a6a7a, 0x7a6a52],
  },
  station: {
    name: '車站區',
    sub: '時鐘塔',
    chip: '#c8d4e8',
    pad: 0x2e3244,
    pal: [0x8a94ae, 0xa8b0c4, 0x72809e, 0xb8a888],
  },
  park: { name: '公園區', sub: '池塘大樹', chip: '#57c98a', pad: 0x1e4a30, pal: [] },
  nest: {
    name: '焗米窩',
    sub: '貓耳屋',
    chip: '#ff9f2e',
    pad: 0x45301e,
    pal: [0xf2c078, 0xe8a860, 0xf6d49a, 0xe09050, 0xf0b884],
  },
};

export const hash2 = (i: number, j: number): number => {
  let h = Math.imul(i + 1, 374761393) ^ Math.imul(j + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export function districtAt(i: number, j: number): DistrictKey {
  if (i >= 41) return 'water';
  if (i >= 37) return 'port';
  if (i >= 28 && j <= 13) return 'vault';
  if (i >= 18 && i <= 26 && j <= 7) return 'station';
  if (i >= 18 && i <= 25 && j >= 18 && j <= 25) return 'nest';
  if (i >= 14 && i <= 25 && j >= 31 && j <= 41) return 'night';
  if (i <= 12 && j >= 30) return 'park';
  if (i <= 11 && j >= 18 && j <= 28) return 'market';
  if (hash2(i, j) < 0.035) return 'park'; // pocket parks sprinkled in housing
  return 'home';
}

/** Blocks kept clear for landmarks / plazas / pond / rail. */
export function reserved(i: number, j: number): boolean {
  if (i >= 20 && i <= 23 && j >= 20 && j <= 23) return true; // nest plaza
  if (i >= 31 && i <= 33 && j >= 5 && j <= 7) return true; // vault dome
  if (i >= 19 && i <= 25 && j >= 3 && j <= 5) return true; // station hall + tower
  if (j === 2 && i >= 12 && i <= 32) return true; // rail strip
  if (i >= 4 && i <= 7 && j >= 22 && j <= 24) return true; // market arch plaza
  if (j === 36 && i >= 15 && i <= 24) return true; // lantern street
  if (i >= 4 && i <= 8 && j >= 34 && j <= 38) return true; // park pond
  if (i === 40) return true; // pier + cranes
  return false;
}

/** Label / jump targets (cell coords). */
export const CENTERS: Record<LandDistrictKey, readonly [number, number]> = {
  home: [8, 7],
  vault: [32, 6],
  station: [22, 4],
  nest: [21.5, 21.5],
  market: [5.5, 23],
  night: [19.5, 36],
  park: [6, 36],
  port: [38.5, 21],
};
