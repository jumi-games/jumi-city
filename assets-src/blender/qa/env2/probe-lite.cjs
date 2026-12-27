// env2-fix 探針: lite/mid 棟數與高度分布 + spawn tris 大戶 + 次要街取景候選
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
    const c = window.__city3d;
    const tiers = { hero: [], mid: [], lite: [], far: [] };
    for (const bd of c.buildings) {
      const d = Math.hypot(bd.x, bd.z - 30);
      if (bd.sy < 4.5) continue;
      tiers[d < 98 ? 'hero' : d < 185 ? 'mid' : d <= 270 ? 'lite' : 'far'].push(bd);
    }
    const sum = arr => ({ n: arr.length,
      avgH: +(arr.reduce((s, x) => s + x.sy, 0) / Math.max(1, arr.length)).toFixed(1),
      floorsCap5: arr.reduce((s, x) => s + Math.min(Math.floor(x.sy / 2.5), 5), 0),
      wide: arr.filter(x => x.sx > 7).length });
    const rows = [];
    c.scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry; if (!g) return;
      const tris = (g.getIndex() ? g.getIndex().count : g.getAttribute('position').count) / 3;
      const n = o.isInstancedMesh ? o.count : 1;
      rows.push({ name: o.name || (o.material && o.material.type) || '?',
        tris: Math.round(tris * n), per: Math.round(tris), n, culled: o.frustumCulled });
    });
    rows.sort((a, b2) => b2.tris - a.tris);
    const s = c.stats();
    return { spawnTris: s.triangles, draw: s.drawCalls,
      facadeLite: s.facadeLite, facadeParts: s.facadeParts, signBoards: s.signBoards,
      hero: sum(tiers.hero), mid: sum(tiers.mid), lite: sum(tiers.lite), far: sum(tiers.far),
      top: rows.slice(0, 16) };
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
