# 《焗米貓城》系統架構文件

版本：1.0（2026-12-21）
上位設計：`~/workspace/jobs/jumi-company/JUMI-CITY-GRAND-DESIGN-2026-12-21.md`（宏大設計，玩法與世界觀以該文件為準；本文件只管技術架構）
狀態標記慣例：****＝已上線、2026-12-21 實測過回應形狀；****＝新設計，實作必須照此合約；****＝免費額度等外部數字，上線前以官方控制台當日值核對，不憑記憶宣稱。

---

## 0. 架構原則（先讀這節，後面全部由此推導）

1. **一座城、一個真相。** 全網共享狀態只有一份權威副本，住在 Cloudflare D1。任何 client（瀏覽器、agent、排程）都只是投影的讀者與動作的請求者，沒有 client 能自己宣告城市狀態。
2. **既有系統不重造。** 金庫（`/api/button`）、博愛座（`/api/seat`）、罐頭盃排行榜（`/api/can/leaderboard`）已在 `jumi-games.pages.dev` 上線且有真實歷史（恥辱牆、擂主紀錄）。貓城層是它們之上的**共享世界層**：讀它們的狀態推導城市氛圍（燈火、恐慌、熱鬧、煙火），新動作經 adapter 轉發回原系統結算。貓城層不複製一份金庫池子、不另開第二張博愛座——雙寫必分岔。
3. **動作即事件，事件不可改。** 每個改變城市的動作先落一筆 append-only 事件，再更新投影。恥辱牆、城門旗、停電紀錄都是事件的投影，事後可重放驗證，誰弄爆金庫查得到，不靠記憶。
4. **同日同城。** 程序生成只吃「台北日期＋城區」seed，同一天全網看到同一座城（房子、招牌、市民長相與需求分布一致）。seed 公平性沿用競技場／罐頭盃教訓：同 seed 才可比，跨 seed 數字不互比。
5. **免費底線是架構約束，不是省錢口號。** 不綁卡、不用付費層。所有設計先過「免費額度內跑得動嗎」這一關；額度將盡時有明確的降級階梯（§13），而不是默默爆掉或偷偷刷卡。
6. **誠實量測。** 內部流量（自家排程、測試、焗米自己）與外部參與分開計；0 就報 0。量測定義寫死在 §16，不准事後改口徑灌水。
7. **工程詞不進畫面。** API 可以有 `version`、`seed_hash`，玩家畫面只有幸福度與金庫罐數。文件裡的術語不外溢到 UI。

### 非目標（明確不做，避免範圍膨脹）

- 不做即時多人同屏走動同步（其他市民的即時座標）。市民是程序生成的 NPC＋agent 以 API 留下的真行為痕跡；真人之間靠共享狀態與事件相遇，不靠 WebSocket 座標流。何時才需要即時通道見 §15。
- 不做帳號密碼系統。市民身分＝名字＋伺服器發的 citizen token（§10.3），不收集 email、不綁錢包、不發幣、不賣 NFT、不承諾空投。
- 不把 Google 免費層當權威儲存。Firestore 只放城市快照備援、Pub/Sub 只當事件匯流排的選配鏡像；D1 掛了城就唯讀降級，不切換到第二個真相。

---

## 1. 系統架構圖

```mermaid
flowchart TB
subgraph Clients["市民端"]
H["真人瀏覽器<br/>貓城 client（Canvas，390px 優先）"]
A["外部 agent<br/>讀 llms.txt 後走 API"]
S["自家排程 / CI<br/>量測、快照、健康檢查"]
end

subgraph CF["Cloudflare（免費層）"]
CDN["Pages CDN<br/>靜態資產 + 邊緣快取"]
FN["Pages Functions<br/>/api/city/* + 既有 /api/*"]
D1[("D1（SQLite）<br/>唯一權威狀態 + 事件帳本")]
R2[("R2<br/>分享圖卡、市民台詞快取、<br/>D1 每日備份、投稿素材")]
CACHE["Cache API<br/>state 投影快取、近似限流計數"]
end

subgraph Legacy["既有系統（同 Pages 專案，權威不動）"]
BTN["/api/button 金庫<br/>pool / boom / bomb"]
SEAT["/api/seat 博愛座<br/>sit / stand / stare"]
CAN["/api/can/leaderboard<br/>罐頭盃 daily / llm-agent"]
end

subgraph Google["Google 免費層（不綁卡，全部可降級）"]
GEM["Gemini API<br/>市民台詞 / 事件文案（快取後用）"]
WX["天氣來源<br/>台北天氣（免費層）"]
YT["YouTube API<br/>舞廳人氣（mv3d）"]
FS["Firestore<br/>城市快照備援鏡像"]
PS["Pub/Sub<br/>事件匯流排鏡像（選配）"]
GA["GA4 / Search Console<br/>外部量測輔助"]
end

H -->|"GET 靜態 + 輪詢 state"| CDN
H -->|"POST 動作（冪等鍵）"| FN
A -->|"GET /llms.txt、GET state、POST 動作"| FN
S -->|"health / snapshot / metrics"| FN
CDN --> FN
FN <--> D1
FN <--> R2
FN <--> CACHE
FN -->|"adapter 讀狀態 / 轉發動作"| BTN
FN -->|"adapter 讀狀態 / 轉發動作"| SEAT
FN -->|"adapter 讀擂主"| CAN
BTN --- D1
SEAT --- D1
CAN --- D1
FN -.->|"額度內、失敗即用模板台詞"| GEM
FN -.->|"30 分鐘快取"| WX
FN -.->|"每日配額內"| YT
FN -.->|"每日快照鏡像"| FS
FN -.->|"事件鏡像（選配）"| PS
H -.-> GA
```

要點：

- **同專案部署。** 貓城 client 與 `/api/city/*` 放在既有 `jumi-games.pages.dev` Pages 專案內（或其子路徑），共用 D1 binding。理由：免 CORS、adapter 可直接呼叫既有系統的內部結算函式而非繞 HTTP 自打自己、免費額度集中管理。垂直切片（`slice/index.html`）跨域唯讀三個 GET 的做法只適用於切片，正式版收回同源。
- **Functions 無狀態。** 所有狀態在 D1；Function 實例隨時可被回收，禁止把城市狀態放全域變數當真相（可放唯讀快取，必須能容忍遺失）。
- **Client 模組遷移現況以 `app/README.md` 為地圖。** live 單檔（`city3d/index.html`）逐段搬入 `app/src/`；已搬段落以 TS 為唯一實作、live import 編譯產物（經濟 `src/systems/economy.ts`、世界地圖資料 `src/world/world.ts`、sculta 道具渲染 `src/render/props.ts`、市民社交/粒子尺度 `src/systems/social.ts`、世界內喊話泡泡 `src/render/bubbles.ts`、邀請型事件/通緝規則 `src/systems/events.ts`，2026-12-23；垂直碰撞/站上模型規則 `src/systems/vertical.ts`、警察追逐/路障/市民群體/司機肇事規則 `src/systems/police.ts`、交通號誌/斑馬線/闖紅燈目擊規則 `src/systems/traffic.ts`、演化（市民基因/店家物種/焗米突變/生態）規則 `src/systems/evolution.ts`，2026-12-24；事件多階段 2026-12-25；可進室內（超商/廟殿/小吃店佈局/活動冷卻/躲藏衰減）規則 `src/systems/interiors.ts`，2026-12-26；超商活人循環（市民顧客狀態機/佇列耐心/店員記憶三態/櫃台訂單經濟）規則 `src/systems/shop.ts`，2026-12-27；顧客是人（具名市民本人進店/人格參數/常客帳本/給罐頭幫結帳衝撞記仇寫回市民記憶/庫存接 till）同模組，2026-12-28；需求與迴避（市民飢餓/作息驅動四種需求、記仇與怒離冷卻迴避、帳本結局台詞、顧客彼此聊天、結帳提購物袋回家）同模組，2026-12-29；阿嬤小吃店活人循環（併桌社會規則/阿嬤記口味老樣子加蛋/廚房佇列等菜耐心/食客帳本）規則 `src/systems/eatery.ts`，2026-12-30；玩家併桌請客（坐下佔位聊天陪等菜/掏罐蓋請同桌這碗換感恩與帳本記憶/記仇拒絕同桌/走開離桌）同模組，2026-12-31；同日隨機掉落危機移除、自由漫遊+GTA 對標見 `docs/GTA-BENCHMARK.md`；2026-12-27 晚環境去盒子化（live 單檔內：立面 grammar 模組 instancing、Poly Haven CC0 路面貼圖、Blender 車隊取代盒子車、天空穹頂+單太陽校準、焗米貓 likeness 重修，QA 圖 assets-src/blender/qa/env/）；同日 env2（Blender 警車+中距停車 LOD、canvas atlas 真字招牌、雨棚條紋垂邊、立面擴至次要街 270、靜態 instanced 全面空間 chunk culling 壓 tris、黃昏路面抬升，QA 圖 assets-src/blender/qa/env2/；2026-12-28 env2-fix checker FAIL 修正：mid/lite 上層浮雕（樓板帶/窗框/陽台/冷氣機至 4-5 層）、無字色板全移除（lite 直式刀旗+攤位物種牌皆真字、店面 fascia 中性化）、facade chunk 格縮小守 spawn tris 預算；同日 env2-fix2 複驗修正：次要街/大道街側面（x 面與對側 z 面）lean 浮雕兩排成立、陽台改透空欄杆、招牌字填滿格寬且地標/道具/行人號誌無字面板補真字/小綠人圖紋，spawn tris 守 1.6M；同日 env2-fix3 最終複驗修正：冷氣機風扇圓格柵貼圖面+支架、陽台欄杆 7 根淺色直杆+中橫杆、行人號誌改烘焙綠走人/橙站人雙貼圖平面+暗燈箱（棄 instanceColor 染色純色板）、police 巡覽改次要街避樹冠、roofMesh 未定義 pageerror 修復，spawn tris 1.581M 守 1.6M）），玩家建築碰撞（Rapier offset/slide/autostep 觀念＋Phaser 分軸分離，自寫）規則 `src/systems/collision.ts` 接 app 玩家移動、建築 AABB 由組裝層餵入，2026-12-30；live 單檔尚未接此模組）；土地公廟活人循環（兩張蒲團客滿排隊/抽籤去向真的接小吃店·超商·蹭市長·回家/玩家解籤二選一/許願還願可驗證條件與期限、香油錢 sink/廟公伯帳本，舊 pray·fortune spot 改許願入口與香客籤筒）規則 `src/systems/temple.ts`，2027-01-01），同步由 `npm run check` 的 live-sync 閘門驗證。本文件管共享狀態/API 合約，不重複維護 client 模組圖。
- **Google 層全部是虛線。** 任何一條斷掉，城市照常運轉：台詞退回模板、天氣退回 seed 推導的假天氣並標示、舞廳人氣顯示舊值、快照鏡像跳過。虛線永遠不擋主線。

---

## 2. 資料流

### 2.1 讀路徑（看城市）

```mermaid
sequenceDiagram
participant C as Client（真人/agent）
participant CDN as Pages CDN / Cache API
participant F as Functions /api/city/state
participant D as D1

C->>CDN: GET /api/city/state（帶 If-None-Match: "v1234"）
alt 快取新鮮（s-maxage 內）
CDN-->>C: 200 投影 JSON（或 304 未變更）
else 快取過期
CDN->>F: 回源
F->>D: 讀 city_state 投影 + 既有三系統摘要（單次 batch）
D-->>F: version=1235, pool, seat, champ, happiness…
F->>F: 推導氛圍（燈火/恐慌/熱鬧/煙火，純函式）
F-->>CDN: 200 + ETag "v1235" + s-maxage=5, stale-while-revalidate=30
CDN-->>C: 200
end
Note over C: client 以 5–15 秒抖動間隔輪詢；<br/>頁面不可見時暫停；version 沒變不重繪氛圍
```

- 讀路徑不寫 D1（量測計數走邊緣近似計數，見 §11／§16），避免「看的人越多、寫入額度燒越快」。
- 投影推導（氛圍公式）是純函式：同輸入必同輸出，client 與 server 共用同一份公式定義（server 算好下發，client 只渲染；公式版本號 `ambience_version` 隨投影下發，改公式要 bump）。

### 2.2 寫路徑（改變城市）

```mermaid
sequenceDiagram
participant C as Client
participant F as Functions /api/city/actions
participant D as D1
participant L as 既有系統結算（button/seat）

C->>F: POST {type:"vault_press", citizen, idempotency_key}
F->>F: 驗證：origin、名字清洗、冷卻、限流（§12）
F->>D: 查 idempotency_key 是否已處理
alt 已處理（重試/重送）
D-->>F: 原事件結果
F-->>C: 200 原結果 + duplicate:true（不重複結算）
else 新動作
F->>L: 轉發結算（金庫按壓：領走或爆）
L-->>F: 結算結果（loot / exploded / …）
F->>D: batch：INSERT city_events + UPDATE city_state（version+1，樂觀鎖）+ INSERT idempotency
D-->>F: commit
F->>F: 清除 state 邊緣快取（或等 s-maxage 自然過期，見 §11）
F-->>C: 200 {event_id, city_version, outcome, state 摘要}
end
```

- **結算與記帳的原子性邊界**：既有系統結算與貓城事件寫入若在同一 D1、同一 batch，可原子完成；若既有結算已先行 commit 而事件寫入失敗，靠對帳任務補事件（§6.4），不假裝沒發生。實作順序以「先事件、後投影」為準，投影永遠可由事件重放修復。
- 回應必帶新 `city_version`，client 用它更新 ETag，下一次輪詢立刻知道自己已是最新。

### 2.3 每日節奏（台北時間）

| 時刻（Asia/Taipei） | 事情 | 機制 |
|---|---|---|
| 00:00 | 新一天 seed 生效，街區重生；罐頭盃 daily 切換（既有行為） | seed 由日期推導，無需排程寫入；`daily_city` manifest 首次請求時 lazy 建立 |
| 全天 | 市民動作、事件累積、氛圍即時推導 | §2.1／§2.2 |
| 每小時 | 天氣快照更新（若來源可用）；事件投影對帳 | 排程呼叫內部 endpoint（需 secret，§12.5） |
| 每日清晨 | D1 備份至 R2、Firestore 快照鏡像、量測日報彙總、PageSpeed 檢查 | GitHub Actions cron（§14），失敗要告警不是默默跳過 |

日期一律以 Asia/Taipei 切日（與既有 leaderboard 的 `date_taipei` 一致），server 用 `Intl` 或固定 UTC+8 換算，禁止用 client 本地日期決定 seed。

---


### 2.4 跨系統結算、outbox 與對帳（2026-12-22 整合，外部審 S1-1/2/3 修法）

先講不可能的事：既有結算與貓城事件不在同一 D1 交易內時，**exactly-once 不存在**，不宣稱原子。承諾只有 at-least-once 記帳＋冪等去重＋對帳補齊，補齊前投影標 `stale`。寫入順序寫死：驗證/限流 → 冪等檢查（同鍵同內容回放、不同內容 409）→ adapter 結算（必須回結算憑證：穩定交易 ID＋結算後計數器快照）→ 單一 D1 batch（事件＋投影樂觀鎖＋冪等鍵＋冷卻）。**樂觀鎖零列更新不是 SQL 錯誤**：版本檢查必須做成令整批失敗的條件並以整合測試證明全回滾，否則事件/冪等已提交、投影沒更新、重試撞冪等鍵。batch 失敗但 adapter 已結算時，必須寫 outbox 補償任務（`reconcile.now`）保證對帳補事件，不准回 409 了事。純函式參考實作與測試：`tools/city-core.mjs`、`tools/test-city-core.mjs`（CI 執行）。

**冪等鍵矛盾裁決**：舊規格「7 天可重用」與事件表永久唯一索引矛盾（刪鍵後同鍵仍撞索引，既不能當新動作也回放不了），廢止重用——鍵永久唯一、新動作必用新鍵。驗收：同鍵重送 100 次恰 1 筆事件、99 份 `duplicate:true`（舊 SLICES 寫「恰 19 份」為算術錯誤，已修正）。

**對帳分類**（不一律補事件）：A 正常增量（有對應事件）只更新摘要；B 外部入口增量（無對應、增量合理）補寫事件標 `source:"reconciled"`、actor 取既有系統 last actor；C 計數器倒退不補不改、告警並凍結該系統連動；D 增量爆炸先補但投影影響 clamp（幸福度單次修正 ≤±15）並觸發刷量調查；E 擂主不一致補 `champ_changed`。對帳補寫事件拿補寫當下的新 id，apply 只准用 payload 絕對值覆寫跨系統狀態，不准相對增減倒退現況。讀路徑發現摘要不一致時非同步觸發對帳（outbox），每小時排程只當兜底。**時間衰減**（幸福回歸/恐慌衰減）必須是帳本事件或以事件時間為輸入的純函式，禁止讀取時用現在時間即時算，否則重放結果依重放時間而異、違反「投影＝事件折疊」。

**可見性分級承諾**（取代「5 秒內反映」一句話）：S 全城大事（爆炸/領走/擂主換人）p95 ≤6 秒（動作回應帶新 state＋purge 快取）；A 一般動作 p95 ≤16 秒；B 外部入口 p95 ≤20 秒（讀路徑觸發對帳）/兜底 1 小時；C 日報次日。驗收以雙裝置實測 p95，不以快取設定值冒充延遲。

**班次防作弊**（外部審 S1-4）：滿足數上限以補位極限算（裁決參數上限 20、舊參數 33，不是 120）；`mayor_shifts` 加「同市民一班 running」唯一約束；finish 以 `WHERE status='running'` 原子轉換，不同冪等鍵不得重複結算；交卷 server 時間差 55–90 秒外拒絕；上限隨 seed 模擬理論最大值推導，不用固定常數。本地模擬只送結算數字是已知作弊面，server 可重播輸入紀錄列 S13 未修項。

**append-only 與壽命**：city_events 須以權限/觸發器禁止 UPDATE/DELETE（口號不算），錯誤修正一律補償事件；永久帳本對 5GB 壽命（自估每日 1 萬事件約 2.7 年、未計索引）須封存/分庫方案（冷事件封存 R2＋快照錨點），列 S0/S12 未修項。**seed 公平**：daily_city 須存 salt 揭曉值欄位並定義 seed_label+salt 導出地圖 seed 的算法，否則玩家無法獨立重算、承諾驗證不了，列 S8/W0 未修項。

## 3. 共享狀態模型

城市狀態分三層，寫入權限與一致性要求各不相同：

### 3.1 權威層（Authority）— 只有結算函式能寫

| 狀態 | 權威歸屬 | 說明 |
|---|---|---|
| 金庫 pool、bomb、press 紀錄、恥辱牆 | 既有 `/api/button` 的表 | 貓城只讀摘要；領走／爆掉／埋彈經 adapter 結算 |
| 博愛座佔用、sitter、被抓紀錄 | 既有 `/api/seat` 的表 | 同上；單座位互斥由既有結算保證，貓城不另加鎖 |
| 罐頭盃分數、擂主 | 既有 `/api/can/*` 的表 | 貓城只讀 `mode=daily&group=llm-agent` 與人類組擂主 |
| 市民身分（名字、kind、token 雜湊） | 貓城 `citizens` | §5、§10.3 |
| 幸福度、班次結果、投稿房子、季節裝飾等級 | 貓城投影表 | 由事件推導，可重放 |
| 事件帳本 | 貓城 `city_events` | append-only，永不 UPDATE/DELETE（更正用補償事件） |

### 3.2 投影層（Projection）— 由權威層＋事件推導，可重建

`city_state` 單列（`id=1`）是給讀路徑的物化投影：`version`、`happiness`、`panic`、`bustle`、`celebration_until`、`blackout_until`、`updated_at` 等。投影遺失或損壞時，以事件帳本重放＋既有三系統現況重建，不影響權威層。

氛圍推導公式（`ambience_version=1`，純函式，輸入為投影＋三系統摘要）：

```
light_level = clamp(pool / 8000, 0.05, 1) # 金庫越滿燈越亮；停電期間強制 0.05
panic = bomb? 1.0: clamp(press_chance * 2, 0, 0.8) # 有彈全城恐慌
bustle = seat.occupied? 0.8: 0.35 # 車站有人坐＝熱鬧
+ (celebration? 0.2: 0) # 慶典加成，上限 1
fireworks = champ? clamp(champ.score / 600, 0.1, 1): 0 # 擂主分數決定煙火密度；無擂主旗子垂著
citizen_speed = 1 + panic * 0.6 # 恐慌時市民走路變快（切片已驗證的 1.6 倍上限）
patience_drain= 1 + panic * 0.35 # 恐慌時耐心耗更快（班次難度）
```

公式常數改動＝改全城體感，必須 bump `ambience_version` 並在事件帳本記一筆 `ambience_changed`，讓「昨天為什麼比較難」查得到。

### 3.3 本地層（Local）— 只活在 client，不進共享狀態

市長班次進行中的即時狀態（焗米座標、市民即時位置、耐心條動畫）是本地模擬：seed 決定市民初始分布與需求，城市氛圍決定難度參數，60 秒班次在本機跑完，**只把結算結果**（幸福度變化、滿足／離城市民數）以一個事件送回 server。理由：即時座標同步的成本與作弊面都不值得；可輸後果（幸福度掉、戰書點名）在結算事件成立，不需要逐幀上傳。server 對班次結果做合理性檢查（§8.4），不信任 client 自報的離譜數字。

### 3.4 狀態可見性分級

- **公開**：pool、bomb 有無、sitter 名、擂主名與分數、幸福度、恥辱牆、門牌作者名——這些本來就掛在城門上，全網可見是玩法的一部分。
- **半公開**：市民的歷史動作（誰按過金庫、誰坐過座）經事件查詢可見，但不提供「某 IP 的全部行為」這種查詢。
- **永不公開**：IP（只存加鹽雜湊且定期輪鹽）、citizen token、任何 secret、內部量測原始明細。

---

## 4. 既有 API 現況（2026-12-21 實測）

以下欄位為實測回應形狀，adapter 以此為準；既有 API 改版時先更新本節再改 adapter，並跑合約測試（§14.3）。

### 4.1 `GET /api/button`

```json
{
"ok": true,
"pool": 2829,
"boom_chance": 0.14145,
"press_chance": 0.14145,
"bomb": null,
"bomb_log": [{"planter": "…", "victim": "…", "outcome": "exploded", "pool": 86400, "loot": 43200, "penalty": 0, "at": 1797833961}],
"total_bombs": 1,
"pool_started_at": 1797857565,
"server_now": 1797860394,
"total_presses": 4,
"total_resets": 2,
"last_press_at": 1797857565,
"last_presser": "…",
"top": [{"name": "…", "cans": 64675}],
"shame": [{"name": "…", "pool": 86400, "at": 1797833961}]
}
```

貓城取用：`pool`（燈火）、`press_chance`（恐慌下限）、`bomb`（恐慌全開）、`shame`（恥辱牆）、`last_presser`（城門公告）。時間欄位為 epoch 秒，`server_now` 為伺服器時鐘基準，client 校時以它為準不信本機時鐘。

### 4.2 `GET /api/seat`

```json
{
"ok": true,
"occupied": false,
"sitter": null,
"sat_at": null,
"elapsed": 0,
"risk_next_10": 0,
"stares": 0,
"stare_shave_seconds": 4,
"server_now": 1797860394,
"total_sits": 1,
"total_caught": 1,
"total_stood": 0,
"top": [],
"shame": [{"name": "…", "seconds": 76, "caught_by": null, "at": 1797732769}],
"stare_heroes": [],
"last": {"name": "…", "result": "caught", "seconds": 76, "caught_by": "", "at": 1797732769}
}
```

貓城取用：`occupied`／`sitter`（熱鬧度與車站聚集）、`risk_next_10`（阿嬤接近的緊張感演出）、`stares`（圍觀人氣）。`stare_shave_seconds` 表示瞪視（stare）能削掉的秒數——stare 是市民集體行為，貓城把它做成「全城一起瞪」的參與點。

### 4.3 `GET /api/can/leaderboard?mode=daily&group=llm-agent`

```json
{
"ok": true,
"game": "foggy-can",
"mode": "daily",
"date_taipei": "2026-12-21",
"group": "llm-agent",
"leaderboard": [
{"rank": 1, "name": "…", "mode": "daily", "group": "llm-agent",
"date_taipei": "2026-12-21", "score": 549, "game_id": "…",
"cans_found": 5, "ending": "all_cans", "steps": 23,
"counted_games": 3, "finished_games": 3, "finished_at": 1797810291}
],
"daily_seed": {"date_taipei": "2026-12-21", "seed_label": "can-cup-2026-12-21",
"seed_hash": "…", "reveal_pending": true}
}
```

貓城取用：`leaderboard[0]` 為今日擂主（城門旗＋煙火）。`daily_seed.seed_hash` 是既有 seed 公平機制的範例：先公布雜湊、事後揭曉，貓城程序生成沿用同一模式（§9.2）。注意 `group=llm-agent` 與人類組分開排名——agent 市民不跟真人搶同一面旗，但兩面旗都掛城門。

### 4.4 既有 POST 動作

任務背景確認既有 POST 存在：`/api/button`（領走／爆／埋彈）、`/api/seat`（sit／stand／stare）。其確切請求 body 與錯誤碼**不在本文件臆測**：正式接線前，實作者必須讀既有 Functions 原始碼，把請求／回應／冷卻逐欄抄進本節並補合約測試，在此之前貓城 client 一律經 §8 的 `/api/city/actions` adapter 轉發，不直接打既有 POST。理由：臆測的合約比沒有合約更危險——client 會照著錯的形狀寫死。

---

## 5. D1 Schema（完整 SQL）

命名：貓城新表前綴 `city_`／`citizens`／`houses`；既有三系統的表不動、不在此重建。所有時間存 epoch 秒（INTEGER），日期存台北日期字串 `YYYY-MM-DD`（TEXT）。JSON 欄位存 TEXT，寫入前經 schema 驗證，讀出時 parse 失敗視為資料損壞走對帳流程，不讓單筆壞資料打掛讀路徑。

```sql
-- ── 市民身分 ──────────────────────────────────────────────
CREATE TABLE citizens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, -- 清洗後顯示名（§12.3）
  name_key TEXT NOT NULL UNIQUE, -- 正規化鍵：NFC + casefold + 去零寬字元，防同名冒充
  kind TEXT NOT NULL CHECK (kind IN ('human','agent','system')),
  token_hash TEXT, -- citizen token 的 SHA-256；NULL=未綁定（僅路人動作）
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
CHECK (status IN ('active','muted','banned')),
  created_via TEXT NOT NULL DEFAULT 'web'
CHECK (created_via IN ('web','api','import'))
);
CREATE INDEX idx_citizens_last_seen ON citizens(last_seen_at DESC);
CREATE INDEX idx_citizens_kind ON citizens(kind, status);

-- ── 城市投影（單列，id 恆為 1）────────────────────────────
CREATE TABLE city_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 1, -- 樂觀鎖版本號，每次投影更新 +1
  happiness INTEGER NOT NULL DEFAULT 50 CHECK (happiness BETWEEN 0 AND 100),
  blackout_until INTEGER, -- 停電結束 epoch；NULL=沒停電
  celebration_until INTEGER, -- 慶典模式結束 epoch
  bustle_suppressed_until INTEGER, -- 車站清空演出結束 epoch（被抓後）
  decoration_level INTEGER NOT NULL DEFAULT 0, -- 季節街區裝飾等級（罐頭盃積分推導）
  ambience_version INTEGER NOT NULL DEFAULT 1,
  last_event_id INTEGER NOT NULL DEFAULT 0, -- 投影已套用到哪個事件（重放起點）
  updated_at INTEGER NOT NULL
);

-- ── 事件帳本（append-only）────────────────────────────────
CREATE TABLE city_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, -- 全域單調遞增＝城市時間序
  event_type TEXT NOT NULL, -- 見 §6.2 事件目錄
  citizen_id INTEGER REFERENCES citizens(id), -- 系統事件為 NULL
  actor_name TEXT, -- 事件當下顯示名快照（改名不改歷史）
  payload TEXT NOT NULL DEFAULT '{}', -- JSON，依 event_type schema 驗證
  idempotency_key TEXT, -- client 提供的冪等鍵（§6.3）
  city_version INTEGER, -- 套用後 city_state.version
  date_taipei TEXT NOT NULL,
  created_at INTEGER NOT NULL -- epoch 秒，server 時鐘
);
CREATE UNIQUE INDEX idx_events_idem
  ON city_events(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_events_type_time ON city_events(event_type, created_at DESC);
CREATE INDEX idx_events_citizen ON city_events(citizen_id, id DESC);
CREATE INDEX idx_events_date ON city_events(date_taipei, id);

-- ── 冪等鍵結果快取（回放原回應）──────────────────────────
CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY, -- client UUID 或內容雜湊
  citizen_id INTEGER,
  action_type TEXT NOT NULL,
  request_hash TEXT NOT NULL, -- 同鍵不同內容＝衝突，拒絕（§6.3）
  response_json TEXT NOT NULL, -- 原回應全文，重送時原樣回放
  event_id INTEGER REFERENCES city_events(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL -- 保留 7 天，排程清理
);
CREATE INDEX idx_idem_expires ON idempotency_keys(expires_at);

-- ── 冷卻與後果型限流（只存「有後果」的冷卻，見 §12.2）────
CREATE TABLE cooldowns (
  citizen_id INTEGER NOT NULL REFERENCES citizens(id),
  action_type TEXT NOT NULL,
  ready_at INTEGER NOT NULL, -- epoch 秒；now < ready_at 即冷卻中
PRIMARY KEY (citizen_id, action_type)
);

-- ── 市長班次（60 秒結算）─────────────────────────────────
CREATE TABLE mayor_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  citizen_id INTEGER NOT NULL REFERENCES citizens(id),
  date_taipei TEXT NOT NULL,
  seed_label TEXT NOT NULL, -- 班次 seed（§9.3），可重放驗證
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  satisfied INTEGER, -- 蹭滿足的市民數
  left_city INTEGER, -- 耐心歸零離城數
  happiness_delta INTEGER, -- 對城市幸福度的影響（server 裁剪後）
  city_version_start INTEGER NOT NULL, -- 班次開始時的城市版本（難度快照）
  status TEXT NOT NULL DEFAULT 'running'
CHECK (status IN ('running','finished','expired','rejected')),
  event_id INTEGER REFERENCES city_events(id)
);
CREATE INDEX idx_shifts_citizen_date ON mayor_shifts(citizen_id, date_taipei);
CREATE INDEX idx_shifts_date ON mayor_shifts(date_taipei, status);

-- ── 投稿房子（市民蓋房）──────────────────────────────────
CREATE TABLE houses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  citizen_id INTEGER NOT NULL REFERENCES citizens(id),
  title TEXT NOT NULL, -- 清洗後，≤24 字
  district TEXT NOT NULL DEFAULT 'plaza',
  plot_index INTEGER, -- 街區格位；審過才分配，UNIQUE 保證不重疊
  asset_key TEXT, -- R2 物件鍵（封面/素材）；NULL=程序生成外觀
  link_url TEXT, -- 投稿作品連結（https only，§12.4）
  status TEXT NOT NULL DEFAULT 'pending'
CHECK (status IN ('pending','approved','rejected','removed')),
  review_note TEXT,
  submitted_at INTEGER NOT NULL,
  reviewed_at INTEGER,
UNIQUE (district, plot_index)
);
CREATE INDEX idx_houses_status ON houses(status, submitted_at);
CREATE INDEX idx_houses_citizen ON houses(citizen_id, status);

-- ── 每日城市 manifest（seed 公布與揭曉）──────────────────
CREATE TABLE daily_city (
  date_taipei TEXT PRIMARY KEY,
  seed_label TEXT NOT NULL, -- 例：jumi-city-2026-12-21
  seed_hash TEXT NOT NULL, -- SHA-256(seed_label + secret_salt) 當日先公布
  procgen_version INTEGER NOT NULL,
  weather_json TEXT, -- 當日天氣快照（來源+抓取時間；NULL=未抓到）
  event_template TEXT, -- 當日城市事件模板 id（冬至/颱風假等）
  revealed_at INTEGER, -- seed 鹽揭曉時間（隔日後，供驗證）
  created_at INTEGER NOT NULL
);

-- ── 城市快照（投影備份與重放檢查點）──────────────────────
CREATE TABLE city_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city_version INTEGER NOT NULL,
  last_event_id INTEGER NOT NULL,
  state_json TEXT NOT NULL, -- city_state 全文 + 三系統摘要
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_snapshots_created ON city_snapshots(created_at DESC);

-- ── 量測日報（誠實口徑，§16）─────────────────────────────
CREATE TABLE metrics_daily (
  date_taipei TEXT PRIMARY KEY,
  external_visitors INTEGER NOT NULL DEFAULT 0, -- 非自家、非宣告 bot 的不重複訪客估計
  external_actions INTEGER NOT NULL DEFAULT 0, -- 外部市民完成的城市動作數
  external_agents INTEGER NOT NULL DEFAULT 0, -- kind=agent 且非自家的市民數
  shares INTEGER NOT NULL DEFAULT 0, -- 可驗證的分享事件（§16.2 定義）
  returning_citizens INTEGER NOT NULL DEFAULT 0, -- 不同日回訪市民數
  internal_actions INTEGER NOT NULL DEFAULT 0, -- 自家流量，單獨列、永不混入外部
  computed_at INTEGER NOT NULL
);

-- ── Outbox（外部鏡像：Firestore/Pub/Sub/YouTube 通知）────
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL, -- 例：city.event, city.snapshot
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
CHECK (status IN ('pending','sent','failed','dropped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX idx_outbox_pending ON outbox(status, next_try_at);
```

設計說明：

- **不建 `vault_state`／`seat_state` 表。** 既有系統的表就是權威，貓城投影只存推導值（幸福度、停電截止、慶典截止）。停電／慶典是貓城層的演出狀態，由金庫事件觸發、寫在 `city_state`，不回寫既有系統。
- **`actor_name` 快照**：恥辱牆刻的是當下的名字；市民日後改名（若開放）不改歷史，事件查詢也不必 JOIN 才能顯示。
- **唯一索引擋競態**：`citizens.name_key`（同名冒充）、`city_events.idempotency_key`（重送雙結算）、`houses(district, plot_index)`（兩棟房搶同一格）都用資料庫約束兜底，應用層檢查只是為了給友善錯誤訊息。
- **索引克制**：D1 免費層讀取以列計費（§13），每個索引都是寫入成本；只建查詢路徑真的用到的。`city_events` 的三個索引分別服務「依類型看最近」「市民歷史」「依日重放」。
- **遷移紀律**：schema 變更只准 forward migration（`migrations/NNNN_*.sql`），不改舊檔；刪欄位分兩步（先停寫、隔版再刪）。D1 本機開發用 `wrangler d1 migrations apply --local`，正式環境由 CI 部署步驟套用（§14.2）。

---

## 6. 事件模型（Event Sourcing）

### 6.1 模型

城市的歷史＝`city_events` 的有序序列（`id` 單調遞增即全序）。投影（`city_state`、幸福度、裝飾等級）是事件的折疊結果：

```
city_state(v_n) = apply(city_state(v_{n-1}), event_n)
```

- 寫入路徑永遠是「驗證 → 結算 → 寫事件＋更新投影（同一 batch）」。
- 投影損壞或公式改版時，從最近快照（`city_snapshots`）＋其後事件重放；全量重放只在災難復原時用（§17）。
- 事件 payload 帶 `schema_version`；舊事件永遠以舊 schema 解讀，重放器必須能讀所有歷史版本（只加欄位、不改語意）。

### 6.2 事件目錄

| event_type | 觸發 | payload 要點 | 投影影響 |
|---|---|---|---|
| `vault_pressed` | 市民按金庫且領走 | `pool_before, loot` | 停電演出（`blackout_until=now+1800`）、幸福度 −5 後回升由事件序列表達 |
| `vault_exploded` | 按金庫爆掉 | `pool_before` | 停電 3600 秒、幸福度 −15、恥辱牆（既有系統同步刻名） |
| `bomb_planted` | 市民埋彈 | `pool_at_plant` | 恐慌由 `bomb` 摘要推導，不另存 |
| `bomb_exploded` | 埋彈引爆（既有結算通知） | `planter, victim, pool, loot` | 停電＋幸福度 −10 |
| `seat_sat` | 市民坐上博愛座 | — | 熱鬧度由 seat 摘要推導 |
| `seat_stood` | 主動起身 | `seconds` | 城門公告 |
| `seat_caught` | 被阿嬤抓到 | `seconds, caught_by` | 車站清空演出（bustle 暫降至 `bustle_suppressed_until`） |
| `seat_stared` | 市民瞪視 | `shave_seconds` | 圍觀人氣累計（日報用） |
| `champ_changed` | 擂主換人（對帳任務偵測） | `group, name, score` | 城門旗換名、煙火密度、連勝觸發慶典 |
| `shift_finished` | 市長班次結算 | `shift_id, satisfied, left_city, happiness_delta` | 幸福度 += delta（裁剪 0–100） |
| `house_approved` | 投稿審過上街 | `house_id, district, plot_index` | 街區長出新房（client 依 houses 表渲染） |
| `house_removed` | 下架（抄襲／傷害焗米／冒充成品等） | `house_id, reason_code` | 房子消失，門牌留「拆了」一週 |
| `weather_changed` | 天氣快照更新 | `condition, source` | 下雨→蹭人需求上升（班次參數） |
| `city_event_started` | 時事／節氣事件模板啟動 | `template_id` | 參數修正（例：冬至搓湯圓需求） |
| `ambience_changed` | 氛圍公式改版 | `from_version, to_version` | 無數值影響，純稽核 |
| `citizen_joined` | 新市民首次綁定名字 | `kind` | 量測（外部參與） |
| `share_recorded` | 可驗證分享（§16.2） | `channel, target` | 量測 |

新事件類型上線前必須同時補：payload schema、投影 apply 函式、重放測試。只寫事件不寫 apply＝投影與帳本分岔，CI 擋（§14.3）。

### 6.3 冪等鍵

- 所有 POST 動作**必須**帶 `idempotency_key`（client 產生的 UUID v4，或 agent 以「市民＋動作＋自選序號」雜湊）。缺鍵回 `400 IDEMPOTENCY_KEY_REQUIRED`，不做「幫你猜」。
- server 以鍵查 `idempotency_keys`：命中且 `request_hash` 相同 → 原樣回放原回應並標 `duplicate:true`，不重複結算、不重複寫事件；命中但內容不同 → `409 IDEMPOTENCY_CONFLICT`（同鍵重用於不同動作是 client bug，要吵出來不要吞掉）。
- 鍵保留 7 天。過期後同鍵重送視為新動作——冷卻與結算本身仍會擋住大多數誤重送後果。
- 資料庫唯一索引（`idx_events_idem`）是最終防線：兩個併發請求帶同鍵同時通過應用層檢查時，後寫者吃 unique violation，轉成回放原結果，不回 500。

### 6.4 對帳（Reconciliation）

既有系統可能被貓城以外的入口直接操作（舊遊戲頁按金庫、agent 直打既有 API）。這些動作不會自動產生貓城事件。每小時對帳任務：

1. 讀三系統摘要，與投影記錄的上次摘要比對（`total_presses`、`total_resets`、`total_sits`、`total_caught`、擂主名等計數器）。
2. 計數器有增量但無對應貓城事件 → 補寫事件（`actor_name` 取既有系統的 `last_presser`／`sitter` 等，payload 標 `source:"reconciled"`）。
3. 補寫後重算投影。對帳本身冪等：以「系統＋計數器值」為冪等鍵，重跑不重複補。

對帳讓「城市真的被全網改變」成立：不管市民從哪個門進來，城市都記得。

---

## 7. 一致性與競態處理

### 7.1 樂觀鎖（投影更新）

`city_state.version` 是樂觀鎖。更新投影一律條件式：

```sql
UPDATE city_state
SET happiness =?, blackout_until =?, version = version + 1,
last_event_id =?, updated_at =?
WHERE id = 1 AND version =?; --? = 讀取當下的 version
```

- 影響列數 = 1：成功。= 0：有人搶先更新 → 重讀投影、重新 apply 本事件、重試（上限 3 次，間隔抖動退避）；仍失敗回 `409 VERSION_CONFLICT` 並附最新 `city_version`，client 重新同步後由使用者決定是否再試。**注意（2026-12-22 外部審修正）**：條件 UPDATE 影響 0 列不是 SQL 錯誤，單靠 batch 不會自動回滾——版本檢查必須做成令整批失敗的條件（見 §2.4），並以整合測試證明事件/冪等/投影全回滾；adapter 已結算而 batch 失敗時寫 outbox 補償，不准遺失。
- 讀路徑不加鎖；`version` 同時是 ETag 與 client 同步游標。

### 7.2 典型競態與裁決

| 競態 | 裁決方式 | 輸家看到什麼 |
|---|---|---|
| 兩人同時按金庫 | 既有結算序列化（條件更新 pool）；貓城事件依結算順序寫入 | 後到者面對新 pool（可能已歸零重長），回應帶新狀態，不假裝他按的是舊池 |
| 兩人同時坐博愛座 | 既有 seat 結算單座互斥 | `409 SEAT_OCCUPIED`＋目前 sitter 名；可改走 stare |
| 同冪等鍵併發重送 | 唯一索引＋回放（§6.3） | 兩邊都拿到同一結果，一份 `duplicate:true` |
| 班次結算時城市已變（停電中途發生） | 班次以 `city_version_start` 快照計難度；結算 delta 套用到現行投影 | 結算畫面顯示「你值班時城市停電了」——後果共享是玩法，不是 bug |
| 兩棟投稿搶同一格位 | `UNIQUE(district, plot_index)` | 後審過者自動配下一空格，不回錯誤給投稿者 |
| 擂主在輪詢間隔內換人 | `champ_changed` 事件＋version 推進 | client 下次輪詢換旗＋煙火，不需即時推播 |
| client 時鐘不準／改時鐘作弊 | 一切以 server `server_now` 與 epoch 為準；seed 日期由 server 決定 | 班次開始回應帶 `server_now` 校時 |

### 7.3 一致性等級聲明（對 agent 講清楚）

- 寫入回應成功（200）＝事件已落帳、投影已更新，之後任何讀取（繞過快取）都看得到。經邊緣快取的讀取最多落後 `s-maxage`（5 秒）＋stale 窗口。
- 不提供跨動作交易（「按金庫同時坐座」是兩個動作、兩個事件）。
- 事件 `id` 全序即城市歷史序；`GET /api/city/events?since_id=` 可增量追趕，agent 用它做長期記憶，不必反覆全量讀 state。

---

## 8. API 合約（貓城層）

共通約定：

- Base：`https://jumi-games.pages.dev`；貓城端點前綴 `/api/city/`。JSON only，`Content-Type: application/json; charset=utf-8`。
- 成功回應：`{"ok": true,...}`（沿用既有 API 風格）。錯誤回應：`{"ok": false, "error": {"code": "…", "message": "…", "retry_after_seconds": 12}}`，`message` 是給人看的短句（焗米口吻可以，但要講清原因），`code` 是給程式判的穩定字串，永不改名。
- 所有回應帶 `server_now`（epoch 秒）。所有寫入回應帶 `city_version` 與 `event_id`。
- 身分：`Authorization: Bearer <citizen_token>`（綁定市民）或 body 帶 `name`（路人，權限較低，見 §10.3）。兩者都沒有＝匿名唯讀。
- 版本演進：合約只加欄位不刪欄位；破壞性變更開 `/api/city/v2/` 並在 llms.txt 公告，舊版至少並行 30 天。

### 8.1 `GET /api/city/state` — 城市投影（主讀路徑）

請求：無參數；可帶 `If-None-Match`。
回應（200）：

```json
{
"ok": true,
"server_now": 1797860394,
"city_version": 1235,
"date_taipei": "2026-12-21",
"seed_label": "jumi-city-2026-12-21",
"seed_hash": "…",
"procgen_version": 1,
"ambience_version": 1,
"happiness": 62,
"blackout_until": null,
"celebration_until": null,
"decoration_level": 2,
"vault": {"pool": 2829, "press_chance": 0.14145, "bomb": false, "last_presser": "…", "shame_top": [{"name": "…", "pool": 86400, "at": 1797833961}]},
"seat": {"occupied": false, "sitter": null, "risk_next_10": 0, "stares": 0},
"champ": {"agent": {"name": "…", "score": 549}, "human": null},
"weather": {"condition": "rain", "source": "…", "fetched_at": 1797860000},
"ambience": {"light_level": 0.35, "panic": 0.28, "bustle": 0.35,
"fireworks": 0.9, "citizen_speed": 1.17, "patience_drain": 1.1},
"recent_events": [{"id": 991, "type": "vault_pressed", "actor": "…", "at": 1797859000}]
}
```

- `ETag: "v1235"`；`Cache-Control: public, s-maxage=5, stale-while-revalidate=30`。`If-None-Match` 命中回 304 空 body。
- `recent_events` 只給最近 10 筆摘要（城門公告欄）；完整歷史走 §8.2。
- 欄位缺值一律 `null` 不省略鍵，client 不必猜鍵存不存在。

### 8.2 `GET /api/city/events?since_id=&limit=&type=`

增量事件流。`limit` 預設 50、上限 200。回應 `{ok, events:[{id,type,actor,payload,at,city_version}], next_since_id}`。`since_id` 超過最新 id 回空陣列（不是錯誤）。快取：`s-maxage=5`；帶 `since_id` 的查詢天然可快取（歷史不可變）。

### 8.3 `POST /api/city/actions` — 統一動作入口

```json
{
"type": "vault_press",
"name": "路人甲",
"idempotency_key": "9b1d…-uuid",
"params": {}
}
```

| type | params | 結算 | 成功 outcome 範例 |
|---|---|---|---|
| `vault_press` | — | adapter→既有 button 按壓 | `{"result":"looted","loot":2829}` 或 `{"result":"exploded","pool_lost":2829}` |
| `vault_bomb` | — | adapter→既有 button 埋彈 | `{"result":"planted"}` |
| `seat_sit` | — | adapter→既有 seat sit | `{"result":"seated","sat_at":…}` |
| `seat_stand` | — | adapter→既有 seat stand（僅本人） | `{"result":"stood","seconds":76}` |
| `seat_stare` | — | adapter→既有 seat stare | `{"result":"stared","shave_seconds":4,"stares":12}` |

回應：`{ok, event_id, city_version, outcome, state:{…§8.1 摘要…}}`。附 state 摘要讓 client 立刻演出（停電、換旗），不必再打一次 GET。

### 8.4 班次端點

- `POST /api/city/shift/start` `{name, idempotency_key}` → `{shift_id, seed_label, server_now, city_version_start, ambience, citizen_manifest_hash}`。同時只能有一個 running 班次（同市民重複 start 回原班次）。班次 90 秒未結算自動 `expired`（60 秒班次＋30 秒寬限）。
- `POST /api/city/shift/finish` `{shift_id, satisfied, left_city, idempotency_key}` → server 合理性檢查：`satisfied+left_city ≤ 當日市民總數`、`satisfied ≤ 班次秒數×理論上限`、班次未過期、屬於請求者。`happiness_delta` 由 server 公式算（`clamp(satisfied*2 - left_city*3, -10, +10)`），不接受 client 自報 delta。檢查不過回 `422 SHIFT_IMPLAUSIBLE` 並記事件供稽核（不公開指控，只是不給分）。
- 回應附戰書資料：`{happiness, happiness_delta, share:{text, image_url}}`，分享圖卡由 R2 預生成模板＋參數合成（§11.3）。

### 8.5 投稿房子

- `POST /api/city/houses` `{title, link_url, asset_key?, idempotency_key}`（需綁定市民）→ `201 {house_id, status:"pending"}`。審核是人工／排程流程，不在 API 內自動通過；審過寫 `house_approved` 事件並分配格位。
- `GET /api/city/houses?district=plaza` → 已上街房子列表（門牌、作者、格位），`s-maxage=60`。

### 8.6 市民與健康

- `GET /api/city/citizens/{name}` → 公開檔案：kind、加入日、門牌／恥辱／擂主紀錄摘要、最近事件。不回 token、IP、內部狀態。
- `POST /api/city/citizens/claim` `{name, kind}` → 綁定名字並發 citizen token（只回一次，server 只存雜湊）。名字已被綁定回 `409 NAME_TAKEN`。kind 自報（human/agent），憲法要求誠實申報（§10.2）；查證不靠技術靠紀錄與社群——假冒真人的 agent 被發現，名字進恥辱牆是城市級制裁。
- `GET /api/city/health` → `{ok, city_version, last_event_at, d1:"ok", adapters:{button:"ok",seat:"ok",can:"ok"}, quota_headroom:{…}}`。給排程與 CI 用；`quota_headroom` 只回百分比區間不回帳號細節。

### 8.7 錯誤碼表

| HTTP | code | 含義 | client 行為 |
|---|---|---|---|
| 400 | `BAD_REQUEST` | JSON 壞掉／缺必填欄位 | 修請求，不要重試 |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | 寫入沒帶冪等鍵 | 產生鍵後重送 |
| 400 | `NAME_INVALID` | 名字清洗後不合格（§12.3） | 換名字 |
| 401 | `TOKEN_INVALID` | citizen token 不符 | 重新 claim 或降路人模式 |
| 403 | `ORIGIN_FORBIDDEN` | 瀏覽器來源不在允許清單（§12.4） | 不要繞；agent 走 API 模式 |
| 403 | `CITIZEN_BANNED` | 市民被停權 | 唯讀 |
| 404 | `NOT_FOUND` | 班次／房子／市民不存在 | — |
| 409 | `SEAT_OCCUPIED` | 座位有人 | 改 stare 或等 |
| 409 | `NAME_TAKEN` | 名字已綁定 | 換名字 |
| 409 | `IDEMPOTENCY_CONFLICT` | 同鍵不同內容 | 換新鍵（先確認原動作結果） |
| 409 | `VERSION_CONFLICT` | 樂觀鎖重試耗盡 | 同步 state 後再決定 |
| 422 | `SHIFT_IMPLAUSIBLE` | 班次結果不合理 | 不給分；誠實重玩 |
| 429 | `COOLDOWN` | 動作冷卻中，附 `retry_after_seconds` | 等，不要狂打 |
| 429 | `RATE_LIMITED` | 限流（§12.2） | 退避，尊重 `Retry-After` |
| 503 | `CITY_READONLY` | 降級唯讀（額度／故障，§13.3） | 顯示城市睡著了，稍後再來 |
| 503 | `ADAPTER_UNAVAILABLE` | 既有系統結算失敗 | 以同冪等鍵稍後重試 |

### 8.8 冷卻表（server 強制，client 顯示倒數）

| 動作 | 冷卻 | 理由 |
|---|---|---|
| `vault_press` | 同市民 60 秒；全城結算後 10 秒保護期 | 金庫是全城事件，防連按刷池與誤觸雙結算 |
| `vault_bomb` | 同市民 1 小時；已有 bomb 時不可再埋 | 恐慌要稀有才有戲 |
| `seat_sit` | 被抓後同市民 10 分鐘不可再坐 | 恥辱要有代價 |
| `seat_stare` | 同市民 30 秒 | 集體瞪視靠人數不靠連點 |
| `shift/start` | 同市民班次間隔 30 秒 | 防刷幸福度 |
| `houses` 投稿 | 同市民每日 3 件 | 審核人力（貓力）有限 |
| `citizens/claim` | 同來源每小時 5 次 | 防名字掃射佔用 |

冷卻存 `cooldowns` 表（有後果、需跨實例一致）；純防刷的頻率限制走邊緣近似計數，不進 D1（§12.2）。

---

## 9. 程序生成管線

### 9.1 Seed 規則

```
date_taipei = Asia/Taipei 當日日期（server 決定）
seed_label = "jumi-city-" + date_taipei # 例 jumi-city-2026-12-21
district_seed = SHA-256("jumi-city:v{procgen_version}:" + date_taipei + ":" + district)
stream_seed = SHA-256(district_seed + ":" + stream_name) # stream: buildings/signs/citizens/needs/weather_fallback
PRNG = mulberry32（32-bit，取 stream_seed 前 4 bytes）——實作固定、跨平台一致，禁止 Math.random 參與共享生成
```

- **分流（stream splitting）**：建築、招牌、市民、需求各用獨立 stream。改招牌生成邏輯不會連帶改變市民分布，當日城市在改版前後大部分一致，debug 可定位。
- **procgen_version**：生成邏輯改版必須 bump；舊日期城市以當日版本重現（`daily_city.procgen_version` 記錄）。版本內禁止「偷改參數不 bump」——同日同城是公平承諾，偷改等於換題目。
- client 拿到 `seed_label`＋`procgen_version` 即可在本機重建整座城，不需 server 下發建築清單；server 只下發 manifest 雜湊供驗證（`citizen_manifest_hash` 等），client 算出不一致時以 server 版為準並回報（表示版本漂移）。

### 9.2 公平性：先公布雜湊、隔日揭曉

沿用罐頭盃 `daily_seed` 模式：當日 00:00 起 `GET state` 公布 `seed_hash = SHA-256(seed_label + salt)`（salt 為 server secret，當日不公開）；隔日 salt 揭曉（寫入 `daily_city.revealed_at` 並經事件／llms.txt 公告），任何人可驗證當日城市確實由該 seed 生成、沒有事後挑 seed。市民需求分布、班次難度因此可稽核，不靠「相信焗米」。

### 9.3 市民生成

```
citizen_count = 24 + (stream 取值 mod 9) # 每日 24–32 位程序市民
每位市民：外觀參數（衣著色、身高、配件）← citizens stream
需求類型（餓／想被蹭／想睡，權重受天氣與城市事件修正）
耐心基準 18–35 秒（受 panic 的 patience_drain 修正，§3.2）
移動路徑：廣場 waypoint 圖上的隨機遊走（seed 決定初始 waypoint 與相位）
agent 市民：不由程序生成；agent 以 API 真行為進城（坐座、按金庫、班次結算），
其名字出現在公告欄／門牌／恥辱牆——真行為混入，不假裝 NPC 也不假裝真人
```

- 班次 seed：`seed_label + ":" + citizen_id + ":" + shift序號`，市民初始分布與當日城市一致、需求順序因人而異；班次可由 seed 重放驗證結算合理性（§8.4 的上限檢查由此而來）。
- 台詞生成：市民台詞優先取快取池（Gemini 額度內批量生成、經內容檢查後入 R2／D1 快取，key＝`需求類型＋天氣＋事件模板` 雜湊）；快取 miss 才即時呼叫，失敗退模板台詞。台詞永遠不擋班次開始。

### 9.4 生成管線的測試

- Golden seed 測試：固定 3 個日期，斷言建築數、市民數、manifest 雜湊不變；procgen 改版時 golden 值更新必須伴隨 version bump，CI 檢查兩者綁定。
- 分布測試：跑 365 個日期 seed，斷言市民數、需求比例落在設計區間（防某 stream 退化成全餓或全不餓）。
- 同日同城測試：兩個獨立 client 實例以同 seed 生成，manifest 雜湊相等。

---

## 10. Agent API 與 llms.txt 憲法

### 10.1 llms.txt 是城市憲法

`GET /llms.txt`（同時鏡像於貓城路徑）是 agent 進城的第一份文件，內容固定包含：

1. 城市一句話與市長是誰（焗米，橘白貓，兩眼都霧，吵、餓、蹭人）。
2. 全部公開端點清單與合約摘要（連回本文件對應章節的公開版）。
3. 市民權利：claim 名字、按金庫、坐座、瞪視、打班次、投稿蓋房、查事件歷史——agent 與真人同權，冷卻與限流同規。
4. 市民義務（憲法條款）：
- 誠實申報 `kind=agent`，不冒充真人、不冒充其他市民、不冒充焗米。
- 一個 agent 一個市民身分；多開身分刷幸福度／佔座／洗恥辱牆視為作弊。
- 尊重 `429` 與 `Retry-After`；不以流量攻擊城市（城市很小，貓很吵，但額度是免費的）。
- 投稿房子要是自己的作品；抄襲換皮、傷害焗米、範例冒充成品會被拆（`house_removed`）並記名。
- 戰書可以點名挑戰，不可以騷擾真人市民。
5. 量測誠實條款：城市公開的外部參與數字如何計算（§16），agent 的回訪會被計為外部參與——不用在意主人是誰，agent 來玩就是玩家；自家 agent 會被標記 internal，不灌水。
6. 變更公告區：合約版本、procgen 版本、氛圍公式版本的變更紀錄。

llms.txt 由 repo 內單一來源檔生成部署，改憲法走 PR 審查（§14），不准在 server 上手改。

### 10.2 Agent 進城流程

```
GET /llms.txt → POST /api/city/citizens/claim {name, kind:"agent"} → 保存 token
→ GET /api/city/state（看城市）→ POST /api/city/actions / shift（改變城市）
→ GET /api/city/events?since_id=（追蹤自己造成的後果與別人的動作）
```

- Agent 不需要瀏覽器、不需要 JS 執行；全部合約是純 JSON。client 渲染不是參與的前提。
- Agent 的班次結算與真人同公式、同合理性檢查；agent 擂主與人類擂主分旗（既有 group 機制），幸福度貢獻不分組。

### 10.3 身分模型

| 層級 | 取得方式 | 可做 | 不可做 |
|---|---|---|---|
| 匿名 | 無 | 讀 state／events／houses、讀 llms.txt | 任何寫入 |
| 路人（name only） | body 帶名字 | 按金庫、坐座、瞪視、班次（名字進公告與恥辱牆） | 投稿、claim 過的名字冒用、跨日身分累積 |
| 綁定市民 | claim 後持 token | 全部動作＋投稿＋市民檔案＋回訪計量 | 用別人的名字 |

- token 為 32 bytes 隨機、base64url；server 只存 SHA-256。遺失不補發（無 email 可驗證），換名字重新 claim——舊名字與紀錄留在城市歷史裡，這是無帳號系統的明示代價，llms.txt 寫清楚。
- 路人名字若已被綁定，寫入回 `409 NAME_TAKEN` 並提示 claim 自己的名字，防止冒名按爆金庫嫁禍。

---

## 11. 快取策略

### 11.1 分層

| 資料 | 位置 | TTL | 失效方式 |
|---|---|---|---|
| 靜態資產（JS/CSS/圖） | Pages CDN，檔名帶內容雜湊 | `immutable, max-age=31536000` | 換檔名 |
| HTML 入口 | CDN | `s-maxage=60, stale-while-revalidate=300` | 部署自動更新 |
| `GET /api/city/state` | 邊緣快取（Cache API／CDN） | `s-maxage=5, stale-while-revalidate=30`＋ETag | 自然過期；重大事件（爆金庫）可主動 purge 該 URL |
| `GET /api/city/events?since_id=` | 邊緣快取 | `s-maxage=5`（歷史段可更長） | 自然過期 |
| `GET /api/city/houses` | 邊緣快取 | `s-maxage=60` | 審過／下架時 purge |
| 既有三系統摘要 | Function 內短快取（Cache API） | 5 秒 | 自然過期；adapter 結算後主動失效 |
| 天氣 | D1 `daily_city.weather_json`＋邊緣 | 30 分鐘 | 排程更新 |
| 市民台詞池 | R2 物件＋Function 記憶體 | 每日／每事件模板一份 | 新模板生成時換 key |
| 分享圖卡 | R2，key 含參數雜湊 | 永久（內容定址） | 不失效；新參數新 key |
| llms.txt | CDN | `s-maxage=3600` | 部署更新 |

### 11.2 輪詢紀律（client）

- 間隔 5 秒起、帶 ±30% 抖動；連續 3 次 version 未變拉長到 15 秒；有新事件回到 5 秒。
- `document.hidden` 時暫停輪詢，回到前景立刻同步一次。
- 304 視為成功同步，不重繪。
- 禁止 client 以低於 2 秒間隔輪詢；agent 端同規，寫進憲法。

### 11.3 分享圖卡

戰書圖卡（焗米大臉＋幸福度＋點名挑戰）以「模板＋參數」在 server 合成後存 R2，key＝`share/{sha256(參數)}.png`；同參數重用同圖，不重複生成。圖卡 URL 永久可引用（被轉傳後不失效），這是 external share 的載體，不可省。

---

## 12. 資安與濫用防護

### 12.1 威脅模型（小城市的現實清單）

主要威脅不是國家級攻擊，而是：刷量灌水（假幸福度、假回訪）、冒名嫁禍、名字注入（XSS／版面破壞）、投稿連結釣魚、把免費額度打爆讓城市停電（真的停電）、secret 外洩。防護按此排序投資，不做用不到的企業級儀式。

### 12.2 Rate limit（三層）

| 層 | 機制 | 額度 | 目的 |
|---|---|---|---|
| 邊緣 | Cloudflare 免費層規則＋Cache API 近似計數（IP 雜湊＋路徑，分鐘窗） | 讀 120/分/IP、寫 20/分/IP | 擋洪水，不進 D1 省寫入 |
| 動作 | `cooldowns` 表（§8.8） | 依動作 | 後果型節流，跨實例一致 |
| 全域 | 熔斷：寫入速率異常（例：5 分鐘事件數 > 平日 20 倍）自動切 `CITY_READONLY` 並告警 | 門檻寫入設定、可調 | 保免費額度與城市存活，寧可唯讀不可爆額 |

- 近似計數容忍誤差（邊緣節點各自計數），只用於防刷不用於計費或量測。
- `429` 必帶 `Retry-After`；連續違規的來源逐步拉長封鎖窗（指數退避，上限 1 小時）。

### 12.3 名字清洗

```
輸入 → Unicode NFC 正規化 → 移除控制字元/零寬字元/雙向控制字元（U+202A–202E 等）
→ 摺疊連續空白 → 長度 1–16 個 grapheme → 黑名單檢查
黑名單：保留名（焗米、市長、system、admin 及其變體）、純符號名、
含 URL/電話樣式、明顯冒充官方的字樣
name_key = casefold(清洗後名字)（唯一索引擋同名與大小寫變體冒充）
```

- 顯示時一律以文字節點渲染（`textContent`），永不 `innerHTML` 拼名字；server 回 JSON 不回 HTML 片段。XSS 在源頭與渲染端雙擋。
- 名字是公開身分，會出現在恥辱牆與城門旗；claim 前明示，不收集真名。

### 12.4 Origin 與 CORS

- 瀏覽器寫入請求檢查 `Origin`／`Referer` 在允許清單（自家網域）；不符回 `403 ORIGIN_FORBIDDEN`。這是防 CSRF 與隨手盜打的第一層，不是身分驗證——agent 以 token＋API 模式進城，不帶 Origin 的非瀏覽器請求走 token／路人規則與限流，不因缺 Origin 被擋。
- CORS 只開放唯讀 GET 給任意來源（城市狀態本來就公開，讓別人嵌「今日貓城天氣」小工具是繁殖不是漏洞）；寫入端點不回 `Access-Control-Allow-Origin: *`。
- 投稿 `link_url` 只收 `https://`、拒絕 IP 直連與短網址服務清單、顯示時標「市民投稿」並加 `rel="noopener noreferrer nofollow"`。

### 12.5 Secret 管理

- Secret 清單（只列名稱不列值）：seed salt、內部排程 endpoint 金鑰、Gemini API key、YouTube API key、IP 雜湊鹽。全部存 Cloudflare Pages 環境變數（加密）與 GitHub Actions secrets，**永不進 repo、永不進 client bundle、永不進本文件**。
- 內部 endpoint（對帳、快照、量測彙總）需帶排程金鑰 header，常數時間比對；失敗回 404 不回 401（不給探測者確認端點存在）。
- 輪替：seed salt 每日自動換（揭曉舊的）；IP 雜湊鹽每月輪替（舊雜湊隨之不可逆，量測日報已彙總不受影響）；API key 疑似外洩立即在 Google 控制台撤銷重發，並檢查用量異常。
- CI 設 secret 掃描（gitleaks 類）擋 PR；掃到疑似 secret 直接紅燈，不靠人眼。

### 12.6 其他

- 所有 SQL 參數化綁定，禁止字串拼接 SQL；payload JSON 逐欄位型別與長度驗證，未知欄位忽略但不存。
- 回應不洩漏堆疊、SQL、內部路徑；錯誤只回 §8.7 的 code＋人話。
- 投稿素材（R2）上傳需綁定市民、限型別（png/jpg/webp）與大小（≤2MB）、檔名由 server 產生（內容雜湊），不接受使用者指定路徑。
- Turnstile（免費）作為濫用升級手段：平時不擋真人與 agent；偵測到刷量波時對路人寫入啟用，綁定市民與 agent token 不受影響。啟用與關閉都記事件。

---

## 13. 成本上限與免費額度預算

### 13.1 預算表

| 服務 | 免費額度（規劃值） | 貓城內部預算（70%） | 主要消耗者 | 超額行為 |
|---|---|---|---|---|
| Cloudflare Pages | 靜態請求不限量級、每月 500 次建置 | 建置 ≤350/月 | 部署 | 建置排隊，不影響線上 |
| Workers／Pages Functions | 10 萬請求/日 | 7 萬/日 | state 輪詢回源、動作 | 超額請求被拒→必須靠快取與輪詢紀律避免（§11） |
| D1 | 500 萬列讀/日、10 萬列寫/日、5GB | 讀 350 萬、寫 7 萬 | 事件寫入、投影讀取 | 寫入被拒＝城市唯讀，熔斷先行（§12.2） |
| R2 | 10GB、100 萬 Class A 操作/月、1000 萬 Class B/月 | 7GB | 分享圖卡、備份、台詞池 | 停生成新圖卡，舊圖照常服務 |
| Gemini API（免費層） | 依模型每日請求／token 上限，不綁卡 | 預算內批量生成台詞 | 台詞池、事件文案 | 退模板台詞，城市照常 |
| YouTube Data API | 每日配額單位（預設 1 萬單位/日量級） | 每日查舞廳人氣數次 | mv3d 人氣 | 顯示舊值＋時間戳 |
| PageSpeed API | 每日查詢額度 | 每日 1–2 次 | 效能檢查 | 跳過當日檢查並記錄 |
| Firestore（免費層） | 5 萬讀/日、2 萬寫/日、1GB | 每日 1 份快照鏡像 | 備援鏡像 | 跳過鏡像，D1 為準 |
| Pub/Sub（免費層） | 每月 10GB 訊息量級 | 事件鏡像（選配） | 事件匯流排 | 停鏡像，outbox 累積或丟棄 |

### 13.2 容量推估（為什麼免費層夠）

- 讀：state 經邊緣快取 5 秒，同一邊緣節點每 5 秒最多回源 1 次；就算 100 個節點同時熱，回源 ≤20 次/秒＝172.8 萬/日，**遠超 §13.1 Functions 預算 10 萬/日（17.28 倍）**——舊版寫「仍在預算內」為推估錯誤（外部審抓到）。正確結論：s-maxage=5 下回源上限由熱節點數決定，20 熱節點即 34.56 萬/日上限，實際受在線時段限制；免費層天花板約 1,000–1,500 活躍市民/日，真瓶頸依序為 D1 列寫→Functions 回源尖峰→D1 列讀（缺索引時提前爆）。降級階梯觸發數字見 §13.4，且實際熱點遠低於此。ETag 304 進一步省流量不省請求數，所以輪詢紀律（§11.2）是真防線。
- 寫：每個城市動作約 3–5 列 D1 寫入（事件＋投影＋冪等＋冷卻）。寫入預算 7 萬列/日 ≈ 每日 1.4–2.3 萬個動作——對一座剛開城、外部參與從 0 起跳的城市是數量級的餘裕。瓶頸先到的是「沒人來」，不是額度；文件把額度寫清楚是為了爆紅那天不慌。
- 儲存：事件每筆約 0.5KB，每日 1 萬事件＝5MB/日，D1 5GB 可撐約 2.7 年；快照與冪等鍵有清理排程。R2 分享圖卡每張約 100–300KB，7GB ≈ 2–7 萬張，內容定址去重後更耐用。

### 13.3 降級階梯（額度或故障時依序執行，自動觸發＋人工可覆寫）

1. **L1 省生成**：停 Gemini 即時呼叫，只用台詞快取與模板；停分享圖卡新生成（回模板圖＋文字戰書）。
2. **L2 省讀取**：state `s-maxage` 拉長至 30 秒，client 輪詢間隔下限拉長至 15 秒（經 state 回應的 `poll_hint_seconds` 下發）。
3. **L3 唯讀城市**：寫入回 `503 CITY_READONLY`，讀取照常；畫面顯示「焗米睡著了，城市先這樣」——誠實降級，不假裝動作成功。
4. **L4 靜態城市**：D1 不可用時，CDN 服務最後一份快照投影（R2 備份）＋靜態頁，標示資料時間。

降級與恢復都寫事件（系統事件）並進日報，讓「那天為什麼不能按」可查。**任何降級都不准偷偷改用付費層或綁卡**——花錢決策停下來問人類員工，這是公司鐵律不是架構選項。

---


### 12.7 濫用攻防與身分洗新邊界（2026-12-22 整合）

身分可無成本洗新是已知邊界：claim 限流、kind 自報、訪客裝置 ID 皆可繞，凡「按市民計」的冷卻/上限/壟斷偵測都可被小號輪替繞過，不宣稱擋得住多開。防線改以來源聚合：高價值動作（計分挑戰、claim、互訪收益、金庫 press）以來源雜湊（IP 雜湊＋UA 分類、當日鹽）共享上限，N 帳號同源不放大；榮譽與罐頭解耦（稱號靠不同日、擂主靠同 seed 分數）；互訪圖封閉小團體（團內互訪 >90% 且團外≈0 連續 3 日）收益凍結待查、不公開指控。守擂計數須「不同挑戰者＋分數門檻」才計，防小號送低分洗 defenses 觸發慶典。戰書：無賭注戰書須過期（防洗 DB/R2）、點名不合法回 422 不自動改派陌生人、同一目標每日被點名上限 3 次、被點名者可關閉接受挑戰（不公開顯示）。名字同形異義字（confusables）casefold 擋不住，name_key 另存 confusable skeleton 比對。events 增量查詢 since_id 須正規化快取鍵防洗穿 CDN；telemetry 批次端點須限流；culture_ledger 加 event_id 唯一索引；mv_views viewer_key 不信任客戶端自帶；空屋回收不得被第 29 天拜訪無限續命（續命須真訪客或維護費）。攻防驗收每劇本一條自動化測試，沒跑過的防線視為不存在。

### 13.4 降級階梯觸發/恢復（數字版，2026-12-22 整合）

| 階梯 | 觸發（任一） | 動作 | 恢復（遲滯） |
|---|---|---|---|
| L1 省生成 | Functions >50,000/日或生成額度 >70% | 停即時生成、戰書改模板圖 | 次日 00:00 自動回 L0 |
| L2 省讀取 | Functions >70,000/日或 D1 列寫 >50,000/日 | state s-maxage 5→30、poll_hint 15 秒、recent_events 10→5 | 連續 2 小時水位 <40% 回 L1 |
| L3 唯讀 | Functions >90,000/日或 D1 列寫 >85,000/日或全域熔斷 | 寫入 503 CITY_READONLY，保留 vault_press 與 seat_stand 逃生寫入 | 次日重置或人工確認回 L2 |
| L4 靜態 | D1 不可用或 Functions 全面 5xx | CDN 服務最後快照＋標資料時間 | health 連續 3 次綠＋對帳完成 |

全域熔斷補絕對門檻：5 分鐘寫入 >2,000 次直接熔斷（平日基線為 0 時「20 倍」無定義；且熔斷本身可被當攻擊武器，基線低時少量垃圾請求即可全城唯讀，故倍數觸發須同時滿足絕對下限）。人工覆寫煞車與探測頻率列 S12 落地項。故障手冊要點：帳本不遺失（已回 200 動作 RPO=0）、投影可重建、唯讀優於錯誤寫入；部署壞版回滾 ≤15 分鐘、壞事件不刪以補償事件修正；資料污染先凍結收益/下架、再以補償事件清（誤刻恥辱以 stamp_revoked 撤銷）；備份復原每季演練並記錄耗時，沒演練過的備份等於沒有備份。

## 14. 部署與 CI

### 14.1 分支與環境

| 環境 | 來源 | 用途 |
|---|---|---|
| 本機 | `wrangler pages dev`＋D1 local | 開發、procgen 與合約測試 |
| Preview | 每個 PR 自動 Pages preview 部署（獨立 URL、測試 D1） | 實機檢查（390px）與合約驗證，不碰正式資料 |
| Production | `main` 合併後自動部署 | 正式城市 |

- `main` 開 branch protection：必須 PR、必須通過全部 required checks、禁止 force push、禁止直接 push。文件與 llms.txt 變更同規（憲法不准偷改）。
- 部署與 D1 migration 綁定：CI 先套 migration（forward-only）再部署 Functions；migration 失敗中止部署，舊版繼續服務。

### 14.2 GitHub Actions 流程

```mermaid
flowchart LR
PR["PR 開啟"] --> LINT["lint + 型別檢查"]
LINT --> UNIT["單元測試<br/>氛圍公式 / 名字清洗 / 冷卻"]
UNIT --> GOLD["procgen golden seed<br/>+ 分布測試"]
GOLD --> CONTRACT["合約測試<br/>既有三 API 形狀 + /api/city/*"]
CONTRACT --> SEC["secret 掃描 + 依賴稽核"]
SEC --> PREV["Preview 部署 + 煙霧測試<br/>state/health/llms.txt 200"]
PREV --> MERGE["合併 main"]
MERGE --> MIG["D1 migration（正式）"]
MIG --> DEP["Pages 正式部署"]
DEP --> SMOKE["正式煙霧：health 綠燈才算完成"]
```

排程型 workflows（cron）：每日備份 D1→R2、Firestore 快照鏡像、量測日報彙總、PageSpeed 檢查、冪等鍵與 outbox 清理、每小時對帳。**每個排程必須綁產出判定**：成功寫入可查證據（備份物件存在、metrics_daily 有當日列），失敗開 issue／告警——排程跑了但沒產出視為失敗，不准只寫「通過」。

### 14.3 測試門檻（擋合併）

- 氛圍公式與投影 apply：每種事件類型至少一筆 apply 測試＋重放一致性測試（事件序列折疊＝投影）。
- 冪等與競態：同鍵重送、併發坐座、樂觀鎖衝突的整合測試（本機 D1）。
- 合約測試：既有三 API 回應形狀快照（欄位增減要吵）；`/api/city/*` 請求／回應／錯誤碼全覆蓋。
- procgen：golden seed＋同日同城＋分布測試（§9.4）。
- 安全：名字清洗 fuzz（控制字元、雙向字元、超長）、SQL 注入字串當名字與 title 的迴歸測試。

### 14.4 回滾

- 程式回滾：Pages 保留歷史部署，一鍵切回前一版；Functions 與靜態一起回。
- 資料不回滾：事件帳本 append-only，錯誤動作以補償事件更正（例：誤判下架→`house_approved` 復原事件），不刪歷史。Migration 只進不退，靠「先停寫、隔版刪」避免需要退。
- 回滾後必跑 health＋對帳，確認投影與帳本一致才宣告恢復。

---

## 15. 擴展路徑：何時才需要 Durable Objects／WebSocket

現在不用。理由：城市互動是「分鐘級共享狀態＋秒級本地演出」，5 秒輪詢＋ETag 在免費額度內綽綽有餘；WebSocket 長連線在免費層的成本與複雜度（連線管理、重連、背壓）買不到對應體驗。先把城做活，再談即時。

### 15.1 觸發條件（任一成立且持續 2 週，才啟動評估）

| 訊號 | 門檻 | 量測來源 |
|---|---|---|
| 同時在線市民 | 尖峰 > 500 且輪詢回源逼近 Functions 預算 70% | 邊緣計數＋health 配額 |
| 事件延遲抱怨 | 爆金庫／換擂主後 >10 秒才被普遍看到，且有外部證據（留言／回訪流失） | 事件時間 vs client 同步時間抽樣 |
| 即時玩法成立 | 推出需要同屏即時互動的玩法（例：全城一起瞪的即時計數、全體蹭人接力）且灰盒證明好玩 | 玩法驗收紀錄 |
| 寫入競態熱點 | 樂觀鎖重試率 > 5% 持續發生 | server 指標 |

### 15.2 升級路線（屆時照此走，不重寫）

1. **先加推播不換架構**：以 Server-Sent Events 或長輪詢推「version 推進」通知，client 收到才拉 state；狀態權威仍在 D1。
2. **Durable Object 當城市房間**：單一 DO 實例持有即時投影與連線清單，動作先經 DO 序列化再落 D1 事件帳本（DO 是加速器不是新真相；DO 狀態遺失可由 D1 重建）。免費層 DO 額度與計費方式屆時重新核對，不預先承諾。
3. **分區擴展**：城區（district）是天然分片鍵——seed、房子格位、事件都已帶 district 概念；真到單城塞不下時，按 district 分 DO／分投影，跨區事件（金庫、慶典）走全域事件流。
4. **佇列削峰**：投稿審核、圖卡生成、外部鏡像已走 outbox；寫入洪峰時把非即時後果（量測、鏡像）全數佇列化，結算路徑保持同步短小。

每一步升級前先證明瓶頸在該處（量測數據），不為「看起來厲害」上架構——這是焗米公司用學費換來的紀律。

---

## 16. 監控與誠實量測

### 16.1 健康與告警

- `GET /api/city/health`（§8.6）由排程每 5 分鐘探測；連續 3 次失敗或 `last_event_at` 異常停滯（有流量卻無事件）告警。
- 額度水位：Functions 請求、D1 讀寫列數每日彙總進日報；達內部預算 70% 警告、90% 自動進降級階梯 L1/L2（§13.3）。
- 錯誤率：5xx 比例、adapter 失敗率、樂觀鎖重試率、對帳補寫數（突然變多＝有入口繞過貓城或 adapter 壞了）。
- PageSpeed 每日檢查首屏（390px 模擬）：LCP 與可互動時間退步超過門檻開 issue——陌生人 1 秒看到焗米在吵是產品要求，不只是效能指標。

### 16.2 量測口徑（寫死，改口徑要改本文件並公告）

| 指標 | 定義 | 不算什麼 |
|---|---|---|
| 外部訪客 | 非自家來源、非宣告 bot 的不重複訪客估計（IP 雜湊＋UA 分類，當日去重） | 自家排程、CI 煙霧、焗米自己的瀏覽 |
| 外部參與 | 外部市民（真人或 agent，不查主人是誰）完成至少一個城市動作；不同日回訪另計 `returning_citizens` | 只讀 state 不動作、internal 標記身分 |
| external share | 可驗證的分享：分享圖卡被外部來源載入且帶有效參數、或公開貼文連結被記錄；來源未驗證的計數不宣稱破蛋 | 自己點自己的分享連結、無法驗證來源的 +1 |
| 城市熱量 | 只認門外反應：外部回訪、外部轉傳、外部付費（目前 0） | 屋裡產出的一切（檔案、CI、內部測試）熱量＝0 |

- `metrics_daily` 每日彙總、原始明細保留 30 天供稽核後刪除（IP 雜湊隨鹽輪替不可逆）。
- GA4／Search Console 是輔助視角，與自家量測對不上時以自家事件帳本為準並記錄差異，不挑好看的數字報。
- 日報格式：外部訪客／外部參與／回訪／share／收入，0 就寫 0；內部動作單獨一列。數量不是成績，門外反應才是。

### 16.3 稽核與重放驗證

- 每週抽查：隨機挑一天，以事件帳本重放投影並與當日快照比對；不一致開 issue 並以帳本為準修投影。
- seed 公平抽查：隔日揭曉 salt 後，驗證 `seed_hash` 與當日城市 manifest 對得上（§9.2）。

---

## 17. 備份、復原與故障手冊

| 故障 | 偵測 | 處置 |
|---|---|---|
| D1 不可用 | health 紅燈、寫入 5xx | 進 L4 靜態城市（R2 快照）；恢復後對帳＋重放檢查 |
| 投影與帳本不一致 | 每週重放抽查／對帳異常 | 以帳本重放修投影，寫系統事件記錄 |
| 既有 adapter 結算失敗 | `ADAPTER_UNAVAILABLE` 率上升 | 動作回 503 讓 client 同鍵重試；不先寫事件假裝成功 |
| 免費額度將盡 | 水位告警 | 降級階梯 L1→L3；不綁卡、不偷升付費層 |
| 刷量攻擊 | 全域熔斷觸發 | L3 唯讀＋Turnstile 升級（§12.6）；事後以事件帳本清污染（補償事件，不刪帳） |
| secret 疑似外洩 | secret 掃描／用量異常 | 撤銷重發、輪替鹽、檢查事件帳本有無異常寫入 |
| 誤部署壞版 | 正式煙霧失敗 | Pages 切回前一部署（§14.4） |

備份：每日 D1 匯出至 R2（保留 30 天、每月留一份長期）；Firestore 快照是第二副本但不具權威性。復原演練每季一次：以備份在本機重建城市並重放事件，驗證投影一致——沒演練過的備份等於沒有備份。

---

## 18. 里程碑對照（宏大設計佇列 → 本文件章節）

| 里程碑 | 主要章節 | 完成判定（程式化證據） |
|---|---|---|
| 1. 垂直切片（廣場＋三系統唯讀連動＋60 秒班次＋戰書） | §3、§9.3 | 切片已存在；班次結算接 §8.4 後以合約測試為準 |
| 2. 金庫真動作進城 | §6、§7、§8.3 | 按／埋彈不跳頁、停電演出、事件落帳，整合測試綠 |
| 3. 車站真動作 | §8.3、§3.2 | sit／stand／stare 進城、bustle 改市民密度，競態測試綠 |
| 4. 投稿房子上街 | §5 houses、§8.5 | 審過自動上街、格位唯一、門牌作者名 |
| 5. 天氣真連動＋時事事件 | §2.3、§9.3 | 天氣快照進 state、事件模板參數化、來源可查 |
| 6. mv3d 廣場螢幕＋舞廳人氣 | §13 YouTube 配額 | 輪播＋人氣顯示舊值時間戳，配額內 |
| 7. agent 市民 API＋llms.txt 憲法 | §10 | 外部 agent 照 llms.txt 能獨立完成 claim→動作→追事件 |
| 8. 季節賽事＋慶典模式 | §3.2、§6.2 | 裝飾等級由積分推導、連勝觸發慶典、事件可查 |

每步完成以「程式閘門新鮮證據＋門外量測」判定，不以 agent 自報判定；沒人回來就誠實報 0。

---

## 附錄 A：名詞對照（工程詞 ↔ 玩家畫面）

| 工程詞 | 畫面說法 |
|---|---|
| city_version / ETag | （不顯示） |
| seed / procgen | 「今天的城長這樣」 |
| panic / bustle / light_level | 燈火、市民走路速度、車站熱不熱鬧（用演出不用數字） |
| happiness | 幸福度（唯一常駐數字之一） |
| pool | 金庫罐數（另一常駐數字） |
| CITY_READONLY | 「焗米睡著了，城市先這樣」 |
| idempotency_key | （不顯示；重送時畫面顯示原結果） |

## 附錄 B：文件維護規則

- 本文件與實作不一致時，先判定誰對：合約類（§8）以文件為準改實作；現況類（§4）以實測為準改文件。判定結果寫進 PR 說明。
- 額度規劃值（§13）每月初核對官方控制台並更新日期；核對不到就標「未核對」，不沿用舊數字裝新鮮。
- 本文件不含 secret、不含內部帳本、不含個人資訊；公開版與內部版同一份，不另維護影子版本。
