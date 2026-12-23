# 別人 repo 怎麼做 — 對照與落地清單（2026-12-23）

使用者令：看別人 repo 是怎麼做的。查了五個真 repo，不是部落格口號。

## 參考 repo

| Repo | 學什麼 | 連結 |
|---|---|---|
| mrdoob/three.js | `src/` 核心、`examples/`、`test/unit/` 分開；`build/`、`docs/` 產物不 commit、CI 擋；AGENTS.md 寫給 AI 員工的 repo 規則；lint 分區（core/addons/examples/test 各一條） | https://github.com/mrdoob/three.js/blob/dev/AGENTS.md |
| excaliburjs/Excalibur | TS 引擎：`src/engine/` 按子系統切（ecs/collision/input/graphics/resources）；`sandbox/`、`playground/`、`site/` 都是消費者、不定義核心；STYLEGUIDE + CHANGELOG + renovate；template-ts-vite 附 Playwright 視覺回歸（凍結時鐘、golden screenshot） | http://github.com:443/excaliburjs/Excalibur |
| den-run-ai/snowglider | 單款 Three.js 遊戲範本：根目錄 `src/`+`tests/`+`docs/`+`scripts/`+`public/`；ARCHITECTURE.md 是維護中的模組地圖；push 前跑跟 CI 同一套 lint/typecheck/test/build；Playwright 跨瀏覽器閘門 | https://github.com/den-run-ai/snowglider |
| khesse-757/neon-river-remastered | `src/sim/` 純邏輯零 three/DOM、`render/`、`audio/`、`ui/`、`input/`、`dev/`；`assets-src/` 原始素材與 `public/` 出貨素材分開；Vitest 測 sim、Playwright 測瀏覽器；secret scan 掃 dist | https://github.com/khesse-757/neon-river-remastered |
| andvolodko/html5-game-editor | monorepo 依賴方向：editor → scene model → runtime → renderer；runtime 永不 import editor；序列化場景不含 THREE.* 物件；2D 遊戲不打包 Three | https://github.com/andvolodko/html5-game-editor |

## 共通規律（五家都做到的）

1. **主玩法住在 `src/`**，入口 `index.html` 只是殼。沒有一家把主玩法寫在 HTML 裡。
2. **sim / render 分離**：規則層零 three、零 DOM，可 headless 測；渲染只是 adapter，狀態不住在 mesh 裡。
3. **產物不進 repo**：build/dist 由 CI 產，commit 產物被 CI 擋。
4. **一鍵 check = CI**：本機 `npm run check`（lint+typecheck+test+build）跟 CI 跑同一套，README 寫明。
5. **測試三層**：unit（sim）+ e2e（Playwright 真瀏覽器）+ 視覺回歸（凍結時鐘/種子、golden screenshot）。
6. **文件是地圖不是日記**：ARCHITECTURE.md 維護現況模組圖；歷史紀錄進 CHANGELOG 或 archive，不跟現況混堆。
7. **素材分源與出貨**：`assets-src/` 原始檔、`public/` 處理後出貨，manifest 單一來源載入。
8. **repo 根目錄齊全**：README（跑法+check）、LICENSE、CHANGELOG、STYLEGUIDE/CONTRIBUTING、.editorconfig、AGENTS.md（給 AI 員工）。

## 焗米對照（2026-12-23 實查）

| 規律 | 焗米現況 | 判定 |
|---|---|---|
| 主玩法在 src/ | `city3d/index.html` 3,358 行 + 根 `index.html` 3,661 行；`app/src/` 只有骨架 710 行 | ❌ 最大洞 |
| sim/render 分離 | app/ 已立邊界（lint 禁 systems 碰 three/DOM），但主玩法不在裡面 | ⚠️ 骨架對、主玩法沒進 |
| 產物不進 repo | `city3d-build/` 在工作區；vendored three.module.min.js 手放 | ⚠️ |
| 一鍵 check = CI | app/ 有 `npm run check` + CI app-ts job | ✅（只保護骨架） |
| 測試三層 | unit 有（8/8）；e2e/視覺 QA 在 repo 外的 workspace/qa-*，沒進 CI | ❌ |
| 文件是地圖 | docs/ 25 檔多為 dated review 日記，README 還寫舊玩法（90 秒/60 秒混雜） | ❌ |
| 素材分源/出貨 | citizens/、cat.png、slice/cat.png 散放，無 manifest、無 assets-src | ❌ |
| 根目錄齊全 | 有 README/LICENSE/llms.txt；缺 CHANGELOG、CONTRIBUTING、.editorconfig、AGENTS.md | ⚠️ |

## 落地清單（按順序，每項有驗收閘門）

### P0 — 主玩法進 src/（消滅最大洞）
- [ ] 依 app/README 逐段搬移順序把 city3d 搬進 `app/src/`：world 常數/生成 → systems 規則 → render → input → ui → net。每段搬完 `npm run check` + 390 截圖對照舊版。
- [ ] 搬完切換主站鏡像到 build 產物，舊 `city3d/` 封存一個版本週期後刪除。驗收：repo 內無 >500 行的 HTML 主玩法檔，CI grep 擋回潮。

### P1 — 測試進 repo 進 CI
- [ ] Playwright e2e 進 `app/tests/`：390 載入、走路、蓄力引爆、市民 ID、結算，pageerror=0。
- [ ] 視覺回歸：凍結種子+台北時間，golden screenshot 出生點/夜市/爆炸，CI 比對。
- [ ] sim 退化策略測試改 import app systems，刪 `tools/city-core.mjs` 第二份公式。

### P1 — 文件變地圖
- [ ] `docs/ARCHITECTURE.md` 改寫為現況模組地圖（誰 import 誰、邊界、怎麼跑 check），dated review 移 `docs/archive/`。
- [ ] README 更新現況玩法與跑法，刪過時數字；加 CHANGELOG.md。
- [ ] 根目錄補 AGENTS.md（員工規則：邊界、check、產物不 commit）、CONTRIBUTING.md、.editorconfig。

### P2 — 素材與產物紀律
- [ ] `assets-src/`（原始照片/GNM 參數）與 `app/public/`（出貨 GLB/貼圖）分開，`resources.ts` manifest 單一載入來源。
- [ ] `.gitignore` 明列 build 產物；CI 加產物誤 commit 檢查與 bundle size 預算。
- [ ] jumi-games `city/` 手動鏡像改 CI 單向同步；engine 四複製抽共用（見 ARCHITECTURE-AUDIT）。

## 不學的

- 不上 monorepo 工具（pnpm/turbo）：焗米規模 npm workspaces 都還不需要，先把單 app 做對。
- 不學 three.js 的 JS 無型別：那是歷史包袱，焗米新作 TS strict 起步不變。
- 不抄範本的 React 殼：貓城 HUD 用 DOM 直寫夠了，框架等真的痛再說。
