// env2-fix2 巡覽 QA: 次要街兩排街側面浮雕 (x 面窗框/樓板帶/冷氣/陽台欄杆)
// desktop+390 無大樹遮擋 + spawn tris/pageerror 探針
// 用法: node tour3.cjs [base] [cand]  cand=1 只拍候選點挑景 (desktop)
//       SPOT=n 指定 final 取景點 (預設 0)
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
const candOnly = process.argv[3] === 'cand';
const out = __dirname;

// 次要路: k%4==0 且 k%8!=0, roadCoord(k)=(k-22)*18
// x=252 (k36, lite 環帶兩排 bi35/36), x=108 (k28, mid), z=108 EW 次要街
const SPOTS = [
  { tag: 'lite-ns-s', x: 252, z: 24, heading: 0 },            // lite NS 往南
  { tag: 'lite-ns-n', x: 252, z: 48, heading: Math.PI },      // lite NS 往北
  { tag: 'lite-ns-s2', x: 250, z: -12, heading: 0.12 },
  { tag: 'mid-ns-s', x: 108, z: 24, heading: 0 },             // mid NS 往南
  { tag: 'mid-ew-e', x: 24, z: 108, heading: Math.PI / 2 },   // mid EW 往東
  { tag: 'lite-ew-e', x: 196, z: 108, heading: Math.PI / 2 }, // lite EW 往東
  { tag: 'lite-ew-e2', x: 214, z: 108, heading: Math.PI / 2 },
  { tag: 'lite-ns-diag', x: 248, z: 30, heading: 0.35 },
  { tag: 'lite-ew-w', x: 238, z: 108, heading: -Math.PI / 2 },
];

async function openPage(b, vp) {
  const p = await b.newPage({ viewport: vp });
  p.on('pageerror', e => { console.log('PAGEERROR', e.message.slice(0, 200)); p._err = (p._err || 0) + 1; });
  await p.goto(`${base}?hour=${process.env.HOUR || 10}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.__city3d && window.__city3d.propsState.loaded >= 18
    && window.__city3d.stats().carFleet.loaded >= 5, null, { timeout: 300000 });
  await p.evaluate(() => window.__city3d.start());
  await p.waitForTimeout(2000);
  return p;
}

async function gotoSpot(p, s) {
  await p.evaluate(s2 => { const c = window.__city3d;
    c.player.x = s2.x; c.player.z = s2.z; c.player.y = 0;
    c.player.heading = s2.heading; c.player.camYaw = s2.heading + Math.PI;
    c.player.camPitch = s2.pitch || 0.22; c.player.camDistCur = 14.5;
    c.joystick.active = false; c.joystick.mag = 0;
  }, s);
  await p.waitForTimeout(4500);
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  let errors = 0;
  const p = await openPage(b, { width: 1280, height: 800 });
  const spawn = await p.evaluate(() => { const s = window.__city3d.stats();
    return { tris: s.triangles, draw: s.drawCalls, facadeParts: s.facadeParts,
      facadeLite: s.facadeLite, signBoards: s.signBoards }; });
  console.log('spawn desktop', JSON.stringify(spawn));
  if (candOnly) {
    const only = (process.env.CAND || '').split(',').filter(Boolean);
    for (const s of SPOTS.filter(s2 => !only.length || only.includes(s2.tag))) {
      await gotoSpot(p, { ...s, pitch: Number(process.env.PITCH || 0.22) });
      await p.screenshot({ path: `${out}/cand2-secondary-${s.tag}.png`, timeout: 240000 });
      console.log('cand', s.tag, s.x, s.z);
    }
  } else {
    const spot = SPOTS[Number(process.env.SPOT || 0)];
    await gotoSpot(p, { ...spot, pitch: Number(process.env.PITCH || 0.22) });
    await p.screenshot({ path: `${out}/after-secondary-street-desktop.png`, timeout: 240000 });
    console.log('secondary desktop', JSON.stringify(spot));
    // spawn 第一眼刷新 (不回歸證據)
    await p.evaluate(() => { const c = window.__city3d;
      c.player.x = 0; c.player.z = 34; c.player.y = 0;
      c.player.heading = 0; c.player.camYaw = Math.PI;
      c.player.camPitch = 0.34; c.player.camDistCur = 13.5; });
    await p.waitForTimeout(4500);
    const s2 = await p.evaluate(() => { const s = window.__city3d.stats();
      return { tris: s.triangles, draw: s.drawCalls }; });
    console.log('spawn desktop settled', JSON.stringify(s2));
    await p.screenshot({ path: `${out}/after-spawn-h10-desktop.png`, timeout: 240000 });
  }
  errors += p._err || 0;
  await p.close();
  if (!candOnly) {
    const m = await openPage(b, { width: 390, height: 844 });
    const spawnM = await m.evaluate(() => { const s = window.__city3d.stats();
      return { tris: s.triangles, draw: s.drawCalls }; });
    console.log('spawn 390', JSON.stringify(spawnM));
    const spot = SPOTS[Number(process.env.SPOT || 0)];
    await gotoSpot(m, { ...spot, pitch: Number(process.env.PITCH || 0.22) });
    await m.screenshot({ path: `${out}/after-secondary-street-390.png`, timeout: 240000 });
    console.log('secondary 390 done');
    errors += m._err || 0;
    await m.close();
  }
  console.log('pageerrors', errors);
  await b.close();
  if (errors) process.exit(1);
})();
