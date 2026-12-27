// 環境去盒子化 QA: node shot.cjs <prefix> [base]
// spawn 視角(不移動) 390+桌面 × hour 10 / 17.5, 附 drawCalls/tris/fps 探針
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const prefix = process.argv[2] || 'before';
const base = process.argv[3] || 'http://localhost:8791/city3d/index.html';
const out = __dirname;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  for (const hour of [10, 17.5]) {
    for (const vp of [{ width: 1280, height: 800, tag: 'desktop' }, { width: 390, height: 844, tag: '390' }]) {
      const p = await b.newPage({ viewport: vp });
      p.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0, 200)));
      await p.goto(`${base}?hour=${hour}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.waitForFunction(() => window.__city3d && window.__city3d.propsState.loaded >= 18 && window.__city3d.stats().carFleet.loaded >= 5,
        null, { timeout: 240000 });
      await p.evaluate(() => { try { window.__city3d.start(); } catch (e) {} });
      await p.waitForTimeout(2500);
      const s = await p.evaluate(() => { const c = window.__city3d;
        return { draw: c.stats().drawCalls, tris: c.stats().triangles,
                 props: c.propsState.loaded, failed: c.propsState.failed }; });
      await p.screenshot({ path: `${out}/${prefix}-spawn-h${hour}-${vp.tag}.png`, timeout: 240000 });
      console.log(prefix, 'h' + hour, vp.tag, JSON.stringify(s));
      await p.close();
    }
  }
  await b.close();
})();
