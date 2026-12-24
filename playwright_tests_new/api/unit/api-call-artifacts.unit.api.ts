import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { TestInfo } from '@playwright/test';
import type { ApiLogEntry } from '@hmcts/playwright-common';

import { __test__ as fixturesTest } from '../fixtures.js';

test.describe.configure({ mode: 'serial' });

const apiEntries: ApiLogEntry[] = [
  {
    id: 'call-1',
    name: 'get case',
    method: 'GET',
    url: 'https://xui.example/api/cases/1234567890123456',
    status: 200,
    ok: true,
    timestamp: '2026-12-24T10:00:00.000Z',
    durationMs: 12,
    request: { headers: { 'X-XSRF-TOKEN': 'synthetic-secret' } },
    response: {},
  },
  {
    id: 'call-2',
    name: 'create task',
    method: 'POST',
    url: 'https://xui.example/api/tasks',
    status: 201,
    ok: true,
    timestamp: '2026-12-24T10:00:01.000Z',
    durationMs: 34,
    request: {},
    response: {},
  },
  {
    id: 'call-3',
    name: 'get hearing',
    method: 'GET',
    url: 'https://xui.example/workallocation/hearings/aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee',
    status: 200,
    ok: true,
    timestamp: '2026-12-24T10:00:02.000Z',
    durationMs: 56,
    request: {},
    response: {},
  },
];

function buildTestInfo(playwrightTestInfo: TestInfo, scope: string) {
  const attachments: string[] = [];
  mkdirSync(playwrightTestInfo.outputPath(scope), { recursive: true });
  const testInfo = {
    attach: async (name: string) => {
      attachments.push(name);
    },
    outputPath: (...segments: string[]) => playwrightTestInfo.outputPath(scope, ...segments),
  } as unknown as TestInfo;

  return { testInfo, attachments };
}

test.describe('API call artifact emission', { tag: '@svc-internal' }, () => {
  test('writes the API inventory for a passing test', async ({}, playwrightTestInfo) => {
    const { testInfo, attachments } = buildTestInfo(playwrightTestInfo, 'inventory-passing');

    await fixturesTest.writeApiCallArtifacts(testInfo, apiEntries, false);

    const inventoryPath = testInfo.outputPath('node-api-calls.json');
    expect(existsSync(inventoryPath)).toBe(true);
    const inventory = await readFile(inventoryPath, 'utf8');
    expect(JSON.parse(inventory)).toEqual([
      { method: 'GET', url: '/api/cases/{id}', status: 200, durationMs: 12 },
      { method: 'POST', url: '/api/tasks', status: 201, durationMs: 34 },
      { method: 'GET', url: '/workallocation/hearings/{id}', status: 200, durationMs: 56 },
    ]);
    expect(inventory).not.toContain('synthetic-secret');
    expect(inventory).not.toContain('1234567890123456');
    expect(inventory).not.toContain('aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee');

    expect(existsSync(testInfo.outputPath('node-api-calls.pretty.txt'))).toBe(false);
    expect(attachments).toEqual([]);
  });

  test('adds diagnostic artifacts only when the outcome needs them', async ({}, playwrightTestInfo) => {
    const { testInfo, attachments } = buildTestInfo(playwrightTestInfo, 'inventory-diagnosed');

    await fixturesTest.writeApiCallArtifacts(testInfo, apiEntries, true);

    expect(existsSync(testInfo.outputPath('node-api-calls.json'))).toBe(true);
    expect(existsSync(testInfo.outputPath('node-api-calls.pretty.txt'))).toBe(true);
    expect(attachments).toEqual(['node-api-calls.json', 'node-api-calls.pretty.txt']);
  });

  test('writes nothing when no API calls were recorded', async ({}, playwrightTestInfo) => {
    const { testInfo, attachments } = buildTestInfo(playwrightTestInfo, 'inventory-empty');

    await fixturesTest.writeApiCallArtifacts(testInfo, [], true);

    expect(existsSync(testInfo.outputPath('node-api-calls.json'))).toBe(false);
    expect(attachments).toEqual([]);
  });
});
