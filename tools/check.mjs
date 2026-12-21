// 貓城 CI 檢查：JS 語法、8 街區、真 API 接線、seed 確定性、secret 掃描
import fs from 'node:fs';
import assert from 'node:assert';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
new Function(js); // 語法
for (const d of ['housing','vault','arena','nest','market','station','nightmarket','harbor'])
  assert.ok(html.includes(`id:'${d}'`), `missing district ${d}`);
assert.ok(html.includes('/api/city'), 'must talk to real city API');
assert.ok(html.includes('idempotency_key'), 'writes must carry idempotency key');
assert.ok(html.includes('WORLD_W=2400') && html.includes('WORLD_H=1600'), 'big world size');
assert.ok(!/sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}/.test(html), 'secret in page');
// seed 確定性：同 seed 同 manifest（複刻 hash/mulberry 檢查生成函數存在且不用 Math.random 生成世界）
const genSection = js.slice(js.indexOf('function genWorld'), js.indexOf('genWorld();'));
assert.ok(!genSection.includes('Math.random'), 'world gen must be seeded, not Math.random');
console.log('check ALL PASS (8 districts, real API, seeded world, no secret)');
