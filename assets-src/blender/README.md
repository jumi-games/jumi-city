# Blender 資產工廠 (2026-12-27)

使用者判「3D 有夠爛」後引入。Blender 4.5.3 LTS 裝在
`~/workspace/tools/blender/blender-4.5.3-linux-x64/`（tarball 360MB、解壓 1.2GB，
官方 download.blender.org 對本機 403，改用 mirrors.ocf.berkeley.edu 鏡像）。

## 跑法

```bash
~/workspace/tools/blender/blender-4.5.3-linux-x64/blender -b --factory-startup \
  --python assets-src/blender/gen_assets.py -- all
# 單件: cat | can | stall | scooter | shop | keyart
```

產出 GLB 到 `city3d/props/`，預覽圖到 `assets-src/blender/qa/`。
headless 無 EGL/GPU，渲染走 Cycles CPU 低取樣 + OIDN 降噪（一張約 40-60 秒，
keyart 1600x1100 約 4 分鐘）。

## 資產

| 檔案 | 內容 | 備註 |
|---|---|---|
| jumi-cat.glb | 焗米貓本體 | 節點名 leg0..3/head/earL/earR/tail0..3/spike0..6 是 runtime 動畫介面，不准改名；左眼霧重右眼霧輕不修好 |
| can.glb | 罐頭 | 拉環、爪印標籤 |
| stall-red/yellow/teal.glb | 夜市攤車 | 取代 sculta 版，同尺寸同擺放 |
| scooter-red/teal/cream.glb | 機車 | 取代 sculta 版，同尺寸同擺放 |
| shopfront.glb | 店面建築 | 招牌字、條紋雨棚、冷氣機、貨架罐頭、屋頂水塔 |

座標約定：Blender Z-up、正面朝 -Y；glTF 匯出 Y-up、正面朝 +Z（與 props.ts 一致）。

## 壓縮

匯出後自動跑 gltf-transform meshopt（runtime 由 MeshoptDecoder 解，
`city3d/addons/libs/meshopt_decoder.module.js`，props.ts 與 index.html 已接）。
貓只壓不 flatten/join（保節點名）；道具全 optimize + simplify 0.35。
Blender 自己的 importer 不吃 meshopt，keyart 組景前先 `gltf-transform copy` 解壓。

## 外部 agent skills 評估 (2026-12-27)

Blender MCP（ahujasid，~38k stars）、Blender Agent Skills skill pack、
官方 Blender Lab MCP 都存在，但都要 live session 接線；本機 headless
批次生產用 bpy 腳本直做更快，skill 之後有互動需求再引入。
