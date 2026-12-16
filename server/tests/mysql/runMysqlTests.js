import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(serverDir, '.env') });

const origUrl = (process.env.DATABASE_URL || '').trim();
const testUrl = (process.env.TEST_DATABASE_URL || '').trim();

if (!testUrl) {
  console.error('[mysql-test-runner] ABORT: TEST_DATABASE_URL is not configured in server/.env');
  process.exit(1);
}

const origDbName = origUrl ? new URL(origUrl).pathname.replace(/^\//, '') : '';
const testParsed = new URL(testUrl);
const testDbName = testParsed.pathname.replace(/^\//, '');
const testUser = decodeURIComponent(testParsed.username || '');

if (testDbName !== 'ca_firm_workspace_test' || testDbName === origDbName) {
  console.error(
    `[mysql-test-runner] ABORT: TEST_DATABASE_URL must target ca_firm_workspace_test (got "${testDbName}") and must differ from DATABASE_URL`
  );
  process.exit(1);
}

if (testUser !== 'ca_test_user') {
  console.error(`[mysql-test-runner] ABORT: Expected MySQL user "ca_test_user", got "${testUser}"`);
  process.exit(1);
}

const vitestBin = path.join(serverDir, 'node_modules', 'vitest', 'vitest.mjs');
const extraArgs = process.argv.slice(2);

const result = spawnSync(
  process.execPath,
  [vitestBin, 'run', '--config', 'vitest.mysql.config.js', ...extraArgs],
  {
    cwd: serverDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
    },
  }
);

process.exit(result.status ?? 1);
