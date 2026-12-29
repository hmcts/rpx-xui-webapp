import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const { buildSummary, writeBuildSummary } = require('../../common/analytics/buildSummary.cjs') as {
  buildSummary: (input: object) => Record<string, unknown>;
  writeBuildSummary: (input: object) => { file: string; summary: Record<string, unknown> };
};

const sha = 'a'.repeat(40);

test.describe('build-summary.json', () => {
  test('follows the producer contract and lists suites that did not run', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-'));
    const summary = buildSummary({
      cwd,
      env: {
        JOB_NAME: 'HMCTS_j_to_z/rpx-xui-webapp/PR-1',
        BUILD_NUMBER: '3',
        GIT_COMMIT: sha,
        BRANCH_NAME: 'PR-1',
        PREVIEW_URL: 'https://x.preview.platform.hmcts.net/',
        PREVIEW_READY_AFTER_SECONDS: '94',
        PREVIEW_READINESS_ATTEMPTS: '7',
      },
      stages: [
        { name: 'Build', result: 'success' },
        { name: 'bad<name>', result: 'SUCCESS' },
      ],
      suites: [
        { suite: 'e2e', evidence: 'out/e2e/ci-evidence/playwright.json' },
        { suite: 'e2e', evidence: 'dup.json' },
        { suite: 'x', evidence: '../escape.json' },
      ],
    });
    expect(summary).toEqual({
      schema: 'xui-ci-build-summary/v1',
      job: 'HMCTS_j_to_z/rpx-xui-webapp/PR-1',
      build_number: 3,
      commit_sha: sha,
      lane: 'pr',
      stages: [{ name: 'Build', result: 'SUCCESS' }],
      expected_suites: [{ suite: 'e2e', evidence: 'out/e2e/ci-evidence/playwright.json', evidence_present: false }],
      preview: { url: 'https://x.preview.platform.hmcts.net/', ready_after_seconds: 94, readiness_attempts: 7 },
    });
  });

  test('never copies unlisted environment values such as secrets', () => {
    const summary = JSON.stringify(
      buildSummary({
        env: {
          BUILD_NUMBER: '1',
          IDAM_PASSWORD: 'hunter2',
          TOKEN: 'abc',
          GIT_COMMIT: 'not-a-sha',
          PREVIEW_URL: 'https://user:pw@h.example/',
        },
      })
    );
    expect(summary).not.toMatch(/hunter2|abc|user:pw|not-a-sha/);
  });

  test('lane is nightly for nightly jobs and master otherwise', () => {
    expect(buildSummary({ env: { JOB_NAME: 'HMCTS_j_to_z/rpx-xui-webapp/nightly' } }).lane).toBe('nightly');
    expect(buildSummary({ env: { BRANCH_NAME: 'master' } }).lane).toBe('master');
  });

  test('writes the file and marks evidence that exists', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-'));
    fs.writeFileSync(path.join(cwd, 'playwright.json'), '{}');
    const { file, summary } = writeBuildSummary({ cwd, env: {}, suites: [{ suite: 'api', evidence: 'playwright.json' }] });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(summary);
    expect((summary.expected_suites as Array<{ evidence_present: boolean }>)[0].evidence_present).toBe(true);
  });
});
