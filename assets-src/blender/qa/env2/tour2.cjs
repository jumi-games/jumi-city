// env2-fix 巡覽 QA: 次要街(lite 上層浮雕/真字招牌) desktop+390 無遮擋 +
// 遊戲內近距離警車(警察 POLICE 字+紅藍燈條可辨) desktop+390, pageerror 必須 0
// 用法: node tour2.cjs [base] [cand]  cand=1 只拍次要街候選點挑景
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
const candOnly = process.argv[3] === 'cand';
const out = __dirname;

// 次要街候選: lite 環帶 (距 spawn 185-270) 街道上, 朝 spawn 反方向看
// 立面面朝 spawn, 所以站在建築與 spawn 之間往外看才看得到浮雕面。
// heading: 移動/視線方向 (sin,cos); camYaw=heading+PI 鏡頭在貓後。
const SPOTS = [
  { tag: 'a', x: 196, z: 40, heading: 0 },          // env2 原點 (右側曾被樹冠遮)
  { tag: 'b', x: 210, z: 30, heading: Math.PI / 2 }, // 東側往東看
  { tag: 'c', x: -205, z: 30, heading: -Math.PI / 2 }, // 西側往西看
  { tag: 'd', x: 30, z: 235, heading: 0 },           // 南側往南看
  { tag: 'e', x: -150, z: 185, heading: -Math.PI / 4 },
  { tag: 'f', x: 184, z: 40, heading: 0 },           // a 西移避樹冠
  { tag: 'g', x: 196, z: 58, heading: 0 },           // a 南移進次要街
  { tag: 'h', x: 150, z: 205, heading: 0 },          // 東南 lite 往南看立面
  { tag: 'i', x: 190, z: 58, heading: 0 },           // g 西移, 樹冠出框
];

async function openPage(b, vp) {
  const p = await b.newPage({ viewport: vp });
  p.on('pageerror', e => { console.log('PAGEERROR', e.message.slice(0, 200)); p._err = (p._err || 0) + 1; });
  await p.goto(`${base}?hour=10`, { waitUntil: 'domcontentloaded', timeout: 60000 });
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
    c.player.camPitch = 0.18; c.player.camDistCur = 13.5;
    c.joystick.active = false; c.joystick.mag = 0;
  }, s);
  await p.waitForTimeout(4500);
}

async function policeShot(p, tag) {
  // 通緝召警車, 再把警車擺到玩家正前方側面 (profile: 警察字在車側),
  // interval 凍結位置/朝向避免追逐移動糊掉取景; 燈條照常閃爍。
  // 大道開闊處取景 (spawn 有地標擋鏡頭): 玩家朝 +z, 警車前方偏右側面
  await p.evaluate(() => { const c = window.__city3d;
    c.player.x = 184; c.player.z = 34; c.player.y = 0;
    c.player.heading = 0; c.player.camYaw = Math.PI; c.player.camPitch = 0.22;
    c.player.camDistCur = 13.5; c.addOffense(30); });
  await p.waitForFunction(() => window.__city3d.police.cars.length > 0,
    null, { timeout: 120000 });
  const info = await p.evaluate(() => { const c = window.__city3d;
    const car = c.police.cars[0];
    // 同步擺車 (SwiftShader 幀時長, interval 會餓死): 視線向量前方 8.5m 偏右,
    // 側面對鏡頭; mode=leave+officerState=out 讓車停住等警員走回 (警員在遠處)
    const dx = c.player.x - c.camera.position.x;
    const dz = c.player.z - c.camera.position.z;
    const dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    const fx = c.player.x + ux * 8.5 - uz * 2;
    const fz = c.player.z + uz * 8.5 + ux * 2;
    const hd = Math.atan2(ux, uz) + Math.PI / 2;
    car.x = fx; car.z = fz; car.heading = hd; car.speed = 0;
    car.mode = 'leave'; car.leaveT = 0; car.officerState = 'out';
    car.mesh.group.position.set(fx, 0, fz);
    car.mesh.group.rotation.y = hd;
    return { glb: !!(car.mesh.wheels && car.mesh.wheels.length === 4),
      cars: c.police.cars.length, at: [Math.round(fx), Math.round(fz)] };
  });
  console.log('police', tag, JSON.stringify(info));
  await p.waitForTimeout(6000);
  const proj = await p.evaluate(() => { const c = window.__city3d;
    const car = c.police.cars[0]; if (!car) return { none: true };
    const v = new c.THREE.Vector3(car.x, 1.2, car.z).project(c.camera);
    return { car: [Math.round(car.x), Math.round(car.z)],
      mesh: [Math.round(car.mesh.group.position.x), Math.round(car.mesh.group.position.z)],
      cam: [Math.round(c.camera.position.x), Math.round(c.camera.position.z)],
      ndc: [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)],
      mode: car.mode, wanted: c.stats().wanted };
  });
  console.log('police-proj', tag, JSON.stringify(proj));
  await p.screenshot({ path: `${out}/after-police-closeup-${tag}.png`, timeout: 240000 });
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  let errors = 0;
  const p = await openPage(b, { width: 1280, height: 800 });
  if (candOnly) {
    const only = (process.env.CAND || '').split(',').filter(Boolean);
    for (const s of SPOTS.filter(s2 => !only.length || only.includes(s2.tag))) {
      await gotoSpot(p, s);
      await p.screenshot({ path: `${out}/cand-secondary-${s.tag}.png`, timeout: 240000 });
      console.log('cand', s.tag, s.x, s.z);
    }
  } else {
    const spot = SPOTS[Number(process.env.SPOT || 1)];
    await gotoSpot(p, spot);
    await p.screenshot({ path: `${out}/after-secondary-street-desktop.png`, timeout: 240000 });
    console.log('secondary desktop', JSON.stringify(spot));
    if (process.env.ONLY !== 'secondary') await policeShot(p, 'desktop');
  }
  errors += p._err || 0;
  await p.close();
  if (!candOnly) {
    const m = await openPage(b, { width: 390, height: 844 });
    const spot = SPOTS[Number(process.env.SPOT || 1)];
    await gotoSpot(m, spot);
    await m.screenshot({ path: `${out}/after-secondary-street-390.png`, timeout: 240000 });
    console.log('secondary 390 done');
    if (process.env.ONLY !== 'secondary') await policeShot(m, '390');
    errors += m._err || 0;
    await m.close();
  }
  console.log('pageerrors', errors);
  await b.close();
  if (errors) process.exit(1);
})();
