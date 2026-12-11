import { test as base } from '@playwright/test';
import { withEnv } from './testEnv';

// These fixtures own their fake or temporary cwd-based session directory.
export const test = base.extend<{ legacySessionDirectory: void }>({
  legacySessionDirectory: [
    async ({ browserName }, use) => {
      void browserName;
      await withEnv({ PW_SESSION_DIR: undefined }, use);
    },
    { auto: true },
  ],
});
