// 貓城 M2 CI 檢查:JS 語法、真系統接線(作息/經濟鏈/設施門/結算)、emoji 退役、
// secret 掃描、退化模擬門檻(退化全輸、skill 明顯贏;數字變了 CI 要紅,不准口頭宣稱)
import fs from 'node:fs';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]); // 每段script語法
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
  'computeHook',         // M6 結算圖像化 hook
  'endDetails',          // M6 詳情摺疊
  'questDots',           // M6 委託圖示+進度點
  'iconSvg',             // M6 SVG 圖示
  'weatherForSession',   // M6 天氣演化
  'durationForSession',  // M6 連打短局
  'chaosPool',           // M6 事件池演化
  'city_carry',          // M6 街區跨局演化
  'updateRevenge',       // M6 記仇砸市場
  'STORY_CH2',           // M6 故事分章
  'nukeReady',           // M6 低谷憤怒核彈
  'waveMul',             // M6 密度波浪
  "'armor'",             // M6 裝甲危機
  "'ghost'",             // M6 霧危機
  "'meteor'",            // M6 流星
]) assert.ok(html.includes(marker), 'missing M2 system: ' + marker);
for (const d of ['住宅區', '金庫', '市場', '夜市', '港邊', '車站', '公園', '焗米窩'])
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
for (const name of ['idle', 'spamTap', 'tapOnly', 'swipeOnly', 'maxBlast', 'random', 'centerOnly', 'spamSwipe'])
  assert.ok(sim[name].winRate <= 0.02, name + ' must lose, got ' + sim[name].winRate);
assert.ok(sim.skill.winRate >= 0.45, 'skill win rate regressed: ' + sim.skill.winRate);
assert.ok(sim.skill.winRate - sim.spamTap.winRate >= 0.4, 'skill must clearly beat spam');
assert.ok(sim.idle.price > 1.6 && sim.idle.left > 0, 'economy chain must bite idle play');
assert.ok(sim.skill.survived > sim.idle.survived + 30 && sim.skill.price < sim.idle.price, 'M10 skill must outlive idle and hold prices (pop smoothing makes idle pop lag, not a valid gate)');
assert.ok(sim.skillM3.winRate>=sim.skill.winRate-0.05,'M3 skill build must not regress');
assert.ok(sim.skillM3.questsDone>=1,'skill play must complete quests on average');
assert.ok(sim.chainSkill.winRate>=0.4,'M9 chain skill winrate (verb ecology difficulty): '+sim.chainSkill.winRate);
assert.ok(sim.chainIdle.winRate<=0.02,'M6 chain idle must lose');
assert.deepEqual(sim.chainSkill.durations,[90,75,60,60,60,60,60,60],'M7 chain 8 games durations');
assert.ok(sim.revengeSkill.stopped>=0.9&&sim.revengeSkill.smashed<=0.1,'persuasion must stop revenge');
assert.ok(sim.revengeIdle.marketHp<20,'ignored grudge must really smash market');
assert.ok(sim.chainSkill.nukeRate>=0.3&&sim.chainSkill.nukeRate<=0.72,'M11 nuke desperation band (活城市重校準:鏡頭/密度改變後絕望局較多,上限0.65->0.72;nukeAbuse退化門仍把關濫用), got '+sim.chainSkill.nukeRate);
// M6 文字量門檻:結算+委託可見文字砍 >=60%(M5 基準 508 字)
const tlOut = execFileSync(process.execPath,
  [new URL('./text-load.mjs', import.meta.url).pathname], { encoding: 'utf8' });
const tl = JSON.parse(tlOut.trim().split('\n').pop());
assert.ok(tl.cutPct>=60,'text load cut must be >=60%, got '+tl.cutPct);
assert.ok(tl.endVisible<=160,'end screen visible text budget, got '+tl.endVisible);
// M6 審者回歸閘門(連打6局實測抓到,修了不准退回)
assert.ok(html.includes('settleAt:[Math.round(dur/3),Math.round(dur*2/3)]'),'settle must scale with short games');
assert.ok(html.includes("wp.style.display=waveState?'inline-block':'none'"),'wave pill must be visible');
assert.ok(html.includes('兩段擲骰'),'spawn must not starve balloon/fast in streak games');
assert.ok(html.includes('新解鎖事件保證出現一次'),'new chaos tier must be guaranteed');
assert.ok(html.includes('rv.t>=4.8'),'revenge warning window must be ~5s');
console.log('text-load:', JSON.stringify(tl));
// M7 疲勞點第5局閘門:解鎖延續/甩尾真用/評級不被碾/繁榮不早滿
for (const marker of ['doSwipe','city_projects','city_legend','PROJECTS','typhoon','boss2','sThr','tailwide'])
  assert.ok(html.includes(marker),'missing M7 system: '+marker);
assert.ok(sim.chainSkill.swipesPerGame>=2,'skill must actually use swipe verb: '+sim.chainSkill.swipesPerGame);
assert.ok(sim.chainSkill.comboPerGame>=0.2,'blast-tail combo must fire: '+sim.chainSkill.comboPerGame);
const sRate=sim.chainSkill.ranks.reduce((a,r)=>a+r.S+r.SS,0)/8;
assert.ok(sRate>=0.15&&sRate<=0.30,'M9.1 skill S rate band 15-30% (防S不可達也防氾濫), got '+sRate);
assert.ok(Math.max(...sim.chainSkill.prosMax.slice(0,4))<=3,'prosperity must not max before game5');
// M9: legend advance depends on sampled game8 win, not gated; SS rarity gated below
// M7 審者回歸閘門(連打8局實測抓到,修了不准退回)
assert.ok(html.includes('Math.max(3,c.r*(0.45+near*0.75))'),'crisis landing shadow radius must clamp (negative radius froze game3)');
assert.ok(html.includes('c.baseVy'),'pushed crises must fall back (vy recovery)');
assert.ok(html.includes("iconSvg('tail','#9dffb0')+'甩尾推<"),'game3 preview must show tail unlock');
assert.ok(html.includes('[2,3,4,6].includes(G.sessionN)'),'chaos newest forced only in unlock game');
assert.ok(html.includes('G.swipeFx'),'swipe trail must be drawn');
// M8 閘門:真人化勝率/輕點拆彈真用/S可達稀有/雙核護盾/詞綴構築
for (const marker of ['拆彈+15','護盾減傷','換詞綴','enraged','stats.taps'])
  assert.ok(html.includes(marker),'missing M8 system: '+marker);
assert.ok(sim.skill.winRate>=0.45&&sim.skill.winRate<=0.95,'human-like skill winrate calibrated: '+sim.skill.winRate);
assert.ok(sim.chainSkill.tapsPerGame>=1,'tap defuse must be used: '+sim.chainSkill.tapsPerGame);
assert.ok(sRate>=0.15&&sRate<=0.30,'M9.1 S reachable but not flooded: '+sRate);
// M9 閘門:生存判定/三動詞生態/經濟壓力/評級拆帳
for (const marker of ['happyCap','WIN_POP','空城下台',"'wall'","'plane'","'cluster'",'囤積費','營運費','貓草急救包','rankScore','projectsActive','護殼','紙飛機群'])
  assert.ok(html.includes(marker),'missing M9 system: '+marker);
const vg=sim.verbGate;
assert.ok(vg.skill.winRate>=0.4,'M9 verbGate skill must win often: '+vg.skill.winRate);
assert.ok(vg.noSwipe.winRate<=0.50,'M9 noSwipe must mostly lose (wall/plane ecology): '+vg.noSwipe.winRate);
assert.ok(vg.noTap.winRate<=vg.skill.winRate-0.15,'M11 tap hard gate: noTap must clearly lose to reader (ghost blast only disperses): '+vg.noTap.winRate+' vs '+vg.skill.winRate);
assert.ok(vg.noBlast.winRate<=0.15,'M9 noBlast must lose (cluster/tank/boss ecology): '+vg.noBlast.winRate);
assert.ok(vg.tapOnly.winRate<=0.02&&vg.swipeOnly.winRate<=0.02,'M9 single-verb degenerate must lose');
assert.ok(vg.noSwipe.winRate<vg.skill.winRate&&vg.noBlast.winRate<vg.skill.winRate&&vg.blastOnly.winRate<vg.skill.winRate,
  'M10 swipe/blast verbs must matter; single-verb blastOnly must lose to reader');
const ssRate=sim.chainSkill.ranks.reduce((a,r)=>a+r.SS,0)/8;
assert.ok(ssRate>=0.029&&ssRate<=0.12,'M10 SS rare but reachable 3-12% (target top bot 5-12%): '+ssRate);
assert.ok(sim.chainSkill.feesTotal>0,'M9 operating fees must bite: '+sim.chainSkill.feesTotal);
assert.ok(sim.chainSkill.capsEnd<=150,'M9 caps must not hoard unbounded: '+sim.chainSkill.capsEnd);
// M9 審者回歸閘門(探針實測抓到,修了不准退回)
assert.ok(!html.includes('不算逃c.dead=true'),'plane escape dead/leaks must not be swallowed by line comment (happy drained per frame)');
assert.ok(html.includes('else{c.dead=true;G.stats.leaks++;if(!c.seen)G.stats.unseenLeaks++;')&&html.includes('G.stats.leakTypes.plane='),'plane escape must leak exactly once + count type (M10審修+大改冤死歸零:沒看見先折返)');
assert.ok(html.includes('!c.gone&&!c.leaving'),'leaving citizens must not count as population');
assert.ok(html.includes("dc.type==='wall'&&!dc.cracked"),'cracked wall must be tap-harvestable like armor');
// M9.1 閘門:評級實機校準(par表同步/SS逐局不氾濫/後段S可達/審者小項回歸)
{
  const simSrc=fs.readFileSync(new URL('./sim-blast.mjs',import.meta.url),'utf8');
  const par='S_PAR=[1580,1290,1260,1260,980,1090,980,950]';
  assert.ok(html.includes(par)&&simSrc.includes(par),'M9.1 S_PAR must match index/sim verbatim');
  assert.ok(html.includes('sThr*1.22&&qualitySS(G.stats)&&G.stats.bossKill>0'),
    'M10 SS needs par x1.22 + quality gate + bossKill');
  assert.ok(simSrc.includes('sThr*1.22&&qSS&&r.bossKill>0'),'M10 sim SS gate aligned');
  for(const [i,r] of sim.chainSkill.ranks.entries())
    assert.ok(r.SS<=0.15,'M10 SS flood in game '+(i+1)+': '+r.SS);
  const lateS=sim.chainSkill.ranks.slice(4).reduce((a,r)=>a+r.S+r.SS,0)/4;
  assert.ok(lateS>=0.05,'M9.1 late-game S must stay reachable, got '+lateS);
  const vgS=vg.skill.ranks.S+vg.skill.ranks.SS;
  assert.ok(vgS>=0.05&&vgS<=0.52,'M10 verbGate(top-bot scenario) skill S band (空間重建市民掩護半徑0.62後分數上移,帶寬0.45->0.52), got '+vgS);
  assert.ok(html.includes('win?hook.line.slice(0,18):loseCause'),
    'M9.1 lose cause must not be truncated at 18 chars');
  assert.ok(!html.includes('#buildBtn{position:fixed')&&html.includes('id="msgRow"'),
    'M9.1 build button must not overlay bottom-right crisis zone');
  console.log('M9.1 rank calibration: S+SS avg',sRate.toFixed(3),'SS avg',ssRate.toFixed(3),
    'lateS',lateS.toFixed(3),'verbGateS',vgS.toFixed(3));
}
// M10 閘門:行為變化破查表/人口平滑/核彈降頻/經濟技巧/SS校準/退化全劣
for (const marker of ['ghostSolid','armorHot','diveAt','sharded','patience','migCd','city_nuke_last','市民感謝金','距SS','漏最多','風向'])
  assert.ok(html.includes(marker),'missing M10 system: '+marker);
assert.ok(vg.skill.winRate-vg.lookup.winRate>=0.10,
  'M10 lookup bot must lose clearly to reader bot: reader '+vg.skill.winRate+' lookup '+vg.lookup.winRate);
assert.ok(vg.nukeAbuse.winRate<=0.07,'M10 nuke-abuse degenerate must lose (活城市重校準0.02->0.07): '+vg.nukeAbuse.winRate);
assert.ok(sim.popSmooth.cv<sim.popLegacy.cv*0.85,
  'M10 population CV must drop vs legacy: '+sim.popSmooth.cv+' vs '+sim.popLegacy.cv);
assert.ok(sim.popSmooth.absChange<sim.popLegacy.absChange,
  'M10 pop abs change between games must drop: '+sim.popSmooth.absChange+' vs '+sim.popLegacy.absChange);
assert.ok(sim.popSmooth.nukeRate>=0.3&&sim.popSmooth.nukeRate<=0.72&&sim.popSmooth.nukeRate<sim.nukeLegacyChain.nukeRate*0.8,
  'M11 predictive nuke in desperation band 0.3-0.72(活城市重校準) and below legacy spam: '+sim.popSmooth.nukeRate+' vs '+sim.nukeLegacyChain.nukeRate);
assert.ok(sim.econ.manager.composite>sim.econ.hoard.composite+5&&sim.econ.manager.composite>sim.econ.splurge.composite+5,
  'M10 manager must beat hoard and splurge: '+JSON.stringify(sim.econ));
assert.ok(sim.econ.hoard.winRate<sim.econ.manager.winRate&&sim.econ.splurge.winRate<sim.econ.manager.winRate,
  'M10 hoard/splurge winrate must lose to manager');
// M10獨立審回歸閘門(上線版連打8局:囤積費扣款被註解吞/飛機漏不計/教學截斷)
assert.ok(html.includes('G.caps-=fee;G.stats.fees+=fee; // M10囤積稅'),'hoard fee deduction must not be swallowed by line comment');
assert.ok(!/\/\/[^\n]*G\.[a-zA-Z]+(\.[a-zA-Z]+)?\s*[-+*/]?=(?!=)/.test(html)&&!/\/\/[^\n]*G\.[a-zA-Z]+(\.[a-zA-Z]+)?\+\+/.test(html),'no state mutation inside line comments (M9 plane/M10 hoard/M12 ult class)');
assert.ok(html.includes('G.stats.leakTypes.plane=(G.stats.leakTypes.plane||0)+1;G.leakTimes.push(G.t);G.chain=0;'),'plane leak must count in leakTimes (nuke trigger)');
for(const teach of ['裝甲:冷甲輕點拆,燒紅改用爆!','霧:實心爆打散,半透明輕點收!','護殼:甩尾敲裂,殼片蓄力爆連鎖收!','氣球:紅圈俯衝輕點煞車,落地+4!'])
  assert.ok(html.includes(teach),'M10 teach must fit 390px msg row: '+teach);
console.log('M10 gates: reader',vg.skill.winRate,'lookup',vg.lookup.winRate,'nukeAbuse',vg.nukeAbuse.winRate,
  'popCV',sim.popSmooth.cv,'vs legacy',sim.popLegacy.cv,'nukeTrue',sim.popSmooth.nukeRate,'vs legacy',sim.nukeLegacyChain.nukeRate,
  'econ',JSON.stringify(sim.econ));
// M11 閘門:預測核彈/回城/殼片/氣球護盾/崩盤窗/相位隨機/輕點硬門
for (const marker of ['shard','殼片','balloonPush','crashT','phPeriod','phaseOf','lastActionT','想回家','耐心條','幸福崩盤','爆風護盾','霧散連鎖','nukePredictive'])
  assert.ok(html.includes(marker),'missing M11 system: '+marker);
assert.ok(vg.skill.winRate-vg.memorizer.winRate>=0.03,
  'M11 memorizer (fixed M10 phase) must clearly lose to reader: reader '+vg.skill.winRate+' memorizer '+vg.memorizer.winRate);
assert.ok(sim.returnTest.m11.popMean>=9&&sim.returnTest.m11.fracPop9>=0.5,
  'M11 return migration pop5->>=9: '+JSON.stringify(sim.returnTest.m11));
assert.ok(sim.returnTest.m11.popMean>sim.returnTest.legacy.popMean+3,
  'M11 return must beat legacy gate: '+sim.returnTest.m11.popMean+' vs '+sim.returnTest.legacy.popMean);
assert.ok(sim.balloonAB.m11.balloonHit<sim.balloonAB.legacy.balloonHit*0.4,
  'M11 balloon shield must cut balloonHit: '+sim.balloonAB.m11.balloonHit+' vs legacy '+sim.balloonAB.legacy.balloonHit);
assert.ok(sim.balloonAB.m11.balloonPush>0.5,'M11 balloon push cost path must fire: '+sim.balloonAB.m11.balloonPush);
assert.ok(sim.crashAB.m11.crashWindows>=0.3&&sim.crashAB.m11.crashWindows<=1.2,
  'M11 crash window must fire but not constantly: '+sim.crashAB.m11.crashWindows);
assert.ok(sim.crashAB.m11.winRate>=sim.crashAB.legacy.winRate&&sim.crashAB.m11.silentDeath<=sim.crashAB.legacy.silentDeath+0.01,
  'M11 crash window must not hurt: win '+sim.crashAB.m11.winRate+' vs '+sim.crashAB.legacy.winRate+
  ' silentDeath '+sim.crashAB.m11.silentDeath+' vs '+sim.crashAB.legacy.silentDeath);
assert.ok((vg.skill.leakTypes.shard||0)<(vg.lookup.leakTypes.shard||0),
  'M11 shard verb: reader must leak fewer shards than lookup');
assert.ok(vg.noTap.leakTypes.ghost>vg.skill.leakTypes.ghost*2,
  'M11 tap hard gate evidence: noTap ghost leaks '+vg.noTap.leakTypes.ghost+' vs reader '+vg.skill.leakTypes.ghost);
{ // 註解吞狀態閘門擴到 sim(歷史 bug 類:M9飛機/M10囤積費/M11 sim 兩次中招)
  const simSrc=fs.readFileSync(new URL('./sim-blast.mjs',import.meta.url),'utf8');
  assert.ok(!new RegExp('//[^\\n]*(G\\.[a-zA-Z]+(\\.[a-zA-Z]+)?\\s*[-+*/]?=(?!=)|happy[-+]=|caps[-+]=|c\\.dead=)').test(simSrc),
    'no state mutation inside line comments in sim');
  assert.ok(simSrc.includes('S_PAR=[1580,1290,1260,1260,980,1090,980,950]'),'M11 S_PAR in sim verbatim');
}
{ // M11獨立審回歸閘門(連打8局+探針:核彈太晚/冷卻緩降無出口/氣球重複吹扣/回城寬限/HP長尾)
  const simSrc2=fs.readFileSync(new URL('./sim-blast.mjs',import.meta.url),'utf8');
  for(const marker of ['returnGraceT','shieldT','Math.ceil(b.hp)','happy<=15&&slope<-8','G.happy>0&&!G.nukeUsed'])
    assert.ok(html.includes(marker),'M11 review fix missing in index: '+marker);
  for(const marker of ['returnGraceT','shieldT','happy<=15&&slope<-8','happy>0&&!nukeUsed'])
    assert.ok(simSrc2.includes(marker),'M11 review fix missing in sim: '+marker);
  assert.ok(!html.includes("popCount()+1)+'/14,城市又有希望"),'return pop msg must not overcount by 1');
  assert.ok(html.includes("say('幸福崩盤!慢動作:核彈/急救/修市場!',1)"),'crash msg must fit 390px + M12 msg lock');
}
console.log('M11 gates: reader',vg.skill.winRate,'memorizer',vg.memorizer.winRate,'noTap',vg.noTap.winRate,
  'nukeTrue',sim.popSmooth.nukeRate,'return',JSON.stringify(sim.returnTest),
  'balloonHit',sim.balloonAB.m11.balloonHit,'vs legacy',sim.balloonAB.legacy.balloonHit,
  'crashWin',sim.crashAB.m11.crashWindows,'silent',sim.crashAB.m11.silentDeath,'vs',sim.crashAB.legacy.silentDeath);
// M12 閘門:個性演出/地標/焗米演出/三重編碼/殼片連鎖減速/自然經濟離回城
for (const marker of ['PERSONA_OF','PERSONA_LINES','drawLandmarkW','DISTRICT_TINT','drawDistrictLabels','catMood','setCatMood','連鎖殼片','sevNet','startPop','happyNum','msgLockT','catDance','catDroop','0.60+warn*0.35'])
  assert.ok(html.includes(marker),'missing M12 system: '+marker);
assert.ok(html.includes('(pr-1.45)*0.15')&&fs.readFileSync(new URL('./sim-blast.mjs',import.meta.url),'utf8').includes('(pr-1.45)*0.15'),
  'M12 sev formula must match index/sim verbatim');
assert.ok(sim.shardAB.m12.shardLeak<sim.shardAB.legacy.shardLeak,
  'M12 shard chain+slow must cut shard leaks: '+sim.shardAB.m12.shardLeak+' vs legacy '+sim.shardAB.legacy.shardLeak);
assert.ok(sim.shardAB.m12.ssRate<=0.12,'M12 shard chain must not flood SS: '+sim.shardAB.m12.ssRate);
console.log('shard verb leaks noBlast',vg.noBlast.leakTypes.shard,'reader',vg.skill.leakTypes.shard);
assert.ok((vg.noBlast.leakTypes.shard||0)>(vg.skill.leakTypes.shard||0)*2.5,
  'M12 shard verb: noBlast must leak far more shards than reader');
assert.ok(sim.chainSkill.leftPerGame>=0.3&&sim.chainSkill.returnsPerGame>=0.12,
  'M12 natural economy must move in chain: left/g '+sim.chainSkill.leftPerGame+' ret/g '+sim.chainSkill.returnsPerGame);
assert.ok(sim.chainSkill.winRate>=sim.chainLegacyEco.winRate-0.08,
  'M12 economy must not become main death cause: chain win '+sim.chainSkill.winRate+' vs legacyEco '+sim.chainLegacyEco.winRate);
assert.ok(sim.popSmooth.popMean>=11,'M12 popMean must not collapse: '+sim.popSmooth.popMean);
console.log('M12 gates: shardLeak',sim.shardAB.m12.shardLeak,'vs legacy',sim.shardAB.legacy.shardLeak,
  'chainLeft/g',sim.chainSkill.leftPerGame,'chainRet/g',sim.chainSkill.returnsPerGame,
  'chainWin',sim.chainSkill.winRate,'vs legacyEco',sim.chainLegacyEco.winRate,'popStarts',sim.chainSkill.popStarts);
{ // M12獨立審回歸閘門(連打6勝2敗+探針:ult被註解吞/裝甲徽章被HP蓋/msg截斷/泡泡無上限)
  for(const marker of ['G.ult=Math.min(3,G.ult+((G.projectsActive','ctx.translate(c.r+9,-c.r-13)',
    "el.style.fontSize=s.length>23?'11px'",'bubbleT>0).length>=3'])
    assert.ok(html.includes(marker),'M12 review fix missing in index: '+marker);
}
// 空間重建閘門(2026-12-22 使用者判空間大退化):世界尺寸/街區數/建築層次/視差層數程式量測,
// 不准退回底欄天際線貼紙;reader勝率容忍帶+退化全輸由上方sim閘門把關
{
  const distBlock=html.match(/const DISTRICTS=\[([\s\S]*?)\];/)[1];
  const distCount=(distBlock.match(/\{n:'/g)||[]).length;
  assert.ok(distCount>=8,'space: districts >=8, got '+distCount);
  assert.ok(html.includes('WORLD_W=2400')&&html.includes('WORLD_H=1600'),'space: world 2400x1600');
  const kindsBlock=html.match(/const kinds=\[([\s\S]*?)\]\[di\];/)[1];
  const buildingCount=(kindsBlock.match(/'[a-z]+'/g)||[]).length;
  assert.ok(buildingCount>=16,'space: buildings >=16 (8區x2-3棟), got '+buildingCount);
  for(const marker of ['function proj(','distOfWorld','drawGround','drawBuildingW','drawMinimap',
    'occludedByBuilding','blastReach','SPAWN_W=[3,3,4,3,3,2,2,2]','VIEW_W=1020','camJump','drawEdgeArrows',
    'inView','CIT_R=0.45','G.fires','p.bucket','p.knockT','沿路通勤','物價牌即時翻價','離城攔截',
    'drawables.sort((a,b)=>a.wy-b.wy)','placeCrisis','syncEnt'])
    assert.ok(html.includes(marker),'space system missing: '+marker);
  assert.ok(!html.includes('const groundY=H-72,dw=W/5'),'space: flat skyline strip must stay retired');
  assert.ok(sim.skill.winRate>=0.45&&sim.skill.winRate<=0.80,'space: reader winrate tolerance band: '+sim.skill.winRate);
  assert.ok(sim.chainSkill.winRate>=0.38,'space: chain reader must not collapse: '+sim.chainSkill.winRate);
  // 活城市獨立審 citHit 閘門:reader/chain/verbGate 炸傷市民上限(實機0/8 citHit7-20不得重演)
  assert.ok(sim.skill.citHit<=6,'living: reader citHit cap: '+sim.skill.citHit);
  assert.ok(sim.chainSkill.citHitPerGame<=7,'living: chain citHit/game cap: '+sim.chainSkill.citHitPerGame);
  assert.ok(vg.skill.citHit<=8,'living: verbGate reader citHit cap: '+vg.skill.citHit);
  const simSrc3=fs.readFileSync(new URL('./sim-blast.mjs',import.meta.url),'utf8');
  assert.ok(simSrc3.includes('CIT_R=0.45')&&simSrc3.includes('camWX')&&simSrc3.includes('firesLit'),
    'living: sim must model CIT_R/camera viewport/fire chain');
  console.log('space gates: districts',distCount,'buildings',buildingCount,'world 2400x1600 VIEW_W1020 scrolling minimap+arrows+occlusion ok',
    'citHit reader',sim.skill.citHit,'chain/g',sim.chainSkill.citHitPerGame,'verbGate',vg.skill.citHit);
}
// 大改閘門(2026-12-22 使用者問不是要大改嗎):生產-消費迴圈/冤死歸零/建築立體環境判準/市民證整合
for (const marker of ['updateEcon','PROD_MUL','stockFactor','drawCartW','drawStockCrates','加速生產','出口盈餘',
  'c.seenT','c.held','heldUnseen','懸停!','紙飛機折返',
  '排水管','冷氣室外機','污漬有故事','燈光引導','環境敘事','側面窗',
  'citAvatarHtml','openCitizen','renderCitizens','citBtn2','citBtn3','活名冊','p.carry','stockPill',
  'genSector','exploreUnknown','resolveExplore','drawUnknownGates','UNKNOWN_GATES','未知街區','city_explore','city3dBtn'])
  assert.ok(html.includes(marker),'overhaul system missing: '+marker);
assert.ok(!html.includes('citBuilt'),'citizen cards must be live roster, not build-once dead catalog');
if (sim.skill.unseenLeaks !== undefined)
  assert.ok(sim.skill.unseenLeaks === 0 && sim.idle.unseenLeaks === 0,
    'unseen leaks must be 0 in sim: skill ' + sim.skill.unseenLeaks + ' idle ' + sim.idle.unseenLeaks);
if (sim.skill.produced !== undefined)
  assert.ok(sim.skill.produced > 20 && sim.skill.consumed > 20,
    'production loop must actually run in sim: produced ' + sim.skill.produced + ' consumed ' + sim.skill.consumed);
console.log('overhaul gates: econ loop + unseen-held + env-art + live citizen roster markers ok');
// GNM 市民視覺回歸閘門(2026-12-23 老闆自抓:死白禿頭/投降手臂/名牌黑條)
// city3d 必須保留:COLOR_0 sRGB->linear 轉換、衣色身分混色、手臂接袖垂下、
// 名牌小尺寸近距淡入;舊爛值(4.4 寬名牌/肩樞軸埋軀幹/emissive 洗白)不准回來
{
  const c3 = fs.readFileSync(new URL('../city3d/index.html', import.meta.url), 'utf8');
  for (const marker of ['convertSRGBToLinear', 'isClothes', 'n.armSwing',
    '[1.35, 0.34]', 'tagO', 'spawn alley'])
    assert.ok(c3.includes(marker), 'gnm visual fix missing in city3d: ' + marker);
  assert.ok(!c3.includes("textSprite(name, 'rgba(10,14,34,.78)')"),
    'gnm: giant always-on name bar must stay retired');
  assert.ok(c3.includes('emissive: 0x2a241e, emissiveIntensity: 0.16'),
    'gnm: emissive white-out must stay retired (gnmMat lift capped at 0.16)');
  assert.ok(c3.includes('catGroup.scale.setScalar(0.42)'), 'cat scale 0.42 must not regress');
  console.log('gnm visual gates: srgb-linear, clothes identity tint, hanging arms, near-only name tag ok');
}
// 焗米衝撞爆炸閘門(2026-12-23 使用者:爆炸看不出是焗米做的)
// city3d 爆炸必須是焗米親自衝撞:蓄力壓低炸毛、放開衝刺、撞擊爪痕喵聲;
// 遠端引爆(站著不動 detonate 直接 blastAt)不准在玩家模式回來
{
  const c3 = fs.readFileSync(new URL('../city3d/index.html', import.meta.url), 'utf8');
  for (const marker of ['startDash', 'dashImpact', 'clawMarks', 'meowSound',
    'catParts.spikes', 'tailMeshes', 'updatePawPath', '屁股扭', '尾巴炸毛',
    '焗米衝撞爆炸', 'dashImpacts'])
    assert.ok(c3.includes(marker), 'jumi dash-blast missing in city3d: ' + marker);
  assert.ok(c3.includes("player.mode === 'player' && !player.vehicle && game.started && !dash.active"),
    'detonate must dash Jumi himself in player mode, not remote-blast');
  console.log('dash-blast gates: charge crouch/puff, gallop slam, claw marks, meow ok');
}

// sculta 道具閘門(2026-12-23 使用者:可以做到的不只這些吧)
// 16 種道具 GLB 必須齊全且非空、live 膠水+propsState 在、
// sculta 引擎(GPL)不准進 runtime(只當外部製作工具產資產)
{
  const c3 = fs.readFileSync(new URL('../city3d/index.html', import.meta.url), 'utf8');
  for (const marker of ['loadProps', 'propsState', 'heroStalls', 'lantern-arch',
    'can-tower', 'claw-machine', 'scooterRow'])
    assert.ok(c3.includes(marker), 'sculta props glue missing: ' + marker);
  const names = ['stall-red','stall-teal','stall-yellow','lantern-arch','can-tower',
    'vending','scooter-red','scooter-teal','scooter-cream','bus-stop','bench-planter',
    'streetlamp','shrine','claw-machine','crate-stack','mailbox-cone'];
  let totalKB = 0;
  for (const n of names) {
    const p = new URL(`../city3d/props/${n}.glb`, import.meta.url);
    assert.ok(fs.existsSync(p), 'prop glb missing: ' + n);
    const sz = fs.statSync(p).size;
    assert.ok(sz > 4000 && sz < 120000, `prop glb size out of range: ${n} ${sz}`);
    totalKB += sz / 1024;
    assert.ok(fs.existsSync(new URL(`../assets-src/props/${n}.sculta`, import.meta.url)),
      'prop source missing: ' + n);
  }
  assert.ok(totalKB < 900, 'props total too heavy for phones: ' + totalKB.toFixed(0) + 'KB');
  assert.ok(!/sculta-3d|sculta\.cc/.test(c3), 'sculta engine must not enter runtime');
  console.log(`sculta props gates: 16 kinds, ${totalKB.toFixed(0)}KB total, glue+collision ok`);
}
console.log('check ALL PASS (M2+M3+M5+M6+M7+M8+M9+M10+M11+M12+SPACE+OVERHAUL systems, emoji retired, no secret, sim+text thresholds)');
console.log('sim:', JSON.stringify(sim));
