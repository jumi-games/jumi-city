// QA 截圖: node shot.cjs [url] [outdir]  (spawn desktop+390, 夜市/機車排 desktop)
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html?hour=17.5';
const out = process.argv[3] || __dirname;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  for (const vp of [{ width: 1280, height: 800, tag: 'desktop' }, { width: 390, height: 844, tag: '390' }]) {
    const p = await b.newPage({ viewport: vp });
    p.on('pageerror', e => console.log(vp.tag, 'PAGEERROR', e.message.slice(0, 200)));
    await p.goto(base, { waitUntil: 'load', timeout: 60000 });
    await p.waitForFunction(() => window.__city3d && window.__city3d.blenderCatState.loaded === 1
      && window.__city3d.propsState.loaded >= 18, null, { timeout: 120000 });
    await p.evaluate(() => { try { window.__city3d.start(); } catch (e) {} });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}/after2-spawn-${vp.tag}.png`, timeout: 120000 });
    if (vp.tag === 'desktop') {
      const spots = [['night', -96, 261, -Math.PI / 2, Math.PI / 2],
                     ['scooter', -18, -298, -Math.PI / 2, Math.PI / 2]];
      for (const [name, x, z, yaw, heading] of spots) {
        await p.evaluate(([x, z, yaw, heading]) => { const c = window.__city3d;
          c.player.x = x; c.player.z = z; c.player.y = 0; c.player.vy = 0;
          c.player.heading = heading; c.player.camYaw = yaw; c.player.speed = 0; },
          [x, z, yaw, heading]);
        await p.waitForTimeout(2500);
        await p.screenshot({ path: `${out}/after2-${name}-${vp.tag}.png`, timeout: 120000 });
        console.log(vp.tag, name, 'ok');
      }
    }
    const s = await p.evaluate(() => { const c = window.__city3d;
      return { draw: c.stats().drawCalls, tris: c.stats().triangles,
               props: c.propsState.loaded, failed: c.propsState.failed,
               cat: c.blenderCatState.loaded }; });
    console.log(vp.tag, JSON.stringify(s));
    await p.close();
  }
  await b.close();
})();
