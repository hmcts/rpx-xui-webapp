import { Page, type Request } from '@playwright/test';
import { Base } from '../../base';
import { remainingNavigationTimeout } from '../../../utils/test-setup/navigationDeadline';
import { EXUI_TIMEOUTS, CCD_CASE_REFERENCE_LENGTH, CCD_CASE_REFERENCE_PATTERN } from './exui-timeouts';

export class SearchCasePage extends Base {
  // Locators
  readonly pageHeading = this.page.locator('main h1');
  readonly quickSearchContainer = this.page.locator('form:has(#exuiCaseReferenceSearch)');
  readonly quickSearchContainerFallback = this.page.locator('li:has(#exuiCaseReferenceSearch)').first();
  readonly caseIdTextBox = this.page.locator('#exuiCaseReferenceSearch');
  readonly searchCaseFindButton = this.quickSearchContainer.getByRole('button', { name: 'Find', exact: true });
  readonly searchCaseFindButtonFallback = this.quickSearchContainerFallback.getByRole('button', { name: 'Find', exact: true });
  readonly caseProgressHeading = this.page.locator('#progress_legalOfficer_updateTrib_dismissed_under_rule_31 h2').first();
  readonly caseProgressPanel = this.page.locator('#progress_legalOfficer_updateTrib_dismissed_under_rule_31');
  readonly noResultsHeading = this.page.locator('exui-no-results .govuk-heading-xl');
  readonly noResultsContainer = this.page.locator('exui-no-results');
  readonly caseListNoResultsMessage = this.page.getByText('No cases found. Try using different filters.', { exact: true });
  readonly restrictedCaseAccessContainer = this.page.locator('exui-restricted-case-access-container');
  readonly backLink = this.page.locator('exui-no-results .govuk-back-link');

  /**
   * Searches for a case using the 16-digit CCD case reference from header search box.
   *
   * Handles UI variations (primary vs fallback Find button) and overlay interceptions.
   * Waits for the searched case, restricted-access shell, or no-results view, and for the spinner to clear.
   *
   * @param caseId - 16-digit CCD case reference (format: DDDDDDDDDDDDDDDD)
   * @returns The lookup HTTP status when the response resolves the search outcome.
   * @throws {Error} If case ID format is invalid
   */
  public async searchWith16DigitCaseId(caseId: string): Promise<number | undefined> {
    if (!CCD_CASE_REFERENCE_PATTERN.test(caseId)) {
      throw new Error(`Expected ${CCD_CASE_REFERENCE_LENGTH}-digit case reference, received "${caseId}"`);
    }
    await this.caseIdTextBox.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.caseIdTextBox.click();
    await this.caseIdTextBox.fill(caseId);
    const primaryFindButtonVisible = await this.searchCaseFindButton.isVisible().catch(() => false);
    const findButton = primaryFindButtonVisible ? this.searchCaseFindButton : this.searchCaseFindButtonFallback;
    await findButton.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_BUTTON_VISIBLE });
    await findButton.scrollIntoViewIfNeeded();
    const deadlineMs = Date.now() + EXUI_TIMEOUTS.SEARCH_BUTTON_CLICK + EXUI_TIMEOUTS.SEARCH_SPINNER_RESULT_HIDDEN;
    const remaining = () => remainingNavigationTimeout(deadlineMs, 'completing the header search');
    // A previous no-results view can remain visible while a new search is still loading.
    const isCaseLookup = (request: Request) =>
      request.method() === 'GET' && new URL(request.url()).pathname.endsWith(`/internal/cases/${caseId}`);
    const caseLookupResponse = Promise.any([
      this.page
        .waitForResponse((response) => isCaseLookup(response.request()), { timeout: remaining() })
        .then((response) => ({ response })),
      this.page
        .waitForEvent('requestfailed', { predicate: isCaseLookup, timeout: remaining() })
        .then(() => ({ requestFailed: true as const })),
    ])
      .then(async (result) => {
        if ('requestFailed' in result) return { status: 0, resolvedCaseId: undefined };
        const response = result.response;
        let resolvedCaseId: unknown;
        if (response.status() === 200) {
          const body = await response.json().catch(() => undefined);
          resolvedCaseId = body?.case_id;
        }
        return { status: response.status(), resolvedCaseId };
      })
      .catch(() => null);
    try {
      await findButton.click({ timeout: Math.min(EXUI_TIMEOUTS.SEARCH_BUTTON_CLICK, remaining()) });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : JSON.stringify(error);
      if (!errorMsg.includes('intercepts pointer events')) {
        throw error;
      }
      await this.waitForPostSearchSpinnerCycle(remaining());
      await findButton.click({ timeout: Math.min(EXUI_TIMEOUTS.SEARCH_BUTTON_CLICK, remaining()) });
    }
    const lookupStatus = await this.waitForImmediateSearchOutcome(caseId, deadlineMs, caseLookupResponse);
    await this.waitForPostSearchSpinnerCycle(remainingNavigationTimeout(deadlineMs, 'waiting for the search spinner'));
    return lookupStatus;
  }

  private async waitForPostSearchSpinnerCycle(timeoutMs: number = EXUI_TIMEOUTS.SEARCH_SPINNER_RESULT_HIDDEN): Promise<void> {
    // An absent spinner is already hidden; a spinner that stays visible must fail the search.
    await this.page.locator('xuilib-loading-spinner').first().waitFor({
      state: 'hidden',
      timeout: timeoutMs,
    });
  }

  private async waitForImmediateSearchOutcome(
    caseId: string,
    deadlineMs: number,
    caseLookupResponse: Promise<{ status: number; resolvedCaseId: unknown } | null>
  ): Promise<number | undefined> {
    const remaining = () => remainingNavigationTimeout(deadlineMs, 'waiting for the header search result');
    return Promise.any([
      this.page
        .waitForURL((url) => /^\/cases\/case-details\//.test(url.pathname) && url.pathname.split('/').includes(caseId), {
          timeout: remaining(),
        })
        .then(async () => {
          await this.page.getByRole('tablist').waitFor({ state: 'visible', timeout: remaining() });
          return undefined;
        }),
      caseLookupResponse.then(async (response) => {
        const status = response?.status;
        if (status === 403) {
          await this.page.waitForURL((url) => url.pathname === `/cases/restricted-case-access/${caseId}`, {
            timeout: remaining(),
          });
          await this.restrictedCaseAccessContainer.waitFor({ state: 'visible', timeout: remaining() });
          return status;
        }
        if (status === 0) return;
        if (status === 400 || status === 404) {
          await Promise.any([
            this.page
              .waitForURL((url) => url.pathname === '/search/noresults', { timeout: remaining() })
              .then(() => this.noResultsContainer.waitFor({ state: 'visible', timeout: remaining() })),
            this.page
              .waitForURL((url) => url.pathname === '/cases', { timeout: remaining() })
              .then(() => this.caseListNoResultsMessage.waitFor({ state: 'visible', timeout: remaining() })),
          ]);
          return status;
        }
        if (status !== undefined && status >= 400) return status;
        if (status === 200 && response?.resolvedCaseId !== caseId && new URL(this.page.url()).pathname === '/cases') {
          await this.caseListNoResultsMessage.waitFor({ state: 'visible', timeout: remaining() });
          return status;
        }
        throw new Error('No missing-case or restricted-case response was received for this search');
      }),
    ]).catch(async (error: unknown) => {
      const lookup = await caseLookupResponse;
      const lookupStatus = lookup === null ? 'no response' : lookup.status === 0 ? 'request failed' : `HTTP ${lookup.status}`;
      const innerErrors = error instanceof AggregateError ? error.errors : [error];
      const firstInner = innerErrors[0] instanceof Error ? innerErrors[0].message : String(innerErrors[0]);
      throw new Error(
        `Header quick-search did not reach the searched case, restricted-access shell, or no-results view ` +
          `(path=${new URL(this.page.url()).pathname}; caseLookup=${lookupStatus}; firstError=${firstInner.split('\n')[0]})`,
        { cause: error }
      );
    });
  }

  constructor(page: Page) {
    super(page);
  }
}
