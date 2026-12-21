// 貓城 M2 CI 檢查:JS 語法、真系統接線(作息/經濟鏈/設施門/結算)、emoji 退役、
// secret 掃描、退化模擬門檻(退化全輸、skill 明顯贏;數字變了 CI 要紅,不准口頭宣稱)
import fs from 'node:fs';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
new Function(js); // 語法
// M2 真系統必須存在(不是表面文案,是狀態機與鏈條函數)
for (const marker of [
  'scheduleOf',          // 市民作息狀態機
  'taipeiHour',          // 真實台北時間
  'priceOf',             // 市場受損→物價
  'leaving',             // 市民拖行李離城
  'city_facilities',     // 設施永久存檔
  'FACILITIES',          // 設施門
  'showSettle',          // 30 秒小結算
  'citizenQuotes',       // 具名市民幹譙/感恩
  'heart_',              // 記仇/感恩跨局
  'cat.png',             // 焗米真 sprite
  'makeQuests',          // M3 市民委託
  'STORIES',             // M3 故事卡
  'SKILL_LINES',         // M3 技能線三分支
  'GOALS',               // M3 長期目標
  'questBar',            // M3 HUD 委託追蹤分級
  'city_stories',        // 故事卡跨局存檔
  '/api/city',           // 全網城市 API
  'catFace',             // M5 前10秒鉤子:焗米大臉
  'G.tutorial',          // M5 教學靠做:紅圈按住/放開
  'firstBlast',          // M5 第一爆爽感
  'computeNextHooks',    // M5 局間牽引:下一局鉤子
  'city_next_hooks',     // M5 鉤子跨局存檔
  'queueStoryScene',     // M5 故事卡演出化
  'fireChaosEvent',      // M5 突發混亂事件
  'drawStreetDensity',   // M5 同世界美術密度
  'startChargeSfx',      // M5 蓄力漸強音
  'sfxPerfect',          // M5 完美連鎖琶音
  'sfxJingle',           // M5 結算 jingle
  'city_muted',          // M5 靜音開關持久化
]) assert.ok(html.includes(marker), 'missing M2 system: ' + marker);
for (const d of ['住宅區', '金庫', '市場', '夜市', '港邊'])
  assert.ok(html.includes(d), 'missing district ' + d);
for (const f of ['消防站', '醫院', '警局', '夜市燈籠'])
  assert.ok(html.includes(f), 'missing facility ' + f);
// emoji+色塊退役:遊戲畫面不准再用 emoji 當美術
assert.ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), 'emoji art must stay retired');
assert.ok(!/sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}/.test(html), 'secret in page');
// 退化模擬門檻綁進 CI
const out = execFileSync(process.execPath,
  [new URL('./sim-blast.mjs', import.meta.url).pathname, '--json'], { encoding: 'utf8' });
const sim = JSON.parse(out.trim().split('\n').pop());
for (const name of ['idle', 'spamTap', 'maxBlast', 'random', 'centerOnly'])
  assert.ok(sim[name].winRate <= 0.02, name + ' must lose, got ' + sim[name].winRate);
assert.ok(sim.skill.winRate >= 0.45, 'skill win rate regressed: ' + sim.skill.winRate);
assert.ok(sim.skill.winRate - sim.spamTap.winRate >= 0.4, 'skill must clearly beat spam');
assert.ok(sim.idle.price > 1.6 && sim.idle.left > 0, 'economy chain must bite idle play');
assert.ok(sim.skill.pop > sim.idle.pop, 'skill must keep population vs idle');
assert.ok(sim.skillM3.winRate>=sim.skill.winRate-0.05,'M3 skill build must not regress');
assert.ok(sim.skillM3.questsDone>=1,'skill play must complete quests on average');
console.log('check ALL PASS (M2+M3+M5 systems, emoji retired, no secret, sim thresholds)');
console.log('sim:', JSON.stringify(sim));
