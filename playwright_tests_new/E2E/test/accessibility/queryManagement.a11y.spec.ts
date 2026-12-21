import { expect, test } from '../../utils/test-setup/accessibilityTestFixture';
import { isLocalAccessibilityRun, setupAccessibilityMockSession } from '../../utils/accessibility/accessibilityMockSession';
import { openSolicitorRaiseQueryFromNextStep } from '../../../integration/helpers';
import { QUERY_MANAGEMENT_CASE_REFERENCE } from '../../../integration/mocks/queryManagement.mock';
import { attachAccessibilityReachabilityFailureEvidence } from '../../utils/accessibility/screenReaderLikeAccessibility';
import {
  auditAccessibilityPage,
  isAccessibilityReflowEnabled,
  isAccessibilityStrictMode,
  REQUIRED_PAGE_STATE_ENGINES,
  resolveAccessibilityEngines,
} from '../../utils/accessibility/accessibilityAudit';
import { assertAccessibilityStateCoverage } from '../../utils/accessibility/accessibilityStateCoverage';
import { reachQueryAccessibilityState, type QueryAccessibilityState } from '../../utils/test-setup/accessibilityJourneyStates';
import type { QueryManagementPage } from '../../page-objects/pages/exui/queryManagement.po';

const queryAccessibilityStates = (
  ['options', 'option validation', 'details', 'details validation', 'review', 'confirmation'] as QueryAccessibilityState[]
).map((state) => ({
  state,
  title: `solicitor raise query ${state}`,
  feature: 'query management',
  setup: (query: QueryManagementPage) => reachQueryAccessibilityState(query, state),
}));
assertAccessibilityStateCoverage(queryAccessibilityStates);

test.describe('Query accessibility — solicitor real session, mocked backend @accessibility @a11y', () => {
  for (const registeredState of queryAccessibilityStates) {
    const { state } = registeredState;
    test(
      `raise query — ${registeredState.state}`,
      {
        annotation: [
          { type: 'feature', description: 'query management' },
          { type: 'page-state', description: `solicitor raise query ${state}` },
        ],
      },
      async ({ page, caseDetailsPage, queryManagementPage, baseURL }, testInfo) => {
        test.skip(
          resolveAccessibilityEngines(['axe', 'wave-like', 'screen-reader'], REQUIRED_PAGE_STATE_ENGINES).length === 0 &&
            !isAccessibilityReflowEnabled(),
          'No applicable accessibility engines selected.'
        );
        const mockSession = isLocalAccessibilityRun(baseURL);
        const context = {
          scenarioId: `query-raise-${state.replaceAll(' ', '-')}`,
          persona: 'solicitor',
          language: 'en',
          authentication: mockSession ? 'mocked-session' : 'real-session',
          dataMode: 'mocked-backend',
        };
        try {
          if (mockSession) await setupAccessibilityMockSession(page);
          await openSolicitorRaiseQueryFromNextStep(page, caseDetailsPage, queryManagementPage, {
            skipSessionCookies: mockSession,
          });
          await registeredState.setup(queryManagementPage);

          await expect(page).toHaveURL(new RegExp(`/query-management/query/${QUERY_MANAGEMENT_CASE_REFERENCE}(?:$|[/?#])`));
          const headings = {
            options: queryManagementPage.raiseANewQueryHeading,
            'option validation': queryManagementPage.raiseANewQueryHeading,
            details: queryManagementPage.enterQueryDetailsHeading,
            'details validation': queryManagementPage.enterQueryDetailsHeading,
            review: queryManagementPage.reviewQueryDetailsHeading,
            confirmation: queryManagementPage.querySubmittedHeading,
          };
          await expect(headings[state]).toBeVisible();
          if (state === 'option validation' || state === 'details validation') {
            await expect(queryManagementPage.errorSummaryTitle).toHaveText('There is a problem');
            await expect(queryManagementPage.validationErrors).toContainText(
              state === 'option validation'
                ? ['Select an option']
                : ['Enter a query subject', 'Enter query details', 'Select whether the query is hearing related or not']
            );
          }
        } catch (error) {
          await attachAccessibilityReachabilityFailureEvidence(page, testInfo, {
            feature: 'query management',
            pageState: `solicitor raise query ${state}`,
            strict: isAccessibilityStrictMode(),
            error,
            context,
          });
          throw error;
        }
        await auditAccessibilityPage(page, testInfo, {
          feature: registeredState.feature,
          pageState: registeredState.title,
          defaultEngines: ['axe', 'wave-like', 'screen-reader'],
          requiredEngines: REQUIRED_PAGE_STATE_ENGINES,
          checkSkipLink: true,
          checkNarrowViewport: true,
          context,
          checks:
            state === 'details validation'
              ? [
                  {
                    name: 'Keyboard activation of query subject error focuses its input',
                    run: async () => {
                      await queryManagementPage.errorSummary.focus();
                      await page.keyboard.press('Tab');
                      await expect(queryManagementPage.validationErrors.first()).toBeFocused();
                      await page.keyboard.press('Enter');
                      await expect(queryManagementPage.querySubjectInput).toBeFocused();
                    },
                  },
                ]
              : [],
        });
      }
    );
  }
});
