// live 單一真相閘門：city3d/*.js 必須等於 app/src 對應 .ts 的編譯產物
// （npm run build:live）。手改產物或改 TS 沒重編 → 紅。
// 新增 live 模組：在 PAIRS 加一列，並同步 app/package.json 的 build:live。
// 用法：node tools/check-live-sync.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tsc = path.join(root, 'app', 'node_modules', '.bin', 'tsc');

// [TS 來源（repo 相對）, live 產物（repo 相對）]
const PAIRS = [
  ['app/src/systems/economy.ts', 'city3d/economy.js'],
  ['app/src/world/world.ts', 'city3d/world.js'],
  ['app/src/render/props.ts', 'city3d/props.js'],
  ['app/src/systems/social.ts', 'city3d/social.js'],
  ['app/src/render/bubbles.ts', 'city3d/bubbles.js'],
  ['app/src/systems/events.ts', 'city3d/events.js'],
  ['app/src/systems/vertical.ts', 'city3d/vertical.js'],
  ['app/src/systems/police.ts', 'city3d/police.js'],
  ['app/src/systems/traffic.ts', 'city3d/traffic.js'],
  ['app/src/systems/evolution.ts', 'city3d/evolution.js'],
  ['app/src/systems/interiors.ts', 'city3d/interiors.js'],
  ['app/src/systems/shop.ts', 'city3d/shop.js'],
  ['app/src/systems/eatery.ts', 'city3d/eatery.js'],
  ['app/src/systems/temple.ts', 'city3d/temple.js'],
];

let failed = false;
for (const [srcRel, outRel] of PAIRS) {
  const committed = path.join(root, outRel);
  if (!fs.existsSync(committed)) {
    console.error(`FAIL ${outRel} 不存在，先跑 cd app && npm run build:live`);
    failed = true;
    continue;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-sync-'));
  try {
    execFileSync(
      tsc,
      [
        path.join(root, srcRel),
        '--ignoreConfig',
        '--strict',
        '--target',
        'es2022',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--outDir',
        tmp,
        '--declaration',
        'false',
        '--sourceMap',
        'false',
      ],
      { stdio: 'inherit' },
    );
    const fresh = fs.readFileSync(path.join(tmp, path.basename(outRel)), 'utf8');
    const current = fs.readFileSync(committed, 'utf8');
    if (fresh !== current) {
      console.error(
        `FAIL ${outRel} 與 ${srcRel} 不同步：` +
          '跑 cd app && npm run build:live 後一起 commit（勿手改產物）',
      );
      failed = true;
    } else {
      console.log(`OK live sync: ${outRel} == compile(${srcRel})`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
if (failed) process.exit(1);
