// env2 親玩 QA: 390 黃昏 spawn -> 移動 -> 駕駛 -> 警車追逐, pageerror 必須 0
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
const out = __dirname;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  let errors = 0;
  p.on('pageerror', e => { errors++; console.log('PAGEERROR', e.message.slice(0, 200)); });
  await p.goto(`${base}?hour=17.5`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.__city3d && window.__city3d.propsState.loaded >= 18
    && window.__city3d.stats().carFleet.loaded >= 5, null, { timeout: 300000 });
  await p.evaluate(() => window.__city3d.start());
  await p.waitForTimeout(2500);
  const s0 = await p.evaluate(() => ({ ...window.__city3d.stats(),
    px: window.__city3d.player.x, pz: window.__city3d.player.z }));
  console.log('spawn', JSON.stringify({ draw: s0.drawCalls, tris: s0.triangles,
    carFleet: s0.carFleet, signBoards: s0.signBoards, facadeParts: s0.facadeParts }));
  await p.screenshot({ path: `${out}/after-play-spawn-390.png`, timeout: 240000 });
  // 移動: 搖桿推滿往前
  await p.evaluate(() => { const j = window.__city3d.joystick;
    j.active = true; j.x = 0; j.y = -1; j.mag = 1; j.running = true; });
  await p.waitForTimeout(6000);
  const s1 = await p.evaluate(() => { const c = window.__city3d;
    c.joystick.active = false; c.joystick.mag = 0;
    return { px: c.player.x, pz: c.player.z }; });
  console.log('moved', JSON.stringify(s1), 'dist',
    Math.hypot(s1.px - s0.px, s1.pz - s0.pz).toFixed(1));
  await p.screenshot({ path: `${out}/after-play-walk-390.png`, timeout: 240000 });
  // 駕駛: 上最近的真車, 油門
  const drive = await p.evaluate(() => { const c = window.__city3d;
    let best = null, bd = 1e9;
    for (const v of c.cars) { const d = Math.hypot(v.x - c.player.x, v.z - c.player.z);
      if (d < bd) { bd = d; best = v; } }
    c.enterVehicle(best);
    return { x: best.x, z: best.z, heading: best.heading }; });
  await p.evaluate(() => { const j = window.__city3d.joystick;
    j.active = true; j.x = 0; j.y = -1; j.mag = 1; j.running = true; });
  await p.waitForTimeout(7000);
  const s2 = await p.evaluate(() => { const c = window.__city3d;
    c.joystick.active = false; c.joystick.mag = 0;
    const v = c.player.vehicle;
    return { x: v && v.x, z: v && v.z, speed: v && v.speed }; });
  console.log('drove', JSON.stringify(drive), '->', JSON.stringify(s2));
  await p.screenshot({ path: `${out}/after-play-drive-390.png`, timeout: 240000 });
  // 警車: 通緝拉滿, 等警車生成並接近, 截圖看真車形
  await p.evaluate(() => window.__city3d.addOffense(30));
  await p.waitForFunction(() => window.__city3d.police.cars.length > 0,
    null, { timeout: 120000 });
  await p.waitForTimeout(9000);
  const s3 = await p.evaluate(() => { const c = window.__city3d;
    const car = c.police.cars[0];
    return { cars: c.police.cars.length, wanted: c.stats().wanted,
      dist: car && Math.round(Math.hypot(car.x - c.player.x, car.z - c.player.z)),
      glb: !!(car && car.mesh.wheels && car.mesh.wheels.length === 4),
      roadblock: !!c.police.roadblock }; });
  console.log('police', JSON.stringify(s3));
  await p.screenshot({ path: `${out}/after-play-police-390.png`, timeout: 240000 });
  console.log('pageerrors', errors);
  await b.close();
  if (errors) process.exit(1);
})();
