/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test. */
/* global require, __dirname */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');
const { buildSmokeEnvironment } = require('./run-playwright-smoke.cjs');

test('smoke uses a distinct report filename while retaining explicit overrides and suite directories', () => {
  const root = path.join(__dirname, '..');
  const source = fs.readFileSync(path.join(root, 'playwright.config.ts'), 'utf8');
  const resolver = source.slice(source.indexOf('const resolveOdhinIndexFilename ='), source.indexOf('const resolveBranchName ='));
  const resolve = vm.runInNewContext(
    ts.transpileModule(`${resolver}\nresolveOdhinIndexFilename;`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } })
      .outputText,
    { resolveOdhinOutputFolder: (env) => env.PLAYWRIGHT_REPORT_FOLDER }
  );
  const env = buildSmokeEnvironment({ CI: 'true' });
  assert.equal(env.PLAYWRIGHT_REPORT_FOLDER, 'functional-output/tests/playwright-smoke/odhin-report');
  assert.equal(env.PLAYWRIGHT_OUTPUT_DIR, 'functional-output/tests/playwright-smoke/test-results');
  assert.equal(env.PLAYWRIGHT_REPORT_INDEX_FILENAME, 'xui-playwright-smoke.html');
  assert.equal(resolve({ PLAYWRIGHT_REPORT_FOLDER: env.PLAYWRIGHT_REPORT_FOLDER }), 'xui-playwright-smoke.html');
  assert.equal(resolve({ PLAYWRIGHT_REPORT_FOLDER: 'playwright-e2e' }), 'xui-playwright-e2e.html');
  assert.equal(resolve(buildSmokeEnvironment({ PLAYWRIGHT_REPORT_INDEX_FILENAME: 'custom.html' })), 'custom.html');
  assert.equal(buildSmokeEnvironment({}).PLAYWRIGHT_REPORT_INDEX_FILENAME, 'xui-playwright-smoke.html');
  const pipeline = fs.readFileSync(path.join(root, 'Jenkinsfile_CNP'), 'utf8');
  assert.equal(
    (
      pipeline.match(
        /reportDir\s*:\s*"functional-output\/tests\/playwright-smoke\/odhin-report\/",\s*reportFiles\s*:\s*'xui-playwright-smoke.html'/g
      ) ?? []
    ).length,
    3
  );
});

test('Accessibility only removes stale smoke artifacts before skipping the browser run', (context) => {
  const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-smoke-'));
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-smoke-results-'));
  context.after(() => fs.rmSync(reportDir, { recursive: true, force: true }));
  context.after(() => fs.rmSync(outputDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(reportDir, 'index.html'), 'existing report');
  fs.writeFileSync(path.join(outputDir, 'trace.zip'), 'existing trace');

  const result = spawnSync(process.execPath, [path.join(__dirname, 'run-playwright-smoke.cjs')], {
    encoding: 'utf8',
    env: {
      PW_SKIP_PREVIEW_SMOKE: 'true',
      CI: 'true',
      PLAYWRIGHT_SMOKE_REPORT_FOLDER: reportDir,
      PLAYWRIGHT_OUTPUT_DIR: outputDir,
    },
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Skipping Playwright smoke/);
  assert.equal(fs.existsSync(reportDir), false);
  assert.equal(fs.existsSync(outputDir), false);
});

test('Demo smoke replaces inherited preview URLs only for the selected target', () => {
  const preview = 'https://xui-webapp-pr-1.preview.platform.hmcts.net';
  const demo = 'https://manage-case.demo.platform.hmcts.net';
  const env = { TEST_URL: preview, EXUI_BASE_URL: preview, MANAGE_CASES_BASE_URL: preview + '/cases' };
  assert.equal(buildSmokeEnvironment(env).TEST_URL, preview);
  const selected = buildSmokeEnvironment({ ...env, PW_PREVIEW_SMOKE_DEMO: 'true' });
  assert.equal(selected.TEST_URL, demo);
  assert.equal(selected.EXUI_BASE_URL, demo);
  assert.equal(selected.MANAGE_CASES_BASE_URL, demo + '/cases');
  assert.equal(selected.TEST_TYPE, 'DEMO');
  assert.equal(selected.TEST_ENV, 'demo');
});
