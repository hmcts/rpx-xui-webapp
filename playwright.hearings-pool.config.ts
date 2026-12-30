import { defineConfig } from '@playwright/test';
import { buildConfig } from './playwright.e2e.config';
import { validateHearingPoolSettings } from './scripts/prl-hearings-pool-settings.cjs';
import {
  HEARINGS_POOL_MODE,
  validateHearingPoolSelection,
} from './playwright_tests_new/E2E/utils/test-setup/hearingsPoolIdentity';

validateHearingPoolSettings(process.env);
validateHearingPoolSelection(process.argv.slice(2));
const config = buildConfig({ ...process.env, FUNCTIONAL_TESTS_WORKERS: '4' });

export default defineConfig(config, {
  metadata: { [HEARINGS_POOL_MODE]: true },
  testMatch: '**/test/hearings/hearings-journey.spec.ts',
  workers: 4,
  repeatEach: 4,
  retries: 0,
  projects: config.projects?.map((project) => ({
    ...project,
    grep: /Submit a new Hearing - Happy Path journey/,
  })),
});
