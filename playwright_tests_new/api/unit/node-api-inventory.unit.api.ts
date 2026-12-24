import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { enhanceGeneratedReport } = require('../../common/reporters/odhin-report-enhancer.cjs');
const { enhanceDashboardHtml } = require('../../common/reporters/odhin-report-enhancer.cjs');
const OdhinAdaptiveReporter = require('../../common/reporters/odhin-adaptive.reporter.cjs');

test('adds the endpoint link when Odhín emits an HTML fragment without a body', { tag: '@svc-internal' }, () => {
  const html = enhanceDashboardHtml('<div class="tab"></div>', [], [], [], 'perfetto', [], {
    endpoints: [{ endpoint: 'GET /external/config/ui', hits: 1, href: './api-calls/safe.json' }],
    logFiles: 1,
  });
  expect(html).toContain('Tested Node API endpoints');
  expect(html).toContain('href="./api-calls/safe.json"');
});

test(
  'report links to separate sanitised JSON for a passing and failed API call',
  { tag: '@svc-internal' },
  async ({}, testInfo) => {
    const report = testInfo.outputPath('api-report');
    const results = testInfo.outputPath('custom-results');
    const attempt = join(results, 'passing-api-test');
    mkdirSync(report, { recursive: true });
    mkdirSync(attempt, { recursive: true });
    const nested = join(attempt, 'unit-test-fixture');
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(report, 'xui-playwright-api.html'), '<html><body><div class="tab"></div></body></html>');
    writeFileSync(
      join(attempt, 'node-api-calls.json'),
      JSON.stringify([
        { method: 'GET', url: 'https://aat.example/api/cases/AB123456?token=secret', status: 200, durationMs: 42 },
        {
          method: 'GET',
          url: 'https://aat.example/workallocation/hearings/aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee',
          status: 200,
          durationMs: 17,
        },
        {
          method: 'GET',
          url: 'https://aat.example/api/users/person%40example.invalid?name=secret',
          status: 401,
          request: { headers: { 'X-XSRF-TOKEN': 'synthetic-secret' } },
        },
      ])
    );
    writeFileSync(join(nested, 'node-api-calls.json'), JSON.stringify([{ method: 'POST', url: '/fake/nested', status: 200 }]));

    const reporter = new OdhinAdaptiveReporter({ outputFolder: report, profile: false, createInnerReporter: () => ({}) });
    await reporter.onBegin({ rootDir: testInfo.outputDir, projects: [{ name: 'node-api', outputDir: results }] }, {});
    await reporter.onEnd({ status: 'passed' });

    const html = readFileSync(join(report, 'xui-playwright-api.html'), 'utf8');
    expect(html).toContain('Tested Node API endpoints');
    expect(html).toContain('GET /api/cases/{id}');
    expect(html).toContain('GET /workallocation/hearings/{id}');
    expect(html).toContain('View calls');
    expect(html).toContain('>1</td>');
    expect(html).not.toContain('durationMs');
    expect(html).not.toContain('X-XSRF-TOKEN');
    expect(html).not.toContain('AB123456');
    expect(html).not.toContain('aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee');
    expect(html).not.toContain('secret');
    expect(html).not.toContain('/fake/nested');

    const files = readdirSync(join(report, 'api-calls'));
    expect(files).toHaveLength(3);
    for (const file of files) {
      const href = `./api-calls/${file}`;
      expect(html).toContain(`href="${href}"`);
      const details = readFileSync(join(report, 'api-calls', file), 'utf8');
      expect(details).not.toMatch(
        /X-XSRF-TOKEN|synthetic-secret|AB123456|person%40|name=secret|aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee/
      );
      expect(JSON.parse(details).calls).toHaveLength(1);
    }

    const emptyResults = testInfo.outputPath('empty-results');
    mkdirSync(emptyResults, { recursive: true });
    enhanceGeneratedReport(report, [], [], emptyResults);
    expect(readdirSync(join(report, 'api-calls'))).toEqual([]);
    expect(readFileSync(join(report, 'xui-playwright-api.html'), 'utf8')).not.toContain('Tested Node API endpoints');
  }
);
