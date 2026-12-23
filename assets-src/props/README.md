# sculta 道具資產管線

16 種台灣街景硬表面道具（夜市攤位×3 配色、燈籠牌樓、罐頭塔、販賣機、
機車×3、公車亭、長椅花台、路燈、土地公廟、夾娃娃機、貨箱堆、郵筒三角錐），
由 `gen_props.py` 產生 `.sculta` 源腳本並呼叫 sculta CLI 匯出 GLB 到
`../../city3d/props/`，live 以 `app/src/render/props.ts` 合併頂點色 +
InstancedMesh 擺放（一種道具 2 draw calls）。

- sculta（wrong-nebula/sculta）GPL-3.0：**只當外部製作工具**（獨立 process），
  產出 GLB 資產歸焗米用；引擎/WASM 不進遊戲 runtime，不複製其 skill 文件。
- 只從 npm `sculta-3d` 或 GitHub Releases 取得；**sculta.cc 是假冒站**。
- 已知坑：npm WASM 版無 `convert` 子指令、`load()` 沙盒禁用（不能拿現有
  GLB 進來 repair/decimate）；`scale()` 繞原點，先建模再 move。
- 重產：`SCULTA=/path/to/sculta python3 gen_props.py [--render]`
  （--render 出 iso 預覽 PNG 到 /tmp/prop-*.png）
- 座標：公尺、Z-up、正面 -Y；GLB Y-up 後正面 +Z。
- 不適合：焗米本體、市民頭臉（GNM 地盤）、頭髮衣飾、動畫 rig。
