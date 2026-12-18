import { Locator, Page } from '@playwright/test';
import { Base } from '../../base';
import { EXUI_TIMEOUTS } from './exui-timeouts';

export class CaseListPage extends Base {
  private static readonly NAVIGATION_ATTEMPTS = 3;

  readonly errorPageHeading = this.page.getByRole('heading', { name: /something went wrong/i });
  readonly serviceDownError = this.exuiBodyComponent.serviceDownError;
  readonly container = this.page.locator('exui-case-home');
  readonly caseListHeading = this.page.locator('main h1');
  readonly filtersContainer = this.page.locator('.search-block .hmcts-filter-layout__filter');
  readonly showHideFilterButton = this.page.locator('.search-block button[aria-controls]').first();
  readonly applyFilterButton = this.page.locator('.search-block button[type="submit"]');
  readonly resetFilterButton = this.page.getByRole('button', { name: 'Reset filter', exact: true });
  readonly jurisdictionSelect = this.page.locator('#wb-jurisdiction');
  readonly caseTypeSelect = this.page.locator('#wb-case-type');
  readonly stateSelect = this.page.locator('#wb-case-state');
  readonly stateSelectedLabel = this.stateSelect.locator('span');
  readonly stateSelectAllButton = this.page.locator('#wb-case-state-select-all');
  readonly stateUnselectAllButton = this.page.locator('#wb-case-state-unselect-all');
  readonly stateOptionsPanel = this.page.locator('#wb-case-state-options');
  readonly stateCheckboxes = this.stateOptionsPanel.locator('input[type="checkbox"]');
  readonly textField0Input = this.page.locator('#TextField0');
  readonly textField0FallbackInput = this.page
    .locator('input[id*="TextField0"], input[name*="TextField0"], input[formcontrolname*="TextField0"]')
    .first();
  readonly lastModifiedDateFromInput = this.page.locator('#dateFrom input.govuk-input');
  readonly lastModifiedDateToInput = this.page.locator('#dateTo input.govuk-input');
  readonly filterValidationSummary = this.page.locator('.case-list-component .govuk-error-summary');
  readonly filterValidationSummaryTitle = this.filterValidationSummary.locator('.govuk-error-summary__title');
  readonly filterValidationSummaryLinks = this.filterValidationSummary.locator('.govuk-error-summary__list a');
  readonly dateRangeValidationErrors = this.page.locator('ccd-date-picker-range .error-message');
  readonly quickSearchContainer = this.page.locator('form:has(#exuiCaseReferenceSearch)');
  readonly quickSearchCaseReferenceInput = this.page.locator('#exuiCaseReferenceSearch');
  readonly quickSearchFindButton = this.quickSearchContainer.getByRole('button', { name: 'Find', exact: true });
  readonly caseSearchResultsMessage = this.page.locator('#search-result');
  readonly caseResultsTable = this.page.locator('#search-result table');
  readonly caseListResultsLimitWarning = this.page.locator('#search-result .govuk-warning-text__text');
  readonly unselectableCasesInfoMessage = this.page.locator('#info-msg-unselected-case');
  readonly unselectableCasesInfoDetails = this.page.locator('#info-msg-unselected-case details');
  readonly unselectableCasesInfoSummaryButton = this.page.locator('#info-msg-unselected-case summary');
  readonly unselectableCasesInfoSummary = this.page.locator('#sp-msg-unselected-case-header');
  readonly unselectableCasesInfoContent = this.page.locator('#sp-msg-unselected-case-content');
  readonly pagination = this.exuiBodyComponent.paginationControls;
  readonly paginationNext = this.exuiBodyComponent.paginationNextButton;
  readonly paginationPrevious = this.exuiBodyComponent.paginationPreviousButton;
  readonly paginationCurrentPage = this.exuiBodyComponent.paginationCurrentPage;
  // Some case list views use an id, others a data-test attribute for the summary
  readonly caseListResultsAmount = this.page.locator('#search-result-summary__text, [data-test="search-result-summary__text"]');

  constructor(page: Page) {
    super(page);
  }

  public async searchByJurisdiction(jurisdiction: string): Promise<void> {
    await this.selectDropdownOption(this.jurisdictionSelect, jurisdiction);
  }

  public async searchByCaseType(caseType: string): Promise<void> {
    await this.selectDropdownOption(this.caseTypeSelect, caseType);
  }

  public async searchByState(state: string): Promise<void> {
    await this.searchByStates(state === 'Any' ? [] : [state]);
  }

  public async searchByStates(states: string[]): Promise<void> {
    await this.stateSelect.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    if ((await this.stateSelect.getAttribute('aria-expanded')) !== 'true') {
      await this.stateSelect.click();
    }
    await this.stateOptionsPanel.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });

    const selectedStates = new Set(states.filter((state) => state !== 'Any'));
    const checkboxCount = await this.stateCheckboxes.count();
    for (let index = 0; index < checkboxCount; index += 1) {
      const checkbox = this.stateCheckboxes.nth(index);
      const checkboxId = (await checkbox.getAttribute('id')) ?? '';
      const stateId = checkboxId.replace('wb-case-state-', '');
      const label = (await this.stateOptionsPanel.locator(`label[for="${checkboxId}"]`).textContent())?.trim() ?? '';
      const shouldBeChecked = selectedStates.has(stateId) || selectedStates.has(label);
      if ((await checkbox.isChecked()) !== shouldBeChecked) {
        await checkbox.click();
      }
    }
  }

  public stateCheckbox(state: string): Locator {
    return this.stateOptionsPanel.getByRole('checkbox', { name: state, exact: true });
  }

  // The options panel is only rendered while it is open, so its visibility is the source of truth.
  public async openWorkBasketStatePanel(): Promise<void> {
    await this.stateSelect.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    if (!(await this.stateOptionsPanel.isVisible())) {
      await this.stateSelect.click();
    }
    await this.stateOptionsPanel.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
  }

  // 'Select All' and 'Unselect All' sit outside the options panel, so they do not need it to be open.
  public async selectAllCaseStates(): Promise<void> {
    await this.stateSelectAllButton.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.stateSelectAllButton.click();
  }

  public async unselectAllCaseStates(): Promise<void> {
    await this.stateUnselectAllButton.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });
    await this.stateUnselectAllButton.click();
  }

  // Each option's state id is embedded in its checkbox id, e.g. 'wb-case-state-CaseCreated'.
  private async readCaseStateOptions(): Promise<{ stateId: string; checked: boolean }[]> {
    const checkboxes = await this.stateCheckboxes.all();

    return Promise.all(
      checkboxes.map(async (checkbox) => ({
        stateId: ((await checkbox.getAttribute('id')) ?? '').replace('wb-case-state-', ''),
        checked: await checkbox.isChecked(),
      }))
    );
  }

  public async getSelectedStateIds(): Promise<string[]> {
    await this.openWorkBasketStatePanel();
    const stateOptions = await this.readCaseStateOptions();

    return stateOptions.filter((option) => option.checked).map((option) => option.stateId);
  }

  public async searchByTextField0(textField0: string): Promise<boolean> {
    let input = this.textField0Input;
    if (!(await input.isVisible().catch(() => false))) {
      const canToggleFilters = await this.showHideFilterButton.isVisible().catch(() => false);
      if (canToggleFilters) {
        await this.showHideFilterButton.click();
      }
    }

    if (!(await input.isVisible().catch(() => false))) {
      input = this.textField0FallbackInput;
    }

    const isVisible = await input.isVisible().catch(() => false);
    if (!isVisible) {
      return false;
    }
    await input.fill(textField0);
    return true;
  }

  public async setLastModifiedDateRange(dateFrom: string, dateTo: string): Promise<void> {
    await this.lastModifiedDateFromInput.fill(dateFrom);
    await this.lastModifiedDateToInput.fill(dateTo);
    await this.lastModifiedDateToInput.blur();
  }

  public async quickSearchByCaseReference(caseReference: string): Promise<boolean> {
    const inputVisible = await this.quickSearchCaseReferenceInput.isVisible().catch(() => false);
    const buttonVisible = await this.quickSearchFindButton.isVisible().catch(() => false);
    if (!inputVisible || !buttonVisible) {
      return false;
    }
    await this.quickSearchCaseReferenceInput.fill(caseReference);
    await this.quickSearchFindButton.click();
    await this.exuiSpinnerComponent.wait();
    return true;
  }

  public async applyFilters(): Promise<void> {
    await this.exuiCaseListComponent.filters.applyFilterBtn.click();
    await this.exuiSpinnerComponent.wait();
  }

  private async selectDropdownOption(select: Locator, optionValueOrLabel: string): Promise<void> {
    await select.waitFor({ state: 'visible', timeout: EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE });

    const deadline = Date.now() + EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE;
    let matchingOption: { value: string; label: string } | null = null;

    while (Date.now() < deadline) {
      matchingOption = await select.evaluate((element, target) => {
        if (!(element instanceof HTMLSelectElement)) {
          return null;
        }

        const options = Array.from(element.options).map((option) => ({
          value: option.value,
          label: option.label.trim(),
        }));

        return options.find((option) => option.value === target || option.label === target) ?? null;
      }, optionValueOrLabel);

      if (matchingOption) {
        break;
      }

      await this.page.waitForTimeout(100);
    }

    if (!matchingOption) {
      throw new Error(`Dropdown option "${optionValueOrLabel}" was not available.`);
    }

    if (matchingOption.value === optionValueOrLabel) {
      await select.selectOption(optionValueOrLabel);
      return;
    }

    await select.selectOption({ label: optionValueOrLabel });
  }

  private async assertCasesPageHealthy(context: string): Promise<void> {
    if (await this.errorPageHeading.isVisible().catch(() => false)) {
      throw new Error(`Cases page showed "Something went wrong" while ${context}.`);
    }
    if (await this.serviceDownError.isVisible().catch(() => false)) {
      throw new Error(`Cases page showed service down while ${context}.`);
    }
  }

  private async waitForCasesSpinnerToSettle(timeoutMs: number): Promise<void> {
    await this.page
      .waitForFunction(() => document.querySelectorAll('xuilib-loading-spinner').length === 0, undefined, { timeout: timeoutMs })
      .catch(() => undefined);
  }

  private async waitForCasesShellReady(): Promise<void> {
    const bootstrapTimeoutMs = EXUI_TIMEOUTS.SEARCH_FIELD_VISIBLE;
    await this.waitForCasesSpinnerToSettle(10_000);
    const bootstrapSignal = await Promise.any([
      this.caseListHeading.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'heading'),
      this.quickSearchCaseReferenceInput.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'quick-search'),
      this.quickSearchContainer.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'quick-search-container'),
      this.filtersContainer.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'filters'),
      this.container.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'container'),
      this.errorPageHeading.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'error-page'),
      this.serviceDownError.waitFor({ state: 'visible', timeout: bootstrapTimeoutMs }).then(() => 'service-down'),
    ]).catch(async () => {
      await this.assertCasesPageHealthy('waiting for cases shell bootstrap');
      throw new Error(`Cases page shell did not become ready within ${bootstrapTimeoutMs}ms.`);
    });

    if (bootstrapSignal === 'error-page' || bootstrapSignal === 'service-down') {
      await this.assertCasesPageHealthy('waiting for cases shell bootstrap');
    }

    await this.waitForCasesSpinnerToSettle(10_000);
    await this.assertCasesPageHealthy('waiting for cases shell bootstrap');

    try {
      await Promise.any([
        this.quickSearchCaseReferenceInput.waitFor({ state: 'visible', timeout: 10000 }),
        this.quickSearchContainer.waitFor({ state: 'visible', timeout: 10000 }),
        this.filtersContainer.waitFor({ state: 'visible', timeout: 10000 }),
        this.container.waitFor({ state: 'visible', timeout: 10000 }),
      ]);
    } catch {
      await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
      await this.assertCasesPageHealthy('waiting for cases page network idle');
      await this.container.waitFor({ state: 'visible', timeout: 10000 });
    }
  }

  async goto() {
    let lastError: unknown;

    for (let attempt = 1; attempt <= CaseListPage.NAVIGATION_ATTEMPTS; attempt += 1) {
      try {
        await this.page.goto('/cases', { waitUntil: 'domcontentloaded' });
        await this.waitForCasesShellReady().catch(async (error: Error) => {
          await this.page.reload({ waitUntil: 'domcontentloaded' });
          await this.waitForCasesShellReady().catch(() => {
            throw error;
          });
        });
        return;
      } catch (error) {
        lastError = error;
        if (attempt >= CaseListPage.NAVIGATION_ATTEMPTS || !this.isTransientCasesNavigationError(error)) {
          throw error;
        }
      }
    }

    throw new Error(`Cases page navigation failed: ${String(lastError)}`);
  }

  private isTransientCasesNavigationError(error: unknown): boolean {
    return (
      error instanceof Error &&
      /ERR_SOCKET_NOT_CONNECTED|ERR_ABORTED|net::ERR|ERR_NETWORK_CHANGED|Navigation failed|interrupted.*navigation|chrome-error:\/\/chromewebdata|Cases page shell did not become ready/i.test(
        error.message
      )
    );
  }

  async navigateTo() {
    await this.goto();
  }

  async getPaginationFinalItem(): Promise<string | undefined> {
    const nextTitle = this.pagination.locator(
      '.govuk-pagination__next .govuk-pagination__link-title, .pagination-next:not(.disabled) a'
    );
    if (await nextTitle.count()) {
      const label = await nextTitle.first().evaluate((element) =>
        Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? '')
          .join(' ')
      );
      return label.replace(/\s+/g, ' ').trim();
    }

    const items = (await this.pagination.locator('.govuk-pagination__item:not(.small-screen)').allTextContents()).map((i) =>
      i.trim()
    );
    return items.at(-1);
  }

  private async getVisiblePaginationPageControl(pageNumber: number): Promise<Locator> {
    const pageText = pageNumber.toString();
    const candidateControls = this.pagination.locator('a, button').filter({
      hasText: new RegExp(String.raw`^\s*${pageText}\s*$`),
    });
    const candidateCount = await candidateControls.count();

    for (let index = 0; index < candidateCount; index += 1) {
      const candidate = candidateControls.nth(index);
      if (await candidate.isVisible().catch(() => false)) {
        return candidate;
      }
    }

    const paginationItems = (await this.pagination.locator('li').allTextContents()).map((item) => item.trim());
    throw new Error(`Pagination page control "${pageText}" was not visible. Available items: ${paginationItems.join(', ')}`);
  }

  async clickPaginationPage(pageNumber: number): Promise<void> {
    const pageControl = await this.getVisiblePaginationPageControl(pageNumber);
    await pageControl.click();
  }

  async openCaseByReference(cleanedCaseNumber: string) {
    const caseLink = this.page.locator(`a:has-text("${cleanedCaseNumber}")`);
    await caseLink.first().waitFor({ state: 'visible' });
    await caseLink.first().click();
  }
}
