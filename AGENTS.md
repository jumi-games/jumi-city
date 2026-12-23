# AGENTS.md — 給在本 repo 工作的 AI 員工

焗米貓城。老闆是焗米（橘白貓，兩眼都霧程度不同，不可修好）。先讀
`docs/REPO-REFERENCE-2026-12-23.md` 與 `app/README.md` 再動手。

## 鐵律

- 主玩法遷移方向：`city3d/index.html` 單檔 → `app/src/` 模組。新增大功能寫進
  `app/src/`，不准再往單檔 HTML 堆系統。小修舊單檔可以，搬移照 app/README 順序。
- 邊界：`app/src/systems|ecs|shared` 禁 import three、禁碰 DOM（lint 擋）；
  render 只讀狀態畫圖，不改規則狀態；狀態不住在 mesh 裡。
- TypeScript strict + ESLint + Prettier 是基本。push 前 `cd app && npm run check`
  全綠（typecheck+lint+format+test+build），跟 CI 同一套。紅就修，不 suppress、
  不降門檻。
- 產物不 commit：`city3d-build/`、`app/node_modules/`、dist 類產物不進 git。
- 文件是地圖：改架構同批更新 `docs/ARCHITECTURE.md` 現況段；歷史紀錄進
  CHANGELOG 或 `docs/archive/`，不新開 dated 日記檔堆在 docs/ 根層。
- 誠實：沒真玩不宣稱好玩；截圖/模擬/PASS 不是品質證明；門外反應 0 就寫 0。
- 焗米身分：名字叫焗米，不穿衣服，眼睛霧只在眼球內、程度不同；不切貓、
  不把貓塞進電器；真貓照片不塗改眼睛或臉。

## 驗證

```bash
cd app && npm ci && npm run check
node tools/check.mjs   # 舊單檔檢查，遷移完成後退役
```
