// env2-fix3 巡覽 QA: 次要街近景(陽台欄杆+冷氣風扇面同框) desktop+390,
// 行人號誌小綠人/橙站人近景, police 巡覽避樹冠(警車字樣燈條+號誌同框),
// spawn tris/pageerror 探針。用法: node tour4.cjs [base] [cand]
//   cand=1 只拍候選點挑景(desktop); CLOSE=n POLICE=n 指定 final 取景點
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
const candOnly = process.argv[3] === 'cand';
const out = __dirname;

// 次要街近景候選: lite EW 街 z=108 兩排 / mid NS 街 x=108, 斜看立面
const CLOSE = [
  { tag: 'a', x: 214, z: 103, heading: 0.35, pitch: 0.08, dist: 10 },
  { tag: 'b', x: 210, z: 99, heading: 0.45, pitch: 0.3, fp: true },
  { tag: 'c', x: 218, z: 100, heading: 0.2, pitch: 0.35, fp: true },
  { tag: 'd', x: 214, z: 118, heading: Math.PI - 0.45, pitch: 0.3, fp: true },
  { tag: 'e', x: 100, z: 40, heading: 1.1, pitch: 0.08, dist: 10 },
  { tag: 'f', x: 99, z: 36, heading: 1.2, pitch: 0.3, fp: true },
];
// police 候選: 大道中央開闊處, 鏡頭在路中央無樹冠前景
const POLICE = [
  { tag: 'a', x: 222, z: 108, heading: Math.PI / 2, pitch: 0.18, dist: 11 },
  { tag: 'b', x: 252, z: 24, heading: 0, pitch: 0.18, dist: 11 },
  { tag: 'c', x: 187, z: 14, heading: 0, pitch: 0.18, dist: 11 },
];

async function openPage(b, vp) {
  const p = await b.newPage({ viewport: vp });
  p.on('pageerror', e => { console.log('PAGEERROR', e.message.slice(0, 200)); p._err = (p._err || 0) + 1; });
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await p.goto(`${base}?hour=10`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 30; i++) {
    const st = await p.evaluate(() => window.__city3d
      ? { props: window.__city3d.propsState.loaded,
          fleet: window.__city3d.stats().carFleet.loaded }
      : null).catch(() => null);
    console.log('load', JSON.stringify(st));
    if (st && st.props >= 18 && st.fleet >= 5) break;
    if (i === 29) throw new Error('load timeout ' + JSON.stringify(st));
    await p.waitForTimeout(20000);
  }
  await p.evaluate(() => window.__city3d.start());
  await p.waitForTimeout(2000);
  return p;
}

async function gotoSpot(p, s) {
  await p.evaluate(s2 => { const c = window.__city3d;
    if (c.fp.active && !s2.fp) c.toggleFP(false);
    c.player.x = s2.x; c.player.z = s2.z; c.player.y = 0;
    c.player.heading = s2.heading; c.player.camYaw = s2.heading + Math.PI;
    c.player.camPitch = s2.pitch ?? 0.22; c.player.camDistCur = s2.dist ?? 14.5;
    c.joystick.active = false; c.joystick.mag = 0;
    if (s2.fp) { // 焗米眼睛近景: 街對面仰看立面, 欄杆+冷氣同框指認
      if (!c.fp.active) c.toggleFP(true);
      c.fp.pos.set(s2.x, 0.99, s2.z);
      c.fp.yaw = s2.heading + Math.PI; c.fp.pitch = s2.pitch; c.fp.walkTarget = null;
    }
  }, s);
  await p.waitForTimeout(4500);
}

async function policeShot(p, spot, file) {
  await gotoSpot(p, spot);
  await p.evaluate(() => window.__city3d.addOffense(30));
  await p.waitForFunction(() => window.__city3d.police.cars.length > 0,
    null, { timeout: 120000 });
  const info = await p.evaluate(() => { const c = window.__city3d;
    const car = c.police.cars[0];
    const dx = c.player.x - c.camera.position.x;
    const dz = c.player.z - c.camera.position.z;
    const dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    const fx = c.player.x + ux * 9 - uz * 2.5;
    const fz = c.player.z + uz * 9 + ux * 2.5;
    const hd = Math.atan2(ux, uz) + Math.PI / 2;
    car.x = fx; car.z = fz; car.heading = hd; car.speed = 0;
    car.mode = 'leave'; car.leaveT = 0; car.officerState = 'out';
    car.mesh.group.position.set(fx, 0, fz);
    car.mesh.group.rotation.y = hd;
    return { glb: !!(car.mesh.wheels && car.mesh.wheels.length === 4),
      cars: c.police.cars.length, at: [Math.round(fx), Math.round(fz)],
      cam: [Math.round(c.camera.position.x), Math.round(c.camera.position.z)] };
  });
  console.log('police', file, JSON.stringify(info));
  await p.waitForTimeout(7000); // 喊話泡泡退場, 燈條照閃
  await p.screenshot({ path: `${out}/${file}`, timeout: 240000 });
}

async function pedShot(p, file) {
  // 路口 (180,36) 中央焗米眼睛斜看東南角號誌桿: 行人號誌面朝路口中心=朝鏡頭
  await gotoSpot(p, { x: 176, z: 32, heading: Math.PI / 4, pitch: 0.1, fp: true });
  const sig = await p.evaluate(() => { const c = window.__city3d;
    return { junctions: c.signalJunctions.length,
      sig: c.signalAt('avenue', 32, 24, c.trafficTime) }; });
  console.log('ped', file, JSON.stringify(sig));
  await p.screenshot({ path: `${out}/${file}`, timeout: 240000 });
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  let errors = 0;
  const p = await openPage(b, { width: 1280, height: 800 });
  const spawn = await p.evaluate(() => { const s = window.__city3d.stats();
    return { tris: s.triangles, draw: s.drawCalls, facadeParts: s.facadeParts,
      facadeLite: s.facadeLite, signBoards: s.signBoards, acFans: s.acFans }; });
  console.log('spawn desktop', JSON.stringify(spawn));
  if (candOnly) {
    for (const s of CLOSE) {
      await gotoSpot(p, s);
      await p.screenshot({ path: `${out}/cand3-close-${s.tag}.png`, timeout: 240000 });
      console.log('cand close', s.tag);
    }
    await pedShot(p, 'cand3-ped.png');
    for (const s of POLICE) {
      await policeShot(p, s, `cand3-police-${s.tag}.png`);
      console.log('cand police', s.tag);
    }
  } else {
    const close = CLOSE[Number(process.env.CLOSE || 0)];
    const police = POLICE[Number(process.env.POLICE || 0)];
    await gotoSpot(p, { x: 214, z: 108, heading: Math.PI / 2, pitch: 0.22, dist: 14.5 });
    await p.screenshot({ path: `${out}/after-secondary-street-desktop.png`, timeout: 240000 });
    console.log('secondary wide desktop');
    await gotoSpot(p, close);
    await p.screenshot({ path: `${out}/after-secondary-closeup-desktop.png`, timeout: 240000 });
    console.log('secondary closeup desktop', JSON.stringify(close));
    await pedShot(p, 'after-ped-signal-desktop.png');
    await policeShot(p, police, 'after-police-closeup-desktop.png');
    await gotoSpot(p, { x: 0, z: 34, heading: 0, pitch: 0.34, dist: 13.5 });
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
    await gotoSpot(m, { x: 214, z: 108, heading: Math.PI / 2, pitch: 0.22, dist: 14.5 });
    await m.screenshot({ path: `${out}/after-secondary-street-390.png`, timeout: 240000 });
    console.log('secondary wide 390');
    await gotoSpot(m, CLOSE[Number(process.env.CLOSE || 0)]);
    await m.screenshot({ path: `${out}/after-secondary-closeup-390.png`, timeout: 240000 });
    console.log('secondary closeup 390');
    await pedShot(m, 'after-ped-signal-390.png');
    await policeShot(m, POLICE[Number(process.env.POLICE || 0)], 'after-police-closeup-390.png');
    errors += m._err || 0;
    await m.close();
  }
  console.log('pageerrors', errors);
  await b.close();
  if (errors) process.exit(1);
})();
