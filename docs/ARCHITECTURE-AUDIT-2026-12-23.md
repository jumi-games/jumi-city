# Repo 架構盤點 + TS/Lint 重構（2026-12-23）

使用者判：repo 架構很差、單一 HTML 偷懶、好東西不能重用、TypeScript 不好嗎、Lint 基本。
結論：TS 很好，之前沒上是怕搬移期雙變數的藉口。`app/` 已全遷 TS strict + ESLint + Prettier + CI 閘門。

## 盤點（實查 2026-12-23 08:32 CST，排除 .git/node_modules/build）

| Repo | 檔案 | 大小 | 最大問題 |
|---|---|---|---|
| jumi-city | 128 | 5.3 MB | 主玩法仍單檔：`index.html` 3,661 行（2D 市長地圖）、`city3d/index.html` 3,358 行（3D 主遊戲）；`app/` 模組骨架還不是主玩法 |
| jumi-games | 2,210 | 124.2 MB | 147 款遊戲、assets 62 MB、games 40 MB；`city/` 是 jumi-city 的手動鏡像（整包複製）；多款單檔 HTML >100 KB（whack 1,358 KB、feeding 821 KB…） |

重複實證（內容雜湊相同，>50 KB）：

- jumi-games 四款遊戲（fishing/night-market/fridge-door/pixel-lamp-can）各複製一份 engine：
  renderer 163 KB、audio 85 KB、painted 75 KB 等 13 個檔案 ×4 —— 共用庫沒抽，改一處要改四處。
- three.module.min.js 671 KB + GLTFLoader 109 KB 在 wrong-angle 與 city/city3d 各一份。
- cat.png 220 KB 在 jumi-city 根目錄與 slice/ 各一份；jumi-games 亦有兩份。
- jumi-games/assets 已有 21 個 jumi-*.js 共用檔（core/juice/sprite/motion…）——有共用意識，
  但沒有型別、沒有 lint、沒有版本邊界，新遊戲仍常整包複製 engine。

小遊戲單檔沒問題（使用者原話：看規模）。問題只在大規模：貓城、engine 四複製、手動鏡像。

## 本次重構（app/，不碰正在改的 city3d 單檔）

- **TypeScript strict 全遷**：src/test/vite.config 全 .ts，刪光 .js 原始碼。
  tsconfig：`strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` +
  `noImplicitOverride` + `verbatimModuleSyntax`。three 鎖 0.160 + @types/three 0.160 對齊。
- **ECS 型別化**：`src/ecs/components.ts` ComponentMap 定義全部 component；
  `world.query('citizen','position')` 回傳型別化 tuple，`requireComponent` 取代非空斷言。
  內部儲存的 cast 只剩 world.ts 一處（邊界內），外面零 any。
- **共用庫**：`src/shared/`（math: clamp/distance/Vec2；rng: createRng 種子亂數），
  消滅三份 clamp、兩份 distance、全域可變 seed。systems/ecs/shared 由 lint 禁 import three/DOM。
- **ESLint flat config**：@eslint/js + typescript-eslint `strictTypeChecked` + `stylisticTypeChecked`
  + eslint-config-prettier；額外 no-explicit-any、no-non-null-assertion、no-floating-promises、
  strict-boolean-expressions、no-unnecessary-condition、restrict-template-expressions、eqeqeq。
- **Prettier**：singleQuote/printWidth 100/trailingComma all；`format:check` 進閘門。
- **CI 閘門**：`.github/workflows/ci.yml` 新增 `app-ts` job：
  `npm ci && npm run check`（typecheck + lint + format:check + test + build），
  與既有 city check/sim job 並行，任一紅擋 merge。

## TS+Lint 抓到的 anti-pattern（已修，不 suppress）

1. Stringly-typed ECS：component 以字串鍵、回傳 any → ComponentMap 型別化 query。
2. `getElementById` 可能 null 被忽略 → `requireElement` 明確 throw。
3. `world.query('vault')[0][1]` 未檢查 undefined（noUncheckedIndexedAccess）→ guard + throw。
4. 全域可變 `seed` 亂數 → `createRng(seed)` closure，狀態不外洩。
5. clamp 複製三份、distance 兩份 → `src/shared/` 單一來源。
6. `?? 0` 掩蓋缺欄位（coins/charge/bombs）→ 型別必填，缺了編譯就紅。
7. `Object.freeze` 常數無型別 → `as const` 字面型別。
8. node:test 浮動 Promise ×8（no-floating-promises）→ `void test(...)` 明確標記。
9. 每幀 `new THREE.Vector3` 配置 → 重用 cameraTarget。
10. 模板字串隱含 number 轉換 → restrict-template-expressions + String() 明確化。
11. 純規則層可能偷碰 DOM/three → lint no-restricted-globals/imports 邊界閘門。

## 還沒修（誠實，下一批）

- 主玩法仍在 `city3d/index.html` 單檔（3,358 行）：逐段搬進 app/ 的順序見 app/README，
  每段搬完 build+實機對照；搬完前 TS/Lint 只保護骨架，不保護主玩法——這是最大洞。
- jumi-games `city/` 手動鏡像：應改 CI 同步或 build 產物單向同步，消滅雙份 city3d。
- engine 四複製：抽 `assets/engine/` 共用 + 版本號，四款改引用；需逐款真玩驗證，不大爆炸。
- jumi-games 147 款小遊戲不遷 TS（規模不值得）；新大作一律 TS strict + lint 起步。
- systems 內 Object.assign 就地 mutation 是 ECS 刻意設計（純函數 tick + 邊界寫入），保留。

## 驗證

`cd app && npm run check` = typecheck + lint + format:check + test（8/8）+ build。
上線驗證：build 產物 city3d-build/ 本機 preview 實查；主站 /city/ 仍由舊單檔服務，未切換不宣稱。
