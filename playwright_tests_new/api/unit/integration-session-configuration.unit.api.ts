import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, type FullConfig } from '@playwright/test';
import { test } from '../utils/legacy-session-test.js';

import {
  INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV,
  validateIntegrationSessionConfiguration,
} from '../../common/integrationSessionConfiguration.js';
import globalSetup, {
  resolveTagFiltersExport,
  validateIntegrationSpecTagCatalogue,
} from '../../common/playwright.global.setup.js';

test.describe('integration session configuration', { tag: '@svc-internal' }, () => {
  test('resolves tag filters from ESM and CommonJS namespace shapes', () => {
    const resolveTagFilters = () => ({ includeTags: [] });

    expect(resolveTagFiltersExport({ resolveTagFilters })).toBe(resolveTagFilters);
    expect(resolveTagFiltersExport({ default: { resolveTagFilters } })).toBe(resolveTagFilters);
    expect(() => resolveTagFiltersExport({ default: {} })).toThrow('playwright-config-utils does not export resolveTagFilters');
  });

  test('validates declared identities without creating session files', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-session-config-'));
    const previousCwd = process.cwd();

    try {
      process.chdir(tempDir);
      validateIntegrationSessionConfiguration([
        {
          userIdentifier: 'CONFIGURED_USER',
          email: 'configured@example.test',
          password: 'not-used',
        },
      ]);

      expect(fs.existsSync(path.join(tempDir, '.sessions'))).toBe(false);
    } finally {
      process.chdir(previousCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('fails fast when a declared identity has no credential mapping', () => {
    expect(() => validateIntegrationSessionConfiguration(['UNMAPPED_INTEGRATION_USER'])).toThrow(
      'User "UNMAPPED_INTEGRATION_USER" not found'
    );
  });

  test('writes the completion marker only after every identity validates', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-session-config-marker-'));
    const completeFile = path.join(tempDir, 'complete');
    const env = { [INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV]: completeFile } as NodeJS.ProcessEnv;

    try {
      fs.writeFileSync(completeFile, 'stale\n');
      expect(() => validateIntegrationSessionConfiguration(['UNMAPPED_INTEGRATION_USER'], env)).toThrow();
      expect(fs.existsSync(completeFile)).toBe(false);

      validateIntegrationSessionConfiguration([], env);
      expect(fs.readFileSync(completeFile, 'utf8')).toBe('complete\n');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('does not apply integration validation to the shared nightly E2E config', async () => {
    await expect(
      globalSetup({ projects: [{ testDir: '/workspace/playwright_tests_new/E2E' }] } as FullConfig)
    ).resolves.toBeUndefined();
  });

  test('rejects integration feature tags declared by specs but absent from the tag catalogue', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-spec-tags-'));
    const specFile = path.join(tempDir, 'uncatalogued.spec.ts');

    try {
      fs.writeFileSync(specFile, "test.describe('feature', { tag: ['@integration', '@integration-uncatalogued'] }, () => {});\n");

      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /@integration-uncatalogued.*uncatalogued\.spec\.ts/
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('clears a stale completion marker before catalogue validation fails', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-stale-marker-'));
    const integrationDir = path.join(tempDir, 'playwright_tests_new', 'integration');
    const completeFile = path.join(tempDir, 'session-configuration.complete');
    const tagConfig = path.join(tempDir, 'tag-filter.json');
    const previousCompleteFile = process.env[INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV];
    const previousTagConfig = process.env.INTEGRATION_PW_TAG_FILTER_CONFIG;
    const previousAllowEmptySelection = process.env.PLAYWRIGHT_ALLOW_EMPTY_TAG_SELECTION;

    try {
      fs.mkdirSync(integrationDir, { recursive: true });
      fs.writeFileSync(
        path.join(integrationDir, 'uncatalogued.spec.ts'),
        "test.describe('feature', { tag: ['@integration', '@integration-uncatalogued'] }, () => {});\n"
      );
      fs.writeFileSync(tagConfig, JSON.stringify({ availableTags: ['@integration'], excludedTags: [] }));
      fs.writeFileSync(completeFile, 'stale\n');
      process.env[INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV] = completeFile;
      process.env.INTEGRATION_PW_TAG_FILTER_CONFIG = tagConfig;
      process.env.PLAYWRIGHT_ALLOW_EMPTY_TAG_SELECTION = 'true';

      await expect(globalSetup({ projects: [{ testDir: integrationDir }] } as FullConfig)).rejects.toThrow(
        'Integration spec tag catalogue validation failed'
      );
      expect(fs.existsSync(completeFile)).toBe(false);
    } finally {
      if (previousCompleteFile === undefined) delete process.env[INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV];
      else process.env[INTEGRATION_SESSION_CONFIGURATION_COMPLETE_FILE_ENV] = previousCompleteFile;
      if (previousTagConfig === undefined) delete process.env.INTEGRATION_PW_TAG_FILTER_CONFIG;
      else process.env.INTEGRATION_PW_TAG_FILTER_CONFIG = previousTagConfig;
      if (previousAllowEmptySelection === undefined) delete process.env.PLAYWRIGHT_ALLOW_EMPTY_TAG_SELECTION;
      else process.env.PLAYWRIGHT_ALLOW_EMPTY_TAG_SELECTION = previousAllowEmptySelection;
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('validates only specs selected by the effective Playwright project patterns', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-selected-spec-tags-'));
    const testDir = path.join(tempDir, 'test');

    try {
      fs.mkdirSync(testDir, { recursive: true });
      fs.writeFileSync(
        path.join(testDir, 'selected.spec.ts'),
        "test.describe('feature', { tag: ['@integration', '@integration-selected'] }, () => {});\n"
      );
      fs.writeFileSync(
        path.join(testDir, 'ignored.spec.ts'),
        "test.describe('feature', { tag: ['@integration', '@integration-uncatalogued'] }, () => {});\n"
      );

      expect(() =>
        validateIntegrationSpecTagCatalogue(
          [
            {
              testDir: tempDir,
              testMatch: [/selected\.spec\.ts$/],
              testIgnore: [/ignored\.spec\.ts$/],
            },
          ],
          ['@integration', '@integration-selected'],
          'tag-filter.json'
        )
      ).not.toThrow();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('uses the same string glob semantics as the configured integration project', () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-session-config-string-glob-'));
    const selectedDir = path.join(testDir, 'test', 'selected');
    const ignoredDir = path.join(testDir, 'test', 'ignored');
    fs.mkdirSync(selectedDir, { recursive: true });
    fs.mkdirSync(ignoredDir, { recursive: true });
    fs.writeFileSync(
      path.join(selectedDir, 'selected.spec.ts'),
      "test.describe('selected', { tag: ['@integration', '@integration-selected'] }, () => {});"
    );
    fs.writeFileSync(
      path.join(ignoredDir, 'ignored.spec.ts'),
      "test.describe('ignored', { tag: ['@integration', '@integration-not-catalogued'] }, () => {});"
    );

    expect(() =>
      validateIntegrationSpecTagCatalogue(
        [
          {
            testDir,
            testMatch: '**/test/**/*.spec.ts',
            testIgnore: '**/test/ignored/**',
          },
        ],
        ['@integration-selected'],
        'tag-filter.json'
      )
    ).not.toThrow();
  });

  test('rejects an integration spec without a static feature tag', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-untagged-spec-'));
    const specFile = path.join(tempDir, 'untagged.spec.ts');

    try {
      fs.writeFileSync(specFile, "test.describe('feature', () => {});\n");

      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /without a static @integration-\* feature tag.*untagged\.spec\.ts/
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('rejects an integration spec without the base suite tag', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-missing-suite-tag-'));
    const specFile = path.join(tempDir, 'missing-suite-tag.spec.ts');

    try {
      fs.writeFileSync(specFile, "test.describe('feature', { tag: '@integration-feature' }, () => {});\n");

      expect(() =>
        validateIntegrationSpecTagCatalogue([tempDir], ['@integration', '@integration-feature'], 'tag-filter.json')
      ).toThrow(/without a static @integration suite tag.*missing-suite-tag\.spec\.ts/);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('rejects tag identifiers and spreads that cannot be validated statically', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-dynamic-spec-tags-'));
    const specFile = path.join(tempDir, 'dynamic.spec.ts');

    try {
      fs.writeFileSync(
        specFile,
        "const tags = ['@integration', '@integration-hidden'];\ntest.describe('feature', { tag: tags }, () => {});\n"
      );
      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /tag must be a static string or string array.*dynamic\.spec\.ts:2/
      );

      fs.writeFileSync(
        specFile,
        "const tag = ['@integration', '@integration-hidden'];\ntest.describe('feature', { tag }, () => {});\n"
      );
      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /tag must be a static string or string array.*dynamic\.spec\.ts:2/
      );

      fs.writeFileSync(
        specFile,
        "const metadata = { tag: ['@integration', '@integration-hidden'] };\ntest.describe('feature', { ...metadata }, () => {});\n"
      );
      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /tag must be a static string or string array.*dynamic\.spec\.ts:2/
      );

      fs.writeFileSync(
        specFile,
        "const metadata = { tag: ['@integration', '@integration-hidden'] };\ntest.describe('feature', metadata, () => {});\n"
      );
      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /tag must be a static string or string array.*dynamic\.spec\.ts:2/
      );

      fs.writeFileSync(
        specFile,
        "const extraTags = ['@integration-hidden'];\ntest.describe('feature', { tag: ['@integration', ...extraTags] }, () => {});\n"
      );
      expect(() => validateIntegrationSpecTagCatalogue([tempDir], ['@integration'], 'tag-filter.json')).toThrow(
        /tag must be a static string or string array.*dynamic\.spec\.ts:2/
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('does not treat test.step options as test declaration metadata', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-step-options-'));
    const specFile = path.join(tempDir, 'step.spec.ts');

    try {
      fs.writeFileSync(
        specFile,
        "test('feature', { tag: ['@integration', '@integration-step'] }, async () => test.step('step', async () => {}, { box: true }));\n"
      );
      expect(() =>
        validateIntegrationSpecTagCatalogue([tempDir], ['@integration', '@integration-step'], 'tag-filter.json')
      ).not.toThrow();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('rejects an unselected catalogued feature tag without a session mapping', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-spec-mapping-'));
    const integrationDir = path.join(tempDir, 'playwright_tests_new', 'integration');
    const tagConfig = path.join(tempDir, 'tag-filter.json');
    const previousIncludeTags = process.env.INTEGRATION_PW_INCLUDE_TAGS;
    const previousTagConfig = process.env.INTEGRATION_PW_TAG_FILTER_CONFIG;

    try {
      fs.mkdirSync(integrationDir, { recursive: true });
      fs.writeFileSync(
        path.join(integrationDir, 'mapped.spec.ts'),
        "test.describe('feature', { tag: ['@integration', '@integration-search-case'] }, () => {});\n"
      );
      fs.writeFileSync(
        tagConfig,
        JSON.stringify({
          availableTags: ['@integration', '@integration-search-case', '@integration-unmapped'],
          excludedTags: [],
        })
      );
      process.env.INTEGRATION_PW_INCLUDE_TAGS = '@integration-search-case';
      process.env.INTEGRATION_PW_TAG_FILTER_CONFIG = tagConfig;

      await expect(globalSetup({ projects: [{ testDir: integrationDir }] } as FullConfig)).rejects.toThrow(
        'Integration session mappings missing for: @integration-unmapped'
      );
    } finally {
      if (previousIncludeTags === undefined) delete process.env.INTEGRATION_PW_INCLUDE_TAGS;
      else process.env.INTEGRATION_PW_INCLUDE_TAGS = previousIncludeTags;
      if (previousTagConfig === undefined) delete process.env.INTEGRATION_PW_TAG_FILTER_CONFIG;
      else process.env.INTEGRATION_PW_TAG_FILTER_CONFIG = previousTagConfig;
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('accepts a fully mocked authenticated integration tag without a session identity', async () => {
    const previousIncludeTags = process.env.INTEGRATION_PW_INCLUDE_TAGS;

    try {
      process.env.INTEGRATION_PW_INCLUDE_TAGS = '@integration-platform-services';

      await expect(
        globalSetup({ projects: [{ testDir: path.resolve('playwright_tests_new/integration') }] } as FullConfig)
      ).resolves.toBeUndefined();
    } finally {
      if (previousIncludeTags === undefined) delete process.env.INTEGRATION_PW_INCLUDE_TAGS;
      else process.env.INTEGRATION_PW_INCLUDE_TAGS = previousIncludeTags;
    }
  });
});
