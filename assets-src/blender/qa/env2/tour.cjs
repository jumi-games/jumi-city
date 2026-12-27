// env2 巡覽 QA: 次要街立面(lite) / 中距停車 LOD / 警車近景, pageerror 必須 0
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
const out = __dirname;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  let errors = 0;
  p.on('pageerror', e => { errors++; console.log('PAGEERROR', e.message.slice(0, 200)); });
  await p.goto(`${base}?hour=10`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.__city3d && window.__city3d.propsState.loaded >= 18
    && window.__city3d.stats().carFleet.loaded >= 5, null, { timeout: 300000 });
  await p.evaluate(() => window.__city3d.start());
  await p.waitForTimeout(2000);
  // 次要街 lite 立面: spawn 東側 200 處街道
  await p.evaluate(() => { const c = window.__city3d;
    c.player.x = 196; c.player.z = 40; c.player.heading = 0; });
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${out}/after-secondary-street-desktop.png`, timeout: 240000 });
  console.log('secondary done');
  // 中距停車 LOD: 找一台 230-300 距離的停車, 站旁邊看
  const lod = await p.evaluate(() => { const c = window.__city3d;
    const car = c.parkedCars.find(v => { const d = Math.hypot(v.x, v.z - 30);
      return d > 230 && d < 300 && !v.drivable; });
    if (car) { c.player.x = car.x; c.player.z = car.z + 9; c.player.heading = Math.PI; c.player.camYaw = 0; }
    return car && { x: Math.round(car.x), z: Math.round(car.z),
      dist: Math.round(Math.hypot(car.x, car.z - 30)) }; });
  console.log('lod car', JSON.stringify(lod));
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${out}/after-parked-lod-desktop.png`, timeout: 240000 });
  // 警車近景
  await p.evaluate(() => { const c = window.__city3d;
    c.player.x = 0; c.player.z = 34; c.addOffense(30); });
  await p.waitForFunction(() => window.__city3d.police.cars.length > 0,
    null, { timeout: 120000 });
  const pol = await p.evaluate(() => { const c = window.__city3d;
    const car = c.police.cars[0];
    c.player.x = car.x; c.player.z = car.z + 9; c.player.heading = Math.PI; c.player.camYaw = 0;
    return { x: Math.round(car.x), z: Math.round(car.z),
      glb: !!(car.mesh.wheels && car.mesh.wheels.length === 4) }; });
  console.log('police', JSON.stringify(pol));
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${out}/after-police-desktop.png`, timeout: 240000 });
  console.log('pageerrors', errors);
  await b.close();
  if (errors) process.exit(1);
})();
