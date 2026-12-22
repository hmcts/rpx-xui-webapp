import { expect, test } from '../../utils/test-setup/accessibilityTestFixture';
import { attachAccessibilityReachabilityFailureEvidence } from '../../utils/accessibility/screenReaderLikeAccessibility';
import {
  auditAccessibilityPage,
  isAccessibilityReflowEnabled,
  isAccessibilityStrictMode,
  REQUIRED_PAGE_STATE_ENGINES,
  resolveAccessibilityEngines,
} from '../../utils/accessibility/accessibilityAudit';
import { assertAccessibilityStateCoverage } from '../../utils/accessibility/accessibilityStateCoverage';
import { setupAccessibilityHeader } from '../../utils/test-setup/accessibilityJourneyStates';

assertAccessibilityStateCoverage(
  ['English', 'Cymraeg', 'English after Cymraeg'].map((language) => ({
    title: `solicitor case list ${language}`,
    feature: 'signed-in header',
    setup: setupAccessibilityHeader,
  }))
);

test.describe('Signed-in header accessibility — solicitor real session, mocked case data and Welsh translations @accessibility @a11y', () => {
  for (const language of ['English', 'Cymraeg', 'English after Cymraeg'] as const) {
    test(
      `case list header — ${language}`,
      {
        annotation: [
          { type: 'feature', description: 'signed-in header' },
          { type: 'page-state', description: `solicitor case list ${language}` },
        ],
      },
      async ({ page, caseListPage }, testInfo) => {
        test.skip(
          resolveAccessibilityEngines(['axe', 'wave-like', 'screen-reader'], REQUIRED_PAGE_STATE_ENGINES).length === 0 &&
            !isAccessibilityReflowEnabled(),
          'No applicable accessibility engines selected.'
        );
        let lease: Awaited<ReturnType<typeof setupAccessibilityHeader>> | undefined;
        const locale = language === 'Cymraeg' ? 'cy' : 'en';
        const context = {
          scenarioId: `header-solicitor-${language.replaceAll(' ', '-').toLowerCase()}`,
          persona: 'solicitor',
          language: locale,
          authentication: 'real-session',
          dataMode: 'mocked-case-data-and-welsh-translations',
        };
        try {
          try {
            lease = await setupAccessibilityHeader(page, testInfo);
            await caseListPage.navigateTo();
            if (language !== 'English') await caseListPage.exuiHeader.switchLanguage('Cymraeg');
            if (language === 'English after Cymraeg') await caseListPage.exuiHeader.switchLanguage('English');
            await caseListPage.exuiHeader.waitForRenderedLanguageState(locale === 'cy' ? 'Cymraeg' : 'English');
            await expect(page).toHaveURL(/\/cases(?:$|[/?#])/);
            await expect(caseListPage.container).toBeVisible();
            await expect(caseListPage.exuiHeader.header).toBeVisible();
          } catch (error) {
            await attachAccessibilityReachabilityFailureEvidence(page, testInfo, {
              feature: 'signed-in header',
              pageState: `solicitor case list ${language}`,
              strict: isAccessibilityStrictMode(),
              error,
              context,
            });
            throw error;
          }
          await auditAccessibilityPage(page, testInfo, {
            feature: 'signed-in header',
            pageState: `solicitor case list ${language}`,
            defaultEngines: ['axe', 'wave-like', 'screen-reader'],
            requiredEngines: REQUIRED_PAGE_STATE_ENGINES,
            checkSkipLink: true,
            checkNarrowViewport: true,
            context,
            checks: [
              ...(language === 'Cymraeg'
                ? [
                    {
                      name: 'ATCE-7: the skip link uses its Cymraeg label',
                      run: () => expect(page.locator('a.govuk-skip-link')).toHaveText('Neidio i’r prif gynnwys'),
                    },
                  ]
                : []),
              {
                name: 'ATCE-12: document language matches selected language',
                run: async () => {
                  await expect(page.locator('html')).toHaveAttribute('lang', locale);
                },
              },
            ],
          });
        } finally {
          await lease?.release();
        }
      }
    );
  }
});
