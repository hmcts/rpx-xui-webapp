import { defineConfig } from '@playwright/test';
import { buildConfig } from './playwright.e2e.config';
import { validateHearingPoolSettings } from './scripts/prl-hearings-pool-settings.cjs';

validateHearingPoolSettings(process.env);
const config = buildConfig({ ...process.env, FUNCTIONAL_TESTS_WORKERS: '4' });

export default defineConfig(config, {
  testMatch: '**/test/hearings/hearings-journey.spec.ts',
  workers: 4,
  repeatEach: 4,
  retries: 0,
  projects: config.projects?.map((project) => ({
    ...project,
    grep: /Submit a new Hearing - Happy Path journey/,
  })),
});
