// 經濟系統單一真相閘門：city3d/economy.js 必須等於
// app/src/systems/economy.ts 的編譯產物（npm run build:live）。
// 手改產物或改 TS 沒重編 → 紅。用法：node tools/check-economy-sync.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tsc = path.join(root, 'app', 'node_modules', '.bin', 'tsc');
const committed = path.join(root, 'city3d', 'economy.js');
if (!fs.existsSync(committed)) {
  console.error('FAIL city3d/economy.js 不存在，先跑 cd app && npm run build:live');
  process.exit(1);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'economy-sync-'));
try {
  execFileSync(
    tsc,
    [
      path.join(root, 'app', 'src', 'systems', 'economy.ts'),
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
  const fresh = fs.readFileSync(path.join(tmp, 'economy.js'), 'utf8');
  const current = fs.readFileSync(committed, 'utf8');
  if (fresh !== current) {
    console.error(
      'FAIL city3d/economy.js 與 app/src/systems/economy.ts 不同步：' +
        '跑 cd app && npm run build:live 後一起 commit（勿手改產物）',
    );
    process.exit(1);
  }
  console.log('OK economy sync: city3d/economy.js == compile(app/src/systems/economy.ts)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
