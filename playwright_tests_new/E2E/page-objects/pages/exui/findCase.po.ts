import { Locator, Page } from '@playwright/test';
import { Base } from '../../base';
import { EXUI_TIMEOUTS, CCD_CASE_REFERENCE_LENGTH, MAX_NAVIGATION_RETRY_ATTEMPTS } from './exui-timeouts';
import { expect } from '../../../fixtures.ts';
import { acceptAccessCookiesIfPresent } from '../../../../common/sessionCapture';

export class FindCasePage extends Base {
  // Locators
  readonly pageHeading = this.page.locator('main h1');
  readonly resetFilterButton = this.page.locator('button[type="reset"]');
  readonly showHideFilterButton = this.page.locator('.search-block button[aria-controls]').first();
  readonly container = this.page.locator('exui-case-home');
  readonly filtersContainer = this.page.locator('.search-block .hmcts-filter-layout__filter');
  readonly applyFilterButton = this.page.locator('.search-block button[type="submit"]');
  readonly jurisdictionSelect = this.page.locator('#s-jurisdiction, #wb-jurisdiction, #cc-jurisdiction').first();
  readonly caseTypeSelect = this.page.locator('#s-case-type, #wb-case-type, #cc-case-type').first();
  readonly ccdCaseReference = this.page
    .locator(String.raw`#dynamicFilters #\[CASE_REFERENCE\], input[id*="CASE_REFERENCE"]`)
    .first();
  readonly pagination = this.page.locator('.govuk-pagination');
  readonly searchResultsContainer = this.page.locator('#search-result');
  readonly searchResultsSummary = this.page.locator('#search-result .pagination-top');
  readonly searchResultsTable = this.searchResultsContainer.locator('ccd-search-result');
  readonly searchResultsDataTable = this.searchResultsTable.locator('table').first();
  readonly firstRowOfSearchResultsTable = this.searchResultsTable.locator('.govuk-link').first();
  readonly workBasketFilterPanel = this.page.locator('ccd-search-filters-wrapper').first();
  readonly findCaseLinkOnMenu = this.page
    .locator('.exui-service-navigation__item--menu .govuk-service-navigation__link[href*="case-search"]')
    .first();
  readonly findCaseLinkOnTopRight = this.page
    .locator(
      '.exui-service-navigation__item--search .govuk-service-navigation__link[href*="case-search"], ' +
        '.hmcts-primary-navigation__search .hmcts-primary-navigation__link[href*="case-search"]'
    )
    .first();

  readonly handOffReasonCollection = this.page.locator('ccd-write-collection-field #boHandoffReasonList');
  readonly handOffReasonAddNewTop = this.handOffReasonCollection.locator('button.write-collection-add-item__top');

  readonly handOffReasonAddNewButton = this.page.locator(
    'ccd-write-collection-field #boHandoffReasonList button.write-collection-add-item__top'
  );
  readonly handOffReason = this.page.locator('ccd-field-write ccd-write-collection-field #boHandoffReasonList_0_0').nth(0);
  readonly handOffReason_1 = this.page.locator('ccd-field-write ccd-write-collection-field #boHandoffReasonList_1_1').nth(0);
  readonly handOffReason_2 = this.page.locator('ccd-field-write ccd-write-collection-field #boHandoffReasonList_2_2').nth(0);

  /**
   * Opens the Find Case page from the main navigation menu.
   */
  public async openFromMainMenu(): Promise<void> {
    await this.openFindCaseVia(this.findCaseLinkOnMenu);
  }

  /**
   * Opens the Find Case page from the top-right navigation link.
   */
  public async openFromTopRight(): Promise<void> {
    await this.openFindCaseVia(this.findCaseLinkOnTopRight);
  }

  /**
   * Navigates to the Find Case page and ensures filter panel is visible.
   */
  public async navigateToFindCase(): Promise<void> {
    for (let attempt = 1; attempt <= MAX_NAVIGATION_RETRY_ATTEMPTS; attempt++) {
      await this.openFromAvailableNavigationLink();
      await acceptAccessCookiesIfPresent(this.page);
      try {
        await this.ensureFiltersVisible();
        return;
      } catch (error) {
        const jurisdictionBootstrapFailed = this.hasJurisdictionBootstrapFailure();
        const filterTimeout = this.isFindCaseFilterTimeout(error);
        const shouldRetry = attempt < MAX_NAVIGATION_RETRY_ATTEMPTS && (jurisdictionBootstrapFailed || filterTimeout);
        if (!shouldRetry) {
          throw error;
        }

        this.logger.warn('Find case filter bootstrap failed; retrying case search page', {
          attempt,
          maxAttempts: MAX_NAVIGATION_RETRY_ATTEMPTS,
          jurisdictionBootstrapFailed,
          filterTimeout,
          error: error instanceof Error ? error.message : JSON.stringify(error),
        });
        await this.page.waitForTimeout(EXUI_TIMEOUTS.CREATE_CASE_RETRY_BACKOFF);
        await this.page.goto('/cases');
        await this.exuiSpinnerComponent.wait();
      }
    }
  }

  /**
   * Fills the Find Case search criteria fields.
   *
   * @param caseNumber - 16-digit CCD case reference
   * @param caseType - Case type display label (e.g., "Public Law Applications")
   * @param jurisdiction - Jurisdiction display label (e.g., "Public Law")
   */
  public async fillSearchCriteria(caseNumber: string, caseType: string, jurisdiction: string): Promise<void> {
    await this.jurisdictionSelect.selectOption({ label: jurisdiction });
    await this.caseTypeSelect.selectOption({ label: caseType });
    await this.ccdCaseReference.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.ccdCaseReference.fill(caseNumber);
  }

  /**
   * Submits the Find Case search form.
   */
  public async submitSearch(): Promise<void> {
    await this.applyFilters();
  }

  /**
   * Complete Find Case journey: navigate, fill criteria, and submit search.
   *
   * This is a convenience method that orchestrates the full search flow.
   * For more control, use the individual methods:
   * - navigateToFindCase()
   * - fillSearchCriteria()
   * - submitSearch()
   *
   * @param caseNumber - 16-digit CCD case reference
   * @param caseType - Case type display label
   * @param jurisdiction - Jurisdiction display label
   */
  public async startFindCaseJourney(
    caseNumber: string,
    caseType: string,
    jurisdiction: string,
    retryTransientSearchFailures = false
  ): Promise<void> {
    let lastError: unknown;

    const maxAttempts = retryTransientSearchFailures ? MAX_NAVIGATION_RETRY_ATTEMPTS : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await this.navigateToFindCase();
        await this.fillSearchCriteria(caseNumber, caseType, jurisdiction);
        await this.page.waitForTimeout(EXUI_TIMEOUTS.CASE_DETAILS_VISIBLE);
        if (retryTransientSearchFailures) {
          await this.submitSearchWithTransientResponseCheck();
        } else {
          await this.submitSearch();
        }
        return;
      } catch (error) {
        lastError = error;
        if (!retryTransientSearchFailures || !this.isTransientSearchFailure(error) || attempt === maxAttempts) {
          throw error;
        }

        this.logger.warn('Find case search failed with a transient downstream status; retrying', {
          attempt,
          maxAttempts,
          error: error instanceof Error ? error.message : JSON.stringify(error),
        });
        await this.page.goto('/cases/case-search');
        await this.exuiSpinnerComponent.wait();
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  public async startProbateFindCaseJourney(caseNumber: string, caseType: string, jurisdiction: string): Promise<void> {
    await this.navigateToFindCase();
    await this.fillSearchCriteria(caseNumber, caseType, jurisdiction);

    // 'Add new' - Handoff reason.
    for (let i = 1; i <= 3; i++) {
      await this.handOffReasonAddNewButton.click();
      await this.handOffReasonAddNewTop.scrollIntoViewIfNeeded();
    }

    // Choosing 'Handoff reason' option.
    await this.handOffReason.locator('select.ccd-dropdown').selectOption({ label: 'Double Probate' });
    await this.handOffReason_1.locator('select.ccd-dropdown').selectOption({ label: 'Horizon Scheme' });
    await this.handOffReason_2.locator('select.ccd-dropdown').selectOption({ label: 'Literary Estate' });
  }

  public async applyFilters(): Promise<void> {
    await this.exuiCaseListComponent.filters.applyFilterBtn.click();
    await this.exuiSpinnerComponent.wait();
  }

  private async submitSearchWithTransientResponseCheck(): Promise<void> {
    const searchResponsePromise = this.page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().includes('/searchCases'),
      { timeout: EXUI_TIMEOUTS.SEARCH_BUTTON_CLICK }
    );
    await this.exuiCaseListComponent.filters.applyFilterBtn.click();
    const searchResponse = await searchResponsePromise;
    if ([429, 502, 503, 504].includes(searchResponse.status())) {
      throw new Error(`Find case search failed with HTTP ${searchResponse.status()}.`);
    }
    await this.exuiSpinnerComponent.wait();
  }

  private isTransientSearchFailure(error: unknown): boolean {
    const message = error instanceof Error ? error.message : (JSON.stringify(error) ?? '');
    return /Find case search failed with HTTP (429|502|503|504)\./.test(message);
  }

  private parseBracketedList(value: string): string[] {
    return value
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }

  public async checkApiCallQueryParameters(page, findCasePage) {
    // const [request] = await Promise.all([
    //   page.waitForRequest((req) => req.url().includes('/searchCases') && req.method() === 'POST'),
    //   await findCasePage.applyFilters(),
    // ]);
    //
    // const params = new URL(request.url()).searchParams;
    // const requestPromise = page.waitForRequest((req) => req.url().includes('/searchCases') && req.method() === 'POST');

    const requestPromise = page.waitForRequest((req) => req.url().includes('/searchCases') && req.method() === 'POST');
    await findCasePage.applyFilters();

    const request = await requestPromise;
    const params = new URL(request.url()).searchParams;

    const HANDOFF_REASON_PARAM = 'case.boHandoffReasonList.value.caseHandoffReason';
    const EXPECTED_HANDOFF_REASONS = ['DoubleProbate', 'HorizonScheme', 'LiteraryEstate'];

    const raw = params.get(HANDOFF_REASON_PARAM);
    expect(raw, `${HANDOFF_REASON_PARAM} missing from query string`).not.toBeNull();

    const reasons = this.parseBracketedList(raw!);
    expect(reasons).toEqual(EXPECTED_HANDOFF_REASONS);
  }

  /**
   * Clicks on a case in the search results table and navigates to its details page.
   *
   * Validates case reference format, waits for search results table,
   * and uses retry logic for navigation reliability.
   *
   * @param caseNumber - 16-digit CCD case reference (may include formatting)
   * @throws {Error} If case number format is invalid or navigation fails
   */
  public async displayCaseDetailsFor(caseNumber: string): Promise<void> {
    const normalizedCaseNumber = caseNumber.replaceAll(/\D/g, '');
    if (normalizedCaseNumber.length !== CCD_CASE_REFERENCE_LENGTH) {
      throw new Error(`Expected ${CCD_CASE_REFERENCE_LENGTH}-digit case reference, received "${caseNumber}"`);
    }

    await this.searchResultsDataTable.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_SPINNER_RESULT_HIDDEN });

    const caseDetailsLink = this.searchResultsTable
      .locator(`a.govuk-link[href*="/cases/case-details/"][href*="${normalizedCaseNumber}"]`)
      .first();
    await this.waitForMatchingCaseResult(caseDetailsLink, normalizedCaseNumber);
    await this.openCaseDetailsFromSearchResult(caseDetailsLink, normalizedCaseNumber, caseNumber);
  }

  private async ensureFiltersVisible() {
    const needsOpenFilterPanel = !(await this.jurisdictionSelect.isVisible().catch(() => false));
    if (needsOpenFilterPanel && (await this.showHideFilterButton.isVisible().catch(() => false))) {
      await this.showHideFilterButton.click();
    }

    await this.jurisdictionSelect.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.caseTypeSelect.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.exuiCaseListComponent.filters.applyFilterBtn.waitFor({ state: 'visible' });
  }

  private hasJurisdictionBootstrapFailure(): boolean {
    return this.getApiCalls()
      .slice(-30)
      .some(
        (call) =>
          call.method === 'GET' &&
          call.status >= 500 &&
          call.url.includes('/aggregated/caseworkers/') &&
          call.url.includes('/jurisdictions')
      );
  }

  private isFindCaseFilterTimeout(error: unknown): boolean {
    const message = error instanceof Error ? error.message : (JSON.stringify(error) ?? '');
    return /locator\('#s-jurisdiction, #wb-jurisdiction, #cc-jurisdiction'\).*to be visible|CASE_REFERENCE.*to be visible/i.test(
      message
    );
  }

  private async openFindCaseVia(link: Locator): Promise<void> {
    await link.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await link.click();
    await this.page.waitForURL(/\/cases\/case-search/, { timeout: EXUI_TIMEOUTS.GLOBAL_SEARCH_NAVIGATION });
    await this.exuiSpinnerComponent.wait();
  }

  private async openFromAvailableNavigationLink(): Promise<void> {
    if (await this.findCaseLinkOnMenu.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await this.openFromMainMenu();
      return;
    }

    if (await this.findCaseLinkOnTopRight.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await this.openFromTopRight();
      return;
    }

    // Header navigation is not part of the Find Case journey contract. Some
    // authenticated layouts do not render either header link, so use the
    // route directly and let ensureFiltersVisible validate the page state.
    await this.page.goto('/cases/case-search', { waitUntil: 'domcontentloaded' });
    await this.page.waitForURL(/\/cases\/case-search/, { timeout: EXUI_TIMEOUTS.GLOBAL_SEARCH_NAVIGATION });
    await this.exuiSpinnerComponent.wait();
  }

  /**
   * Attempts to navigate to case details from search result with retry logic.
   *
   * CCD navigation can occasionally fail due to timing issues.
   * This method retries the click operation up to MAX_NAVIGATION_RETRY_ATTEMPTS times.
   *
   * @private
   * @param searchResultCaseLink - Locator for the case link in search results
   * @param caseNumberFromUrl - Normalized case number to verify in URL
   * @param originalCaseNumber - Original case number for error messages
   * @throws {Error} If navigation fails after all retry attempts
   */
  private async openCaseDetailsFromSearchResult(
    searchResultCaseLink: Locator,
    caseNumberFromUrl: string,
    originalCaseNumber: string
  ): Promise<void> {
    for (let attemptIndex = 0; attemptIndex < MAX_NAVIGATION_RETRY_ATTEMPTS; attemptIndex++) {
      await searchResultCaseLink.scrollIntoViewIfNeeded({ timeout: EXUI_TIMEOUTS.WAIT_FOR_SELECT_READY_DEFAULT });
      await searchResultCaseLink.click({ timeout: EXUI_TIMEOUTS.SEARCH_BUTTON_CLICK });
      await this.exuiSpinnerComponent.wait();
      if (await this.waitForCaseDetailsUrl(caseNumberFromUrl, EXUI_TIMEOUTS.CASE_DETAILS_NAVIGATION)) {
        return;
      }
    }

    throw new Error(`Navigation to case details did not complete for ${originalCaseNumber}. Current URL: ${this.page.url()}`);
  }

  private async waitForCaseDetailsUrl(caseNumber: string, timeoutMs: number): Promise<boolean> {
    try {
      await this.page.waitForURL((url) => url.pathname.includes('/cases/case-details/') && url.pathname.includes(caseNumber), {
        timeout: timeoutMs,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async waitForMatchingCaseResult(caseDetailsLink: Locator, caseNumber: string): Promise<void> {
    try {
      await caseDetailsLink.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_SPINNER_RESULT_HIDDEN });
    } catch {
      const resultsText = ((await this.searchResultsContainer.textContent().catch(() => '')) ?? '').trim();
      const visibleCaseReferences = await this.searchResultsTable
        .locator('a.govuk-link[href*="/cases/case-details/"]')
        .evaluateAll((links) => links.map((link) => link.textContent?.replace(/\D/g, '') ?? '').filter(Boolean))
        .catch(() => []);
      const visibleReferencesMessage = visibleCaseReferences.length
        ? ` Visible case references: ${visibleCaseReferences.join(', ')}.`
        : '';

      throw new Error(
        `Find Case results did not contain case reference ${caseNumber} within ${EXUI_TIMEOUTS.SEARCH_SPINNER_RESULT_HIDDEN}ms. Results text: ${resultsText || '<empty>'}.${visibleReferencesMessage}`
      );
    }
  }

  constructor(page: Page) {
    super(page);
  }
}
