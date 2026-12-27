// env2 效能探針: node probe.cjs [base] — spawn 視角 tris 分解 + stats
const { chromium } = require('/home/hatch/workspace/jumi-games-test/node_modules/playwright');
const base = process.argv[2] || 'http://localhost:8791/city3d/index.html';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0, 200)));
  await p.goto(`${base}?hour=10`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.__city3d && window.__city3d.propsState.loaded >= 18 && window.__city3d.stats().carFleet.loaded >= 5,
    null, { timeout: 240000 });
  await p.evaluate(() => { try { window.__city3d.start(); } catch (e) {} });
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => {
    const c = window.__city3d, rows = [];
    c.scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry; if (!g) return;
      const tris = (g.getIndex() ? g.getIndex().count : g.getAttribute('position').count) / 3;
      const n = o.isInstancedMesh ? o.count : 1;
      rows.push({ name: o.name || (o.material && o.material.type) || '?',
        tris: Math.round(tris * n), per: Math.round(tris), n,
        culled: o.frustumCulled, shadow: !!o.castShadow });
    });
    rows.sort((a, b2) => b2.tris - a.tris);
    return { stats: c.stats(), top: rows.slice(0, 28),
      totalSceneTris: rows.reduce((s, r) => s + r.tris, 0), meshes: rows.length };
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
