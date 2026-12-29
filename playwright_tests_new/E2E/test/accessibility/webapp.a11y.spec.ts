import { LighthouseUtils } from '@hmcts/playwright-common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { chromium, type Page } from 'playwright/test';
import { test } from '../../utils/test-setup/accessibilityTestFixture';
import {
  auditAccessibilityPage,
  INTERACTIVE_ACCESSIBILITY_ENGINES,
  type AccessibilityEngine,
  isAccessibilityReflowEnabled,
  isAccessibilityStrictMode,
  resolveAccessibilityEngines,
} from '../../utils/accessibility/accessibilityAudit';
import { runLighthouseAuditWithEvidence } from '../../utils/accessibility/lighthouseEvidence';
import {
  assertAccessibilityStateCoverage,
  REQUIRED_PAGE_STATE_ENGINES,
} from '../../utils/accessibility/accessibilityStateCoverage';
import { attachAccessibilityReachabilityFailureEvidence } from '../../utils/accessibility/screenReaderLikeAccessibility';
import { config } from '../../utils/config.utils';
import {
  accessibilityPageStates,
  type AccessibilityPageState,
  lighthouseAccessibilityPageStates,
  type AccessibilityFixtures,
} from '../../utils/accessibility/webappAccessibilityPageStates';

assertAccessibilityStateCoverage(accessibilityPageStates);
assertAccessibilityStateCoverage(lighthouseAccessibilityPageStates);

const pageStateSetupTimeoutMs = Number(process.env.A11Y_PAGE_STATE_TIMEOUT_MS ?? 45_000);
const defaultAccessibilityEngines: AccessibilityEngine[] = INTERACTIVE_ACCESSIBILITY_ENGINES;
const defaultLighthouseEngines: AccessibilityEngine[] = ['lighthouse'];
// Every page state here is reached through mocked API routes, so the scanned screens hold no real case data.
const mockedBackendContext = { dataMode: 'mocked-backend' };

test.describe('webapp unified accessibility audit @accessibility @a11y @wave-a11y', () => {
  for (const pageState of accessibilityPageStates) {
    const activeEngines = resolveAccessibilityEngines(
      pageState.engines ?? defaultAccessibilityEngines,
      REQUIRED_PAGE_STATE_ENGINES
    );
    const registerAudit = activeEngines.length > 0 || isAccessibilityReflowEnabled() ? test : test.skip;

    registerAudit(
      `${pageState.feature} - ${pageState.title}`,
      {
        annotation: [
          { type: 'feature', description: pageState.feature },
          { type: 'page-state', description: pageState.title },
        ],
      },
      async (
        {
          page,
          createCasePage,
          taskListPage,
          caseListPage,
          accessRequestPage,
          caseDetailsPage,
          caseFileViewPage,
          hearingsTabPage,
          bookingUiPage,
          globalSearchPage,
          searchCasePage,
          findCasePage,
        },
        testInfo
      ) => {
        const accessibilityFixtures = {
          page,
          createCasePage,
          taskListPage,
          caseListPage,
          accessRequestPage,
          caseDetailsPage,
          caseFileViewPage,
          hearingsTabPage,
          bookingUiPage,
          globalSearchPage,
          searchCasePage,
          findCasePage,
        } as AccessibilityFixtures;

        const pageStateReached = await setupPageStateOrReport(pageState, accessibilityFixtures, testInfo);
        if (!pageStateReached) {
          return;
        }

        await auditAccessibilityPage(accessibilityFixtures.page, testInfo, {
          defaultEngines: pageState.engines ?? defaultAccessibilityEngines,
          requiredEngines: REQUIRED_PAGE_STATE_ENGINES,
          checkSkipLink: true,
          checkNarrowViewport: true,
          feature: pageState.feature,
          pageState: pageState.title,
          axeKnownViolations: pageState.axeKnownViolations,
          checks: pageState.checks?.(accessibilityFixtures),
          context: mockedBackendContext,
        });
      }
    );
  }
});

test.describe('webapp scoped Lighthouse accessibility audit @accessibility @a11y @lighthouse-a11y @performance', () => {
  for (const pageState of lighthouseAccessibilityPageStates) {
    const activeEngines = resolveAccessibilityEngines(pageState.engines ?? defaultLighthouseEngines);
    if (!activeEngines.includes('lighthouse')) {
      continue;
    }

    test(
      `${pageState.feature} - ${pageState.title}`,
      {
        annotation: [
          { type: 'feature', description: pageState.feature },
          { type: 'page-state', description: pageState.title },
        ],
      },
      async ({ lighthousePort }, testInfo) => {
        await withLighthousePage(lighthousePort, async (lighthousePage, lighthouseUtils) => {
          const accessibilityFixtures = {
            page: lighthousePage,
          } as AccessibilityFixtures;

          const pageStateReached = await setupPageStateOrReport(pageState, accessibilityFixtures, testInfo);
          if (!pageStateReached) {
            return;
          }

          const lighthouseScreenshot = await lighthousePage.screenshot({ fullPage: true });
          await auditAccessibilityPage(lighthousePage, testInfo, {
            defaultEngines: pageState.engines ?? defaultLighthouseEngines,
            requiredEngines: [],
            feature: pageState.feature,
            pageState: pageState.title,
            context: mockedBackendContext,
            runLighthouse: () =>
              runLighthouseAuditWithEvidence(
                testInfo,
                () =>
                  lighthouseUtils.audit({
                    performance: 0,
                    accessibility: 90,
                    'best-practices': 0,
                  }),
                {
                  feature: pageState.feature,
                  pageState: pageState.title,
                  url: lighthousePage.url(),
                },
                lighthouseScreenshot
              ),
          });
        });
      }
    );
  }
});

async function setupPageStateOrReport(
  pageState: AccessibilityPageState,
  accessibilityFixtures: AccessibilityFixtures,
  testInfo: Parameters<AccessibilityPageState['setup']>[1]
): Promise<boolean> {
  const strict = isAccessibilityStrictMode();
  try {
    await withSetupTimeout(pageState.setup(accessibilityFixtures, testInfo), pageState);
    return true;
  } catch (error) {
    await attachAccessibilityReachabilityFailureEvidence(accessibilityFixtures.page, testInfo, {
      feature: pageState.feature,
      pageState: pageState.title,
      strict,
      error,
      context: mockedBackendContext,
    });
    throw error;
  }
}

async function withSetupTimeout(setup: Promise<void>, pageState: AccessibilityPageState): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      setup,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new Error(
                `Accessibility page state "${pageState.feature} / ${pageState.title}" did not reach its ready state within ${pageStateSetupTimeoutMs}ms.`
              )
            ),
          pageStateSetupTimeoutMs
        );
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

async function withLighthousePage(
  lighthousePort: number,
  run: (page: Page, lighthouseUtils: LighthouseUtils) => Promise<void>
): Promise<void> {
  const userDataDir = path.join(os.tmpdir(), 'pw-a11y-lighthouse', String(Math.random()));
  const context = await chromium.launchPersistentContext(userDataDir, {
    args: [`--remote-debugging-port=${lighthousePort}`],
    baseURL: config.urls.baseURL,
  });

  try {
    const lighthousePage = context.pages()[0] ?? (await context.newPage());
    await run(lighthousePage, new LighthouseUtils(lighthousePage, lighthousePort));
  } finally {
    try {
      await context.close();
    } finally {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup; test evidence is more important than temp-dir cleanup.
      }
    }
  }
}
