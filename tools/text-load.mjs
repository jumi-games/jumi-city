// M6 文字負荷實測:結算頁可見文字(摺疊詳情不計,summary 計)+委託列最壞情況。
// M5 基準(2026-12-22 以典型值複刻 M5 模板量測):結算 461 字、委託列 47 字、合計 508 字。
// 本工具靜態萃取 index.html:結算 overlay 靜態文字 + 動態欄位上限(hook 18 字 cap 在程式碼強制)
// + chips/preview 模板字面量;委託列=3 晶片(名字2+進度點上限4)+下一個提示。
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const strip = s => s.replace(/<[^>]*>/g, '').replace(/\s+/g, '');
const endOv = html.slice(html.indexOf('id="endOv"'), html.lastIndexOf('<script>'));
// 摺疊詳情預設不展開:只計 summary,內容不計
const details = endOv.match(/<details[^>]*>([\s\S]*?)<\/details>/);
if (!details) throw new Error('endDetails missing');
if (/<details[^>]*\sopen/.test(endOv)) throw new Error('endDetails must start collapsed');
const summary = strip(details[1].match(/<summary>([\s\S]*?)<\/summary>/)[1]);
const staticText = strip(endOv.replace(details[0], '')) + summary;
// 動態欄位上限:endTitle<=6, hookLine cap 18(程式碼 slice(0,18) 強制), rank 模板, chips 模板, preview 標籤
if (!html.includes("hook.line.slice(0,18)")) throw new Error('hook 18-char cap missing');
const dyn = 6 + 18
  + strip("S 2600").length                // endRank 最壞
  + strip("14/14完美12" + "999").length   // endChips:人口/完美/罐蓋
  + strip("節慶晴60秒裝甲危機雙爪推老王").length; // nextPreview 標籤最壞(事件只圖示)
const endVisible = staticText.length + dyn;
// 委託列最壞:3 晶片 x(名字2+進度點4) + 新委託提示(2位數秒+1)
const questVisible = 3 * (2 + 4) + 3;
const baseline = { end: 461, quest: 47, total: 508 };
const total = endVisible + questVisible;
const out = { baseline, endVisible, questVisible, total,
  cutPct: +(100 * (1 - total / baseline.total)).toFixed(1),
  endCutPct: +(100 * (1 - endVisible / baseline.end)).toFixed(1) };
console.log(JSON.stringify(out));
