# 焗米貓城 app/ — Vite + TypeScript strict + Three.js + ECS 遷移骨架

使用者已批准開發；本目錄是把 `city3d/index.html`（單檔，約 2,287 行 / 116 KB，
vendored three r160）遷移到模組化架構的第一步。舊版不動、並存，
新版 build 到 `../city3d-build/`，驗證通過才切換主站鏡像指向。

## 為啥單一 HTML 不行了

單檔當初的優點是真的：零建置、丟上靜態主機就跑、vendored three 不吃 CDN。
但貓城已是大作格局，單檔的代價開始反噬：

1. **多人/多員工並行必衝突**：所有系統擠在同一個檔案、同一個全域作用域，
   兩個人同時改市民與經濟就是 merge 地獄（本次任務就得明文「別碰 index.html」）。
2. **規則測不了**：經濟公式、市民決策、危機升級全跟渲染與 DOM 纏在一起，
   沒辦法 import 進 node 跑單元測試/bot 模擬；`tools/` 只好另抄一份 city-core，
   兩份公式遲早漂移。
3. **改一處怕全站**：沒有模組邊界，任何全域變數都能被任何段落改，
   空間退化那種「加演出把大世界改沒了」就是無邊界的典型事故。
4. **載入與快取**：116 KB HTML 每次改一行全量重下；拆 chunk 後 three 本體
   獨立快取，改遊戲邏輯只重下小 chunk。
5. **工具鏈缺席**：沒有 HMR（改完要手動重整+重跑生成）、沒有 sourcemap
   定位、沒有 tree-shaking、沒有 CI 能跑的 test/build 閘門。

Vite 的代價（node_modules、build 步驟）用 CI 自動化吸收，不轉嫁給玩家：
玩家拿到的仍是純靜態檔案。

## 技術選型

| 項目 | 選擇 | 理由 |
|---|---|---|
| 建置 | Vite ^6 | HMR、相對 base、manualChunks；零設定起步 |
| 渲染 | three **0.160.0**（鎖版） | 與 vendored r160 完全對齊，搬移時 API 行為不變；升級另開任務逐版驗 |
| 架構 | 簡易 ECS（自寫 `src/ecs/world.js`） | entity=id、component=純資料、system=函數；不引入 bitECS 等依賴，先立邊界，市民數真的爆了再換儲存層 |
| 語言 | TypeScript strict | 2026-12-23 全遷：strict+noUncheckedIndexedAccess+exactOptionalPropertyTypes；ESLint strictTypeChecked + Prettier 進 CI 閘門 |
| 測試 | node:test | 零依賴，CI 直接跑 |

## 模組邊界（鐵律）

```
app/
  index.html            入口殼（只放 #app / #hud / script）
  vite.config.js        base './'、outDir ../city3d-build、three 獨立 chunk
  src/
    main.js             組裝層：renderer/scene/輸入/主迴圈；不放遊戲規則
    ecs/world.js        ECS 核心 + component 工廠；不 import three、不碰 DOM
    world/
      world.ts          世界地圖資料層（2026-12-23 自 live 完整搬入，見下）
    systems/            純規則：可 import 進 node 測，不碰 DOM、不建 mesh
      economy.ts        經濟系統（2026-12-23 自 live 完整搬入，見下）
      citizens.js       作息相位/需求/行為決策
      crisis.js         危機升級/壓制/災變判定
      explore.js        地標發現半徑/獎勵/探索率
      player.js         移動整合/蓄力（輸入以 component 餵入，bot 可重播）
    ui/hud.js           HUD 格式化（純函數）+ DOM 更新分離
    render/             只讀狀態畫圖，不改規則狀態
      props.ts          sculta 道具渲染（2026-12-23 新建，見下）；
                        城市生成/地標/市民 instanced 渲染待搬
  test/                 node:test 單元測試（systems + ecs + hud）
```

邊界檢查方式：`systems/`、`ecs/`、`shared/`、`world/` 出現 `document`、`THREE.`、`window` 即退回；
render 層寫入 component 即退回。CI 加 grep 閘門（見下）。

## 如何把 city3d/index.html 逐段搬入（順序）

原則：**一次搬一段、每段搬完 build+實機對照、舊版保持可玩**，不做大爆炸重寫。

1. **常數與種子亂數**（舊檔 rng 段、N/P/HALF、DIST 街區表）
   → N/P/HALF/DIST 已搬入 `src/world/world.ts`（2026-12-23，見現況）；
   rng 段仍在 live 單檔，待搬 `src/world/rng.ts` 並加種子一致性測試。
2. **純規則段**（經濟/委託/評級/相位行為等不碰 mesh 的邏輯）
   → 對應 `src/systems/*.js`，公式與 `tools/city-core.mjs` 逐條對帳後，
   tools 改 import app 的 systems，消滅第二份公式。
3. **城市生成**（grid/districtAt/reserved/建築/樹/攤位/燈籠的資料生成）
   → grid/districtAt/reserved/CENTERS 已搬入 `src/world/world.ts`
   （2026-12-23，各區格數快照測試鎖住防空間退化）；建築/樹/攤位/燈籠的
   資料生成待搬 `src/world/generate.ts` 只產資料（陣列），instanced 建
   mesh 進 `src/render/city.js`。
4. **地標**（金庫圓頂/鐘塔/拱門/池塘等 parts 組裝）
   → `src/render/landmarks.js`，地標清單同時註冊 ECS landmark entity。
5. **市民渲染與移動**（instanced 小人、目的地、疏散）
   → 決策已在 `systems/citizens.js`，補目的地選擇（純函數）+
   `src/render/citizens.js` 同步 instanceMatrix。
6. **玩家與相機**（手寫 orbit/pan/pinch、焗米 sprite、蓄力引爆演出）
   → 輸入收集進 `src/input/`（待建）寫 input component，
   相機進 `src/render/camera.js`，焗米用真照參考 sprite（禁引擎硬畫貓身）。
7. **HUD/戰書/分享圖卡** → `src/ui/`，文案翻成人話、工程詞不外露。
8. **agent API / 戰書 / 留存**（fetch 與狀態同步）→ `src/net/`（待建），
   server 結算仍是權威，前端只做預測與呈現。
9. 每段搬完：`npm test && npm run build`，手機實機大小截圖與舊版對照
   （人物/水/步態/同一世界），對照不過不進下一段。

全部搬完且外部實測不輸舊版後，才把主站鏡像從 `city3d/` 切到
`city3d-build/`，舊單檔保留一個版本週期當回滾點，再封存。

## 開發 / 建置 / 部署

```bash
cd app
npm install        # 免費、無卡；three 鎖 0.160.0，vite ^6
npm run dev        # 本機開發（HMR）
npm run check      # typecheck + lint + format:check + test + build（CI 閘門）
npm test           # node:test：ecs + systems + hud + shared
npm run build      # 產出 ../city3d-build/（base './'，可放任意子路徑）
npm run preview    # 本機預覽 build 產物
```

部署（主站鏡像）：

1. CI 或本機 `npm run build` 產出 `city3d-build/`（含 `index.html` +
   `assets/`，three 為獨立 chunk、附 sourcemap）。
2. 同步到主站靜態鏡像的貓城子路徑（與舊 `city3d/` 並存的
   `city3d-build/` 或切換後的正式路徑）；相對 base 保證子路徑下資產不 404。
3. 切換前檢查：手機實機開啟、HUD 數字與 server 對帳、地標/市民/蓄力
   三條核心路徑手動走一遍；異常直接把鏡像指回舊 `city3d/` 回滾。
4. `node_modules/` 與 `city3d-build/` 不進 git（見 `.gitignore`），
   repo 只留原始碼與 `package-lock.json` 鎖版。

## CI（建議閘門，push 時跑）

```yaml
# .github/workflows/app.yml（骨架，正式啟用需老闆點頭推 repo）
name: jumi-city-app
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: app } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm, cache-dependency-path: app/package-lock.json }
      - run: npm ci
      - run: npm test
      - run: npm run build
      - name: 邊界閘門（systems/ecs 不准碰 DOM/three）
        run: |
          ! grep -rnE "document\.|window\.|from 'three'" src/systems src/ecs
      - uses: actions/upload-artifact@v4
        with: { name: city3d-build, path: city3d-build }
```

閘門誠實 FAIL 就報 FAIL，不准紙面綠燈；build 產物由 artifact/鏡像同步，
不把產物 commit 回 repo。

## 現況

- 已有：ECS 核心、五個 systems、HUD、main 組裝（種子 instanced 樓塊、
  120 市民、5 地標、玩家移動/蓄力、固定步長主迴圈）、node:test、Vite。
- **經濟系統已完整搬入並真接線（2026-12-23）**：`src/systems/economy.ts`
  是唯一實作（生產/消費/幸福/出口換罐蓋/加速/倒塌壓產/物價人口推導，
  與搬移前 live 公式逐條相同，parity 測試鎖住）。app 的 main 直接
  import 並在主迴圈 tick、HUD 顯示、1/2/3 鍵加速、罐蓋錢包與 live
  共用 `city_caps`；live `city3d/index.html` import 本檔編譯產物
  `city3d/economy.js`（`npm run build:live` 生成，勿手改），單檔內只剩
  DOM/存檔轉接層。`npm run check` 含 `check:live-sync` 閘門：產物與
  TS 不同步即紅。先前骨架的假金庫壓力系統已刪除。
- **世界地圖資料層已完整搬入並真接線（2026-12-23）**：
  `src/world/world.ts` 是唯一實作（N=44/P=14/HALF、cellX/cellZ/
  roadCoord、DIST 八區表、hash2、districtAt 含 'water'、reserved、
  CENTERS，數值與判定與搬移前 live 逐字相同；零 import、禁 DOM/three
  由 eslint 邊界擋）。live `city3d/index.html` import 本檔編譯產物
  `city3d/world.js`，單檔內嵌定義已刪除。`npm run build:live` 同時編譯
  economy.ts 與 world.ts 到 `city3d/`；`check:live-sync`
  （`tools/check-live-sync.mjs`）泛化驗證兩者同步。測試鎖住各區格數
  快照（home 882/park 220/market 132/night 132/station 72/nest 64/
  vault 126/port 176/water 132）與 reserved 158 格，防空間再退化。
- **sculta 道具渲染層已新建並真接線（2026-12-23）**：`src/render/props.ts`
  是唯一實作（GLB part 依自發光/非自發光合併頂點色幾何 + InstancedMesh，
  一種道具固定 2 draw calls）。16 種台灣街景道具（攤位/牌樓/罐頭塔/
  販賣機/機車/公車亭/長椅花台/路燈/土地公廟/夾娃娃機/貨箱/郵筒三角錐）
  由 `assets-src/props/gen_props.py` 用 sculta CLI（GPL-3.0，只當外部
  製作工具，引擎不進 runtime）量產 GLB 到 `city3d/props/`；live 單檔
  import 編譯產物 `city3d/props.js`，只留擺放座標+碰撞膠水。
  `build:live`/`check:live-sync` 已含 props.ts。
- **警察/群體/司機規則已新建並真接線（2026-12-24）**：
  `src/systems/police.ts` 是唯一實作（警力編制/路網追逐轉向/攔截預判/
  路障落點/逮捕罰款、圍觀半圓/成群逃跑推擠/排隊站位、司機下車查看
  vs 肇逃決策與車牌，零 import 純規則有單元測試）。live
  `city3d/index.html` import 編譯產物 `city3d/police.js`，只留
  警車/警員/司機身體、警燈警笛、市民群體移動呈現膠水。
  `build:live`/`check:live-sync` 已含 police.ts。
- 未有：舊版城市生成器（建築/樹/攤位資料）/地標造型/市民目的地/
  相機手勢/agent API/rng 段——依上表順序逐段搬，不宣稱已完成遷移。
  live 單檔仍約 3.5k 行。
