import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseEnv } from 'node:util';
import { test } from '@playwright/test';

const template = path.resolve('playwright_tests_new/.env.example');
const wrapper = path.resolve('scripts/populate-playwright-env-from-keyvault.sh');

function refresh(root: string, missing = '') {
  fs.mkdirSync(root, { recursive: true });
  fs.symlinkSync(path.resolve('scripts'), path.join(root, 'scripts'), 'dir');
  fs.mkdirSync(path.join(root, 'playwright_tests_new'));
  fs.copyFileSync(template, path.join(root, 'playwright_tests_new/.env.example'));
  fs.writeFileSync(
    path.join(root, 'az'),
    `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('list')) {
  console.log(JSON.stringify([{ id: 'tagged-test-id', tags: { e2e: 'S2S_SECRET' } }]));
} else if (args.includes('--id')) {
  console.log(JSON.stringify('tagged#secret'));
} else {
  const secret = args[args.indexOf('--name') + 1];
  if (secret === process.env.MISSING_SETTING) process.exit(1);
  console.log(JSON.stringify(secret === 'e2e-wa-solicitor-password' ? "pass'word#suffix" : 'synthetic-value'));
}
`,
    { mode: 0o700 }
  );
  const output = path.join(root, '.env.aat');
  fs.writeFileSync(output, 'EXISTING=keep-this');
  const result = spawnSync('bash', [wrapper, 'aat', output], {
    cwd: root,
    env: { ...process.env, PATH: root + path.delimiter + process.env.PATH, MISSING_SETTING: missing || '' },
    encoding: 'utf8',
  });
  return { result, content: fs.readFileSync(output, 'utf8') };
}

test('round-trips special characters in tagged and named settings', { tag: '@svc-internal' }, ({ request }, testInfo) => {
  void request;
  const { result, content } = refresh(testInfo.outputPath('mock-vault'));
  assert.equal(result.status, 0, result.stderr);
  const parsed = parseEnv(content);
  assert.equal(parsed.TEST_ENV, 'aat');
  assert.equal(parsed.S2S_SECRET, 'tagged#secret');
  assert.equal(parsed.WA_SOLICITOR_PASSWORD, "pass'word#suffix");
  assert.doesNotMatch(result.stdout + result.stderr, /tagged#secret|word#suffix/);
});

test(
  'leaves the existing configuration intact if a required secret is unavailable',
  { tag: '@svc-internal' },
  ({ request }, testInfo) => {
    void request;
    const { result, content } = refresh(testInfo.outputPath('mock-vault'), 'e2e-wa-solicitor-password');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Missing required Playwright settings: WA_SOLICITOR_PASSWORD/);
    assert.equal(content, 'EXISTING=keep-this');
  }
);
