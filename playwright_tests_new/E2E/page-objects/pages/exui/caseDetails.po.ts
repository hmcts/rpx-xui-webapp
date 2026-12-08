import { expect, Locator, Page } from '@playwright/test';
import type { Request, Response } from '@playwright/test';
import { Base } from '../../base';
import { ValidatorUtils } from '../../../utils/validator.utils';
import { TableUtils } from '@hmcts/playwright-common';
import { TIMEOUTS } from '../../../test/documentUpload/constants';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { redactText, redactUrl } = require('../../../../common/reporters/failure-context.cjs') as {
  redactText: (value: unknown) => string;
  redactUrl: (value: unknown) => string;
};
import { remainingNavigationTimeout } from '../../../utils/test-setup/navigationDeadline.js';
import { CaseActionOptions, waitForCaseActionDestination } from '../../../utils/test-setup/caseActionDestination.js';

const validatorUtils = new ValidatorUtils();
const tableUtils = new TableUtils();

export function extractCaseNumberFromUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname;
    return /^\/cases\/case-details\/(?:[^/]+\/[^/]+\/)?(\d{16})\/?$/.exec(pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function scrollTabIntoViewWithDetachedRetry(
  tab: Pick<Locator, 'scrollIntoViewIfNeeded'>,
  deadline: number,
  now: () => number = Date.now
): Promise<void> {
  const scroll = () => {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error('Timed out while scrolling to case details tab.');
    return tab.scrollIntoViewIfNeeded({ timeout: remaining });
  };
  try {
    await scroll();
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/^locator\.scrollIntoViewIfNeeded: Element is not attached to the DOM(?:\n|$)/.test(error.message)
    ) {
      throw error;
    }
    await scroll();
  }
}

export interface CaseFlagItem {
  flagType: string;
  comments: string;
  creationDate: string;
  lastModified: string;
  status: string;
}

const MEDIA_VIEWER_ROUTE_PATTERN = /\/media-viewer(?:\?|$)/;
type CaseTaskSearch = { sequence: number; path: string; empty?: Promise<boolean> };
export class CaseDetailsPage extends Base {
  private taskTabNavigation?: { caseId: string; startedSequence: number };
  private taskSearchSequence = 0;
  private readonly taskSearches: CaseTaskSearch[] = [];
  private readonly taskSearchByRequest = new WeakMap<Request, CaseTaskSearch>();

  readonly container = this.page.locator('exui-case-details-home');

  readonly caseDetailsTabs = this.page.locator('div[role="tab"]');

  readonly caseActionsDropdown = this.page.locator('#next-step');

  readonly caseActionGoButton = this.page.locator('.event-trigger button');
  readonly enabledCaseActionGoButton = this.page.locator('.event-trigger button:enabled');

  readonly submitCaseFlagButton = this.page.locator('ccd-case-edit button[type="submit"]');
  readonly continueButton = this.container.getByRole('button', { name: 'Continue', exact: true });
  readonly submitButton = this.page.getByRole('button', { name: 'Submit' });
  readonly eventTable = this.page.locator('EventLogTable');
  readonly firstNameCell = this.page.locator('tr:has-text("First Name") + td');
  readonly lastNameCell = this.page.locator('tr:has-text("Last Name") + td');
  readonly updateCase = this.page.getByText('Update case', { exact: true });
  readonly historyTable = this.page.locator('table.EventLogTable');
  readonly historyDetailsTable = this.page.locator('table.EventLogDetails');

  // Case details - FindSearch FPL
  readonly caseDetailsTab1 = this.page.locator('div[role="tablist"]');
  readonly ccdCaseReference = this.page.locator('ccd-case-header').getByRole('heading', { level: 2 }).locator('strong');
  readonly tabList = this.page.locator('div[role="tablist"]');
  readonly tablist2 = this.page.getByRole('tab');

  // Case flags
  readonly caseFlagsHeading = this.page.getByRole('heading', { name: 'Case flags', exact: true });
  readonly caseLevelFlagRadio = this.page.getByLabel('Case level');
  readonly callbackValidationErrorSummary = this.page
    .locator('.govuk-error-summary')
    .filter({ hasText: /the callback data failed validation/i })
    .first();

  readonly caseFlagCommentBox = this.page.locator('#flagComments');

  readonly caseFlagApplicantFlagTable = this.page.locator('table.govuk-table.ng-star-inserted');

  readonly commonRadioButtons = this.page.locator('.govuk-radios__item');

  readonly caseAlertSuccessMessage = this.page
    .locator('.hmcts-banner--success .alert-message, .exui-alert .alert-message')
    .first();

  readonly caseNotificationBannerTitle = this.page.locator('#govuk-notification-banner-title');

  readonly caseNotificationBannerBody = this.page.locator('.govuk-notification-banner__heading');
  readonly documentOneRow = this.page
    .getByRole('table', { name: 'case viewer table' })
    .getByRole('row', { name: /^Document 1\b/i })
    .first();
  readonly documentOneAction = this.documentOneRow.locator('a,button').first();

  readonly eventCreationErrorHeading = this.page.getByRole('heading', { name: 'The event could not be created' });
  readonly generalProblemHeading = this.page.getByRole('heading', { name: /there is a problem/i }).first();
  readonly checkYourAnswersHeading = this.page.getByRole('heading', { name: /check your answers/i });
  readonly linkedCaseReferenceInput = this.page.getByLabel('Linked case reference');
  readonly caseLinkReasonSelect = this.page.getByLabel('Reason for link');
  readonly caseLinkOtherDescriptionInput = this.page.getByLabel('Other description');
  readonly caseViewerTable = this.page.getByRole('table', { name: 'case viewer table' });

  // Table locators
  readonly caseTab1Table = this.page.locator('table.tab1');
  readonly caseDocumentsTable = this.page.locator('table.complex-panel-table');
  readonly someMoreDataTable = this.page.locator('table.SomeMoreData');
  readonly divorceDataTable = this.page.locator('table.Data.ng-star-inserted');
  readonly divorceDataSubTable = this.caseViewerTable.locator('table.complex-panel-table table').first();

  // Task List tab
  readonly taskListContainer = this.page.locator('.active-tasks-container');
  readonly taskItem = this.taskListContainer.locator('exui-case-task');
  readonly taskAlerts = this.page.locator('#alertMessage');
  // Search case (16 Digit Search)
  readonly caseProgressMessage = this.page.locator('#progress_legalOfficer_updateTrib_dismissed_under_rule_31');
  readonly resultsNotFoundHeading = this.page.locator('exui-no-results').getByRole('heading', { level: 1 });
  readonly backLink = this.page.locator('exui-no-results .govuk-width-container .govuk-back-link');

  // Restricted Access
  readonly restrictedAccessContainer = this.page.locator('exui-restricted-case-access-container');

  // GlobalSearch
  readonly tabsCount = this.page.locator('.mat-tab-label-container .mat-tab-list');
  readonly caseSummaryHeading = this.page.locator('#case-viewer-field-read--caseSummaryTabHeading');
  readonly addOrRemoveFlagsLink = this.page.locator('#addCaseFlagEventLink');
  readonly extend26WeekTimelineLink = this.page.locator('#extend26WeekTimelineLink');
  //Find Search
  readonly findSearchTabsCount = this.page.locator('.mat-tab-list');

  constructor(page: Page) {
    super(page);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) this.taskTabNavigation = undefined;
    });
    page.on('request', (request) => this.recordCaseTaskSearch(request));
    page.on('response', (response) => this.recordCaseTaskSearchResponse(response));
    page.on('requestfailed', (request) => {
      const search = this.taskSearchByRequest.get(request);
      if (search) search.empty = undefined;
    });
  }

  private recordCaseTaskSearch(request: Request): void {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'POST' || !/^\/workallocation\/case\/task\/[^/]+$/.test(path)) return;
    const search = { sequence: ++this.taskSearchSequence, path };
    this.taskSearchByRequest.set(request, search);
    this.taskSearches.push(search);
    if (this.taskSearches.length > 500) this.taskSearches.shift();
  }

  private recordCaseTaskSearchResponse(response: Response): void {
    const search = this.taskSearchByRequest.get(response.request());
    if (!search) return;
    const status = response.status();
    if (status >= 200 && status < 300) {
      search.empty = response.json().then(
        (body) => Array.isArray(body) && body.length === 0,
        () => false
      );
    }
  }

  // Internal helper: obtain rows either from a selector string or a Locator
  private async _runOnRows<T>(selector: string | Locator, fn: (rows: Element[]) => T): Promise<T> {
    if (typeof selector !== 'string') {
      // Locator: evaluate on the located rows
      return selector.locator('tr').evaluateAll(fn);
    }
    // Validate selector to prevent injection - only allow safe characters
    if (!/^[a-zA-Z0-9._#[\]="'\s:>+~-]+$/.test(selector)) {
      throw new Error('Invalid CSS selector: contains potentially unsafe characters');
    }
    // Selector string: use page.$$eval to run fn in page context
    return this.page.$$eval(`${selector} tr`, fn);
  }

  getTableByName(tableName: string) {
    return this.page.getByRole('table', { name: tableName, exact: true });
  }

  async waitForTableByName(tableName: string, options?: { timeoutMs?: number }) {
    const timeoutMs =
      options?.timeoutMs ??
      this.getRecommendedTimeoutMs({
        min: TIMEOUTS.TABLE_VISIBLE,
        max: 30_000,
        multiplier: 2,
        fallback: 20_000,
      });
    const table = this.getTableByName(tableName);
    await table.waitFor({ state: 'visible', timeout: timeoutMs });
    return table;
  }

  /**
   * Parse CCD key-value table (case details tabs)
   * @param selector - CSS selector string or Playwright Locator
   * @returns Object with key-value pairs from the table
   */
  async parseKeyValueTable(selector: string | Locator): Promise<Record<string, string>> {
    return tableUtils.parseKeyValueTable(selector, this.page);
  }

  /**
   * Parse data table with headers (collections, documents, flags)
   * @param selector - CSS selector string or Playwright Locator
   * @returns Array of row objects
   */
  async parseDataTable(selector: string | Locator): Promise<Array<Record<string, string>>> {
    return tableUtils.parseDataTable(selector, this.page);
  }

  /**
   * Get case details tab data as key-value pairs
   * @param tabClass - CSS class name for the tab table (e.g., 'tab1')
   */
  async getCaseDetailsTabData(tabClass: string): Promise<Record<string, string>> {
    const tableLocator = this.page.locator('.case-viewer-container').locator(`table.${tabClass}`);
    try {
      await tableLocator.waitFor({ state: 'visible', timeout: TIMEOUTS.TABLE_VISIBLE });
      return this.parseKeyValueTable(tableLocator);
    } catch (error) {
      // Primary table not found, fall back to generic tabpanel table
      this.logger.error(`Table with class '${tabClass}' not found, using fallback selector`, error);
      const fallbackTable = this.page
        .locator('[role="tabpanel"]')
        .filter({ has: this.page.locator('table') })
        .first()
        .locator('table')
        .first();
      await fallbackTable.waitFor({ state: 'visible', timeout: TIMEOUTS.TABLE_VISIBLE });
      return this.parseKeyValueTable(fallbackTable);
    }
  }

  /**
   * Get documents list from documents table
   */
  async getDocumentsList(): Promise<Array<Record<string, string>>> {
    const tables = await this.page.locator('table').elementHandles();
    let targetIndex = -1;

    for (let i = 0; i < tables.length; i++) {
      const hasHeaders = await tables[i].evaluate((table: Element) => {
        const thead = table.querySelector(':scope > thead');
        if (!thead) {
          return false;
        }
        const headerCells = new Set(Array.from(thead.querySelectorAll('th, td')).map((el) => (el.textContent || '').trim()));
        return headerCells.has('Number') && headerCells.has('Document Category') && headerCells.has('Type of Document');
      });
      if (hasHeaders) {
        targetIndex = i;
        break;
      }
    }

    if (targetIndex >= 0) {
      const documentsTable = this.page.locator('table').nth(targetIndex);
      await documentsTable.waitFor({ state: 'visible', timeout: TIMEOUTS.TABLE_VISIBLE });
      return this.parseDataTable(documentsTable);
    }

    const fallbackTable = this.caseDocumentsTable.first();
    await fallbackTable.waitFor({ state: 'visible', timeout: TIMEOUTS.TABLE_VISIBLE });
    return this.parseDataTable(fallbackTable);
  }

  async trRowsToObjectInPage(selector: string | Locator): Promise<Record<string, string>> {
    if (!selector) {
      return {};
    }

    const fn = (rows: Element[]) => {
      const trailingSortIndicatorRegex = /[▲▼⇧⇩⯅⯆]\s*$/g;

      function findFirstText(node: Node | null): string {
        if (!node) {
          return '';
        }
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE) {
            const t = (child.textContent || '').trim();
            if (t) {
              return t;
            }
          } else if (child.nodeType === Node.ELEMENT_NODE) {
            const t = findFirstText(child);
            if (t) {
              return t;
            }
          }
        }
        return '';
      }

      const out: Record<string, string> = {};
      const dataRows = Array.from(rows).filter((row) => {
        const el = row;
        if (el.hasAttribute?.('hidden')) {
          return false;
        }
        if (row instanceof HTMLElement && row.hidden) {
          return false;
        }
        const style = globalThis.getComputedStyle(el);
        if (!style) {
          return false;
        }
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
        if (el.getClientRects().length === 0) {
          return false;
        }
        return true;
      });

      for (const row of dataRows) {
        // Only the row's own direct-child cells: querySelectorAll would also pull in
        // header/data cells from any nested table rendered inside a value cell (e.g. a
        // multi-select-list field's own accessible table), double-counting them as cells.
        const cells = Array.from(row.children).filter(
          (cell) =>
            (cell.tagName === 'TH' || cell.tagName === 'TD') &&
            !(cell.tagName === 'TD' && cell.classList.contains('case-field-change'))
        );
        if (cells.length < 2) {
          continue;
        }

        // Clone the key cell and strip nested table headers/captions so visually-hidden
        // accessible text (e.g. "Value", "Multi selection table") isn't picked up as the label.
        const keyCellClone = cells[0].cloneNode(true) as Element;
        keyCellClone.querySelectorAll('thead, th, caption').forEach((t) => t.remove());
        const rawKey = findFirstText(keyCellClone).replace(trailingSortIndicatorRegex, '').trim();
        if (!rawKey) {
          continue;
        }
        const valueParts = cells
          .slice(1)
          .map((c) => {
            const clone = c.cloneNode(true) as Element;
            // Strip nested table headers/captions only, keeping the actual data cells (e.g. a
            // multi-select-list field's selected values) so the real value survives.
            clone.querySelectorAll('thead, th, caption').forEach((t) => t.remove());
            return findFirstText(clone).replace(trailingSortIndicatorRegex, '').trim();
          })
          .filter(Boolean);
        const value = valueParts.join(' ').replaceAll(/\s+/g, ' ').trim();

        // Preserve the first occurrence of a repeated key (do not overwrite)
        if (!Object.prototype.hasOwnProperty.call(out, rawKey)) {
          out[rawKey] = value;
        }
      }
      return out;
    };

    return this._runOnRows(selector, fn);
  }

  /**
   * Read a table and return an array of row objects where keys are header texts
   * taken from the first TR, and values are the corresponding cell text.
   * Reads the header row and skips reading any hidden rows.
   */
  async trTableToObjectsInPage(selector: string | Locator): Promise<Record<string, string>[]> {
    if (!selector) {
      return [];
    }

    const fn = (rows: Element[]) => {
      const trailingSortIndicatorRegex = /[▲▼⇧⇩⯅⯆]\s*$/g;
      const arr: Record<string, string>[] = [];
      if (!rows || rows.length === 0) {
        return arr;
      }

      // header is first tr
      const headerRow = rows[0];
      const sanitize = (s: string) => (s || '').replace(trailingSortIndicatorRegex, '').trim();
      const headers = Array.from(headerRow.querySelectorAll('th, td'))
        .filter((cell) => !(cell.tagName === 'TD' && cell.classList.contains('case-field-change')))
        .map((h) => {
          const clone = h.cloneNode(true) as Element;
          clone.querySelectorAll('table').forEach((t) => t.remove());
          return sanitize(clone.textContent || '');
        });

      // data rows are after header; filter hidden rows
      const dataRows = Array.from(rows)
        .slice(1)
        .filter((row) => {
          if (row instanceof HTMLTableRowElement && row.hidden) {
            return false;
          }
          const style = globalThis.getComputedStyle(row);
          if (!style) {
            return false;
          }
          if (style.display === 'none' || style.visibility === 'hidden') {
            return false;
          }
          if (row.getClientRects().length === 0) {
            return false;
          }
          return true;
        });

      for (const row of dataRows) {
        const cells = Array.from(row.querySelectorAll('th, td')).filter(
          (cell) => !(cell.tagName === 'TD' && cell.classList.contains('case-field-change'))
        );
        if (cells.length === 0) {
          continue;
        }
        const obj: Record<string, string> = {};
        for (let i = 0; i < cells.length; i++) {
          const key = headers[i] || `column_${i + 1}`;
          const cellClone = cells[i].cloneNode(true) as Element;
          cellClone.querySelectorAll('table').forEach((t) => t.remove());
          const cellText = cellClone.textContent || '';
          const value = sanitize(cellText).replace(/\s+/g, ' ');
          // Preserve the first occurrence of a repeated header key in the row
          if (!Object.prototype.hasOwnProperty.call(obj, key)) {
            obj[key] = value;
          }
        }
        arr.push(obj);
      }
      return arr;
    };

    return this._runOnRows(selector, fn);
  }

  async mapHistoryTable(): Promise<Record<string, string>[]> {
    if ((await this.historyTable.count()) === 0) {
      throw new Error('History table not found on page');
    }
    const headers = (await this.historyTable.locator('thead tr th').allInnerTexts()).map((h) => h.replaceAll(/\t.*/g, ''));
    const rows = this.historyTable.locator('tbody tr');
    const rowCount = await rows.count();
    const data: Record<string, string>[] = [];

    for (let i = 0; i < rowCount; i++) {
      const cells = await rows.nth(i).locator('th, td').allInnerTexts();
      const row: Record<string, string> = {};

      for (let j = 0; j < headers.length; j++) {
        row[headers[j]] = cells[j] ?? '';
      }

      data.push(row);
    }

    return data;
  }

  async getCaseHistoryByEvent(event: string): Promise<{
    updateRow: Record<string, string> | undefined;
    updateDate: string;
    updateAuthor: string;
    expectedDate: string;
  }> {
    const rows = await this.mapHistoryTable();
    const updateRow = rows.find((r) => r.Event === event);
    const updateDate = updateRow?.Date || '';
    const updateAuthor = updateRow?.Author || '';
    const expectedDate = await this.todaysDateFormatted();

    return { updateRow, updateDate, updateAuthor, expectedDate };
  }

  async getCaseNumberFromAlert(): Promise<string> {
    await this.caseAlertSuccessMessage.waitFor({ state: 'visible', timeout: TIMEOUTS.ALERT_VISIBLE });
    const alertText = await this.caseAlertSuccessMessage.innerText();
    const caseNumberMatch = validatorUtils.DIVORCE_CASE_NUMBER_REGEX.exec(alertText);
    if (!caseNumberMatch) {
      this.logger.error('Failed to extract case number from alert', { alertLength: alertText?.length });
      throw new Error('Failed to extract case number from alert');
    }
    return caseNumberMatch[0];
  }

  async getCaseNumberFromUrl(): Promise<string> {
    const caseNumberMatch = extractCaseNumberFromUrl(this.page.url());
    if (!caseNumberMatch) {
      this.logger.error('Failed to extract valid case number from URL', {
        urlLength: this.page.url().length,
      });
      throw new Error('Failed to extract valid case number from URL');
    }
    return caseNumberMatch;
  }

  async getCurrentPageUrl(): Promise<string> {
    return this.page.url();
  }

  async reopenCaseDetails(caseDetailsUrl: string): Promise<void> {
    await this.page.goto(caseDetailsUrl);
    await this.caseActionsDropdown.waitFor({ state: 'visible', timeout: 60000 });
    await this.caseActionGoButton.waitFor({ state: 'visible', timeout: 60000 });
  }

  async getCaseViewerRowByName(rowName: string): Promise<Locator> {
    await this.caseViewerTable.waitFor({ state: 'visible', timeout: TIMEOUTS.TABLE_VISIBLE });

    const rows = this.caseViewerTable.locator('tr');
    const rowCount = await rows.count();
    const normalizedTarget = rowName.trim();

    for (let index = 0; index < rowCount; index += 1) {
      const row = rows.nth(index);
      const firstCell = row.locator('th:first-child, td:first-child').first();
      const firstCellCount = await firstCell.count();
      if (!firstCellCount) {
        continue;
      }

      const firstCellText = (await firstCell.innerText()).trim();
      if (firstCellText === normalizedTarget) {
        return row;
      }
    }

    throw new Error(`Unable to find case viewer row with first-cell label "${rowName}"`);
  }

  async selectCaseAction(action: string, options: CaseActionOptions = {}) {
    if (!options.expectedPath && !options.expectedLocator) {
      throw new Error('Selecting a case action requires an expected path or locator.');
    }
    const deadlineMs = Date.now() + (options.timeoutMs ?? 30_000);
    const remaining = () => remainingNavigationTimeout(deadlineMs, `selecting case action "${action}"`);
    await this.caseActionGoButton.waitFor({ state: 'visible', timeout: remaining() });
    await this.caseActionsDropdown.waitFor({ state: 'visible', timeout: remaining() });
    const availableOptions = await this.caseActionsDropdown.locator('option').evaluateAll((options) =>
      options
        .map((option) => ({
          label: (option.textContent ?? '').trim(),
          value: (option as HTMLOptionElement).value,
        }))
        .filter((option) => option.label || option.value)
    );
    const matchingOption = availableOptions.find((option) => option.label === action || option.value.trim() === action);
    if (!matchingOption) {
      throw new Error(
        `Case action "${action}" is not available. Available actions: ${availableOptions.map((option) => option.label || option.value).join(', ')}`
      );
    }
    await this.caseActionsDropdown.selectOption(matchingOption.value, { timeout: remaining() });
    await this.waitForSpinnerToComplete('before submitting case action', remaining());
    // The toolkit keeps Go disabled until the trigger form is valid, so this proves the selection was applied.
    await this.enabledCaseActionGoButton.waitFor({ state: 'visible', timeout: remaining() });
    await this.caseActionGoButton.click({ timeout: remaining() });
    try {
      await this.waitForSpinnerToComplete('after selecting case action', remaining());
      await this.page.waitForLoadState('domcontentloaded', { timeout: remaining() });
      await waitForCaseActionDestination(this.page, action, options, deadlineMs, this.eventCreationErrorHeading);
    } catch (error) {
      if (options.retry !== false) throw error;
      const spinnerVisible = await this.page
        .locator('xuilib-loading-spinner:visible')
        .first()
        .isVisible()
        .catch(() => false);
      const eventErrorVisible = await this.eventCreationErrorHeading.isVisible().catch(() => false);
      const expectedTarget =
        options.expectedTarget ??
        (typeof options.expectedPath === 'string' ? options.expectedPath : options.expectedPath?.toString()) ??
        options.expectedLocator?.toString() ??
        'unspecified';
      throw new Error(
        `Case action "${redactText(action)}" did not reach expected target "${redactText(expectedTarget)}" ` +
          `(url=${redactUrl(this.page.url())}; selectedOption=${redactText(`${matchingOption.label} (${matchingOption.value})`)}; ` +
          `spinnerVisible=${spinnerVisible}; eventErrorVisible=${eventErrorVisible}; cause=${redactText(error)})`
      );
    }
  }

  private async waitForSpinnerToComplete(context: string, timeoutMs?: number) {
    const effectiveTimeoutMs = timeoutMs ?? this.getRecommendedTimeoutMs();
    const spinner = this.page.locator('xuilib-loading-spinner:visible').first();
    try {
      await spinner.waitFor({ state: 'hidden', timeout: effectiveTimeoutMs });
    } catch (error) {
      const stillVisible = await spinner.isVisible().catch(() => false);
      if (stillVisible) {
        throw new Error(`Spinner still visible ${context}`);
      }
      this.logger.warn('Spinner hidden wait failed, proceeding because spinner not visible', { context, error });
    }
  }

  async selectCaseDetailsEvent(action: string, options: CaseActionOptions) {
    await this.selectCaseAction(action, options);
  }

  async openLinkCasesEvent(): Promise<void> {
    await this.selectCaseAction('Link cases', { expectedLocator: this.linkedCaseReferenceInput });
    await this.caseLinkReasonSelect.waitFor({ state: 'visible' });
  }

  async fillCaseLinkDetails(options: {
    linkedCaseReference: string;
    reasonLabel: string;
    otherDescription?: string;
  }): Promise<void> {
    await this.linkedCaseReferenceInput.fill(options.linkedCaseReference);
    await this.caseLinkReasonSelect.selectOption({ label: options.reasonLabel });
    if (options.otherDescription !== undefined) {
      await this.caseLinkOtherDescriptionInput.waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
      await this.caseLinkOtherDescriptionInput.fill(options.otherDescription);
    }
  }

  async continueCaseEvent(): Promise<void> {
    await this.continueButton.click();
  }

  async submitCaseEvent(): Promise<void> {
    await this.submitButton.click();
  }

  async selectFirstRadioOption() {
    await this.commonRadioButtons.first().getByRole('radio').check();
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after selecting first radio option');
  }

  async todaysDateFormatted(): Promise<string> {
    return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  // Case flag methods
  async addFlagComment(comment: string) {
    await this.caseFlagCommentBox.fill(comment);
    await this.submitCaseFlagButton.click();
  }

  async selectPartyFlagTarget(target: string, flagType: string) {
    if (await this.hasCallbackValidationErrorAlert()) {
      throw new Error('Callback data failed validation before selecting party flag target.');
    }
    await this.partyFlagTarget(target).check();
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after selecting party flag target');
    const flagTypeRadio = this.commonRadioButtons.getByLabel(flagType);
    const usesLanguageSearch = !(await flagTypeRadio.isVisible({ timeout: 2_000 }).catch(() => false)) && flagType === 'Welsh';
    if (usesLanguageSearch) {
      // The current reference data groups Welsh flags below Language Interpreter. Older
      // environments exposed Welsh as a radio, so only use the language search when present.
      const languageInterpreterRadio = this.commonRadioButtons.getByLabel('Language Interpreter', { exact: true });
      await languageInterpreterRadio.waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
      await languageInterpreterRadio.check();
      await this.submitCaseFlagButton.click();
      await this.waitForSpinnerToComplete('after selecting the language interpreter flag category');
      const languageSearch = this.page.getByRole('combobox', { name: 'Language search box', exact: true });
      await languageSearch.fill(flagType);
      const languageOption = this.page.getByRole('option', { name: flagType, exact: true });
      await languageOption.waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
      await languageOption.click();
    } else {
      await flagTypeRadio.waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
      await flagTypeRadio.check();
    }
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after selecting party flag type');
    if (!usesLanguageSearch) {
      await this.selectFirstRadioOption();
    }
    await this.addFlagComment(`${flagType} ${target}`);
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after submitting party flag');
  }

  async selectCaseFlagTarget(flagType: string) {
    await this.caseLevelFlagRadio.check();
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after selecting case level');
    await this.page.getByLabel(flagType).waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
    await this.page.getByLabel(flagType).check();
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after selecting case flag type');
    await this.caseFlagCommentBox.fill(`${flagType}`);
    await this.submitCaseFlagButton.click();
    await this.waitForSpinnerToComplete('after submitting case flag comment');
    await this.page.getByRole('heading', { name: 'Confirm the status of the flag', exact: true }).waitFor({
      state: 'visible',
      timeout: this.getRecommendedTimeoutMs(),
    });
    await this.page.getByRole('radio', { name: 'Active', exact: true }).check();
    await this.page.getByRole('button', { name: 'Continue', exact: true }).click();
    await this.page.getByRole('heading', { name: 'Review flag details', exact: true }).waitFor({
      state: 'visible',
      timeout: this.getRecommendedTimeoutMs(),
    });
    await this.page.getByRole('button', { name: 'Submit', exact: true }).click();
    await this.waitForSpinnerToComplete('after final case flag submit');
  }

  partyFlagTarget(target: string): Locator {
    return this.page.getByRole('radio', { name: `${target} (${target})`, exact: true });
  }

  async hasCallbackValidationErrorAlert(timeoutMs = 1000): Promise<boolean> {
    const callbackValidationAlert = this.page
      .getByRole('alert')
      .filter({ hasText: /callback data failed validation/i })
      .first();
    return callbackValidationAlert.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  caseViewerRow(label: string): Locator {
    return this.caseViewerTable.getByRole('row', { name: label });
  }

  async selectCaseDetailsTab(tabName: string) {
    const tabLoadTimeoutMs = this.getRecommendedTimeoutMs({
      min: 15_000,
      max: 30_000,
      multiplier: 3,
      fallback: 30_000,
    });
    const deadlineMs = Date.now() + tabLoadTimeoutMs;
    const remaining = () => remainingNavigationTimeout(deadlineMs, `selecting "${tabName}" tab`);
    await this.waitForCaseDetailsTabsReady(tabLoadTimeoutMs, deadlineMs);
    const escapedTabName = tabName.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    const tab = this.page.getByRole('tab', { name: new RegExp(escapedTabName, 'i') }).first();
    await tab.waitFor({ state: 'visible', timeout: remaining() });
    // Material translates its tab strip; visible DOM tabs can still be clipped outside it.
    while (Date.now() < deadlineMs) {
      remaining();
      await scrollTabIntoViewWithDetachedRetry(tab, deadlineMs);
      const direction = await tab.evaluate((element) => {
        const viewport = element
          .closest('mat-tab-header, .mat-mdc-tab-header')
          ?.querySelector('.mat-mdc-tab-label-container, .mat-tab-label-container');
        if (!viewport) return undefined;
        const bounds = viewport.getBoundingClientRect();
        const target = element.getBoundingClientRect();
        // Match the click point clipped to the browser viewport, even for wide tabs.
        const clickX = (Math.max(0, target.left) + Math.min(window.innerWidth, target.right)) / 2;
        if (clickX < bounds.left) return 'before';
        if (clickX > bounds.right) return 'after';
        return undefined;
      });
      if (!direction) break;
      // Material supplies no accessible name for these pagination controls.
      await this.container
        .locator(`.mat-mdc-tab-header-pagination-${direction}, .mat-tab-header-pagination-${direction}`)
        .first()
        .click({ timeout: remaining() });
    }
    await tab.click({ timeout: remaining() });
    await this.waitForSpinnerToComplete(`after selecting "${tabName}" tab`, remaining());

    const controlledPanelId = await tab.getAttribute('aria-controls', { timeout: remaining() });
    const tabPanel = controlledPanelId
      ? this.page.locator(`#${controlledPanelId}`)
      : this.page.locator('[role="tabpanel"]:visible').first();
    await this.waitForTabPanelReadiness(tabPanel, deadlineMs);
    await tab.and(this.page.locator('[aria-selected="true"]')).waitFor({ state: 'visible', timeout: remaining() });
  }

  async waitForCaseDetailsReady(timeoutMs = 30_000): Promise<void> {
    await this.waitForCaseDetailsTabsReady(timeoutMs);
  }

  async openCaseDetails(jurisdiction: string, caseType: string, caseId: string, timeoutMs = 30_000): Promise<void> {
    await this.gotoCaseDetailsPath(`/cases/case-details/${jurisdiction}/${caseType}/${caseId}`, timeoutMs);
    await this.waitForCaseDetailsReady(timeoutMs);
  }

  async openTasksTab(jurisdiction: string, caseType: string, caseId: string, timeoutMs = 30_000): Promise<void> {
    let startedSequence = this.taskSearchSequence;
    const markNavigationAttempt = () => {
      startedSequence = this.taskSearchSequence;
    };
    this.taskTabNavigation = undefined;
    await this.gotoCaseDetailsPath(
      `/cases/case-details/${jurisdiction}/${caseType}/${caseId}/tasks`,
      timeoutMs,
      markNavigationAttempt
    );
    await this.taskListContainer.waitFor({ state: 'visible', timeout: timeoutMs }).catch(async (error: Error) => {
      startedSequence = this.taskSearchSequence;
      await this.gotoCaseDetailsPath(
        `/cases/case-details/${jurisdiction}/${caseType}/${caseId}/tasks`,
        timeoutMs,
        markNavigationAttempt
      );
      await this.taskListContainer.waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => {
        throw error;
      });
    });
    await this.exuiSpinnerComponent.wait();
    this.taskTabNavigation = { caseId, startedSequence };
  }

  private async gotoCaseDetailsPath(targetUrl: string, timeoutMs: number, beforeAttempt?: () => void): Promise<void> {
    let lastError: unknown;
    const targetPath = targetUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const targetPattern = new RegExp(`${targetPath}(?:[/?#]|$)`);

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        beforeAttempt?.();
        await this.page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
        await this.page.waitForURL(targetPattern, { timeout: timeoutMs }).catch(() => undefined);
        if (!targetPattern.test(this.page.url())) {
          throw new Error(`Case details navigation did not reach ${targetUrl}; current URL is ${this.page.url()}`);
        }
        if (/chrome-error:\/\/chromewebdata/i.test(this.page.url())) {
          throw new Error(`Case details navigation reached ${this.page.url()}`);
        }
        return;
      } catch (error) {
        lastError = error;
        if (attempt >= 3 || !this.isTransientNavigationError(error)) {
          throw error;
        }
        await this.page.waitForTimeout(Math.min(1_000, timeoutMs));
      }
    }

    throw new Error(`Case details navigation failed for ${targetUrl}: ${String(lastError)}`);
  }

  private isTransientNavigationError(error: unknown): boolean {
    return (
      error instanceof Error &&
      /ERR_SOCKET_NOT_CONNECTED|ERR_ABORTED|net::ERR|Navigation failed|interrupted.*navigation|chrome-error:\/\/chromewebdata|did not reach/i.test(
        error.message
      )
    );
  }

  getRoleAccessSection(title: 'Judiciary' | 'Legal Ops'): Locator {
    return this.page.locator('exui-role-access-section').filter({
      has: this.page.getByRole('heading', { level: 2, name: title }),
    });
  }

  getAddExclusionLink(): Locator {
    return this.page.locator('a.govuk-link[href*="/role-access/add-exclusion"]').first();
  }

  getAllocateJudicialRoleLink(): Locator {
    return this.getRoleAccessSection('Judiciary').getByRole('link', { name: 'Allocate a judicial role' });
  }

  getAllocateLegalOpsRoleLink(): Locator {
    return this.getRoleAccessSection('Legal Ops').getByRole('link', { name: 'Allocate a legal ops role' });
  }

  getManageRoleLink(sectionTitle: 'Judiciary' | 'Legal Ops'): Locator {
    return this.getRoleAccessSection(sectionTitle).getByRole('link', { name: 'Manage' });
  }

  async openRoleActions(sectionTitle: 'Judiciary' | 'Legal Ops'): Promise<void> {
    await this.getManageRoleLink(sectionTitle).click();
  }

  getRoleActionLink(sectionTitle: 'Judiciary' | 'Legal Ops', action: 'Reallocate' | 'Remove Allocation'): Locator {
    return this.getRoleAccessSection(sectionTitle).getByRole('link', { name: action });
  }

  getDeleteExclusionLink(): Locator {
    return this.page.locator('exui-exclusions-table').getByRole('link', { name: 'Delete' });
  }

  getExclusionsTable(): Locator {
    return this.page.locator('exui-exclusions-table table.govuk-table').first();
  }

  async openRolesAndAccessTab(caseId: string): Promise<void> {
    await this.openCaseDetails('IA', 'Asylum', caseId);

    await this.selectCaseDetailsTab('Roles and access');
    await this.page.waitForURL(new RegExp(`/cases/case-details/IA/Asylum/${caseId}(?:/roles-and-access)?(?:#.*)?$`));
    await expect(this.page.getByRole('heading', { level: 2, name: 'Roles and access' })).toBeVisible();
  }

  async openDocumentOne() {
    await this.documentOneAction.waitFor({ state: 'visible', timeout: this.getRecommendedTimeoutMs() });
    await this.documentOneAction.click();
  }

  async openDocumentOneInMediaViewer(): Promise<Page> {
    const timeout = this.getRecommendedTimeoutMs({ max: 45_000, fallback: 45_000 });
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const popupPromise = this.page.waitForEvent('popup', { timeout }).then(async (popup) => {
        await popup.waitForURL(MEDIA_VIEWER_ROUTE_PATTERN, { timeout });
        return popup;
      });
      const samePagePromise = this.page.waitForURL(MEDIA_VIEWER_ROUTE_PATTERN, { timeout }).then(() => this.page);

      await this.openDocumentOne();

      const openedPage = await Promise.any([popupPromise, samePagePromise]).catch(() => undefined);
      if (openedPage) {
        return openedPage;
      }

      const matchingPage = this.page
        .context()
        .pages()
        .find((candidate) => MEDIA_VIEWER_ROUTE_PATTERN.test(candidate.url()));
      if (matchingPage) {
        return matchingPage;
      }
    }

    throw new Error(
      `Media Viewer did not open within ${timeout}ms after selecting Document 1 across ${maxAttempts} attempts. ` +
        `Current URL: ${this.page.url()}; open pages: ${this.page
          .context()
          .pages()
          .map((candidate) => candidate.url())
          .join(', ')}`
    );
  }

  async waitForDocumentOneRowToContain(expectedText: string, timeoutMs = 45_000): Promise<void> {
    await expect
      .poll(
        async () => {
          await this.selectCaseDetailsTab('Tab 1').catch(() => undefined);
          const rowVisible = await this.documentOneRow.isVisible().catch(() => false);
          if (!rowVisible) {
            return '';
          }
          return await this.documentOneRow.innerText().catch(() => '');
        },
        { timeout: timeoutMs, intervals: [1_000, 2_000, 3_000] }
      )
      .toContain(expectedText);
  }

  async getTabCount() {
    const tabsCount = await this.tablist2.count();
    return tabsCount;
  }

  private async waitForCaseDetailsTabsReady(timeoutMs: number, deadlineMs = Date.now() + timeoutMs): Promise<void> {
    const remaining = () => remainingNavigationTimeout(deadlineMs, 'waiting for case details tabs');
    await this.container.waitFor({ state: 'visible', timeout: remaining() });
    await this.tabList.waitFor({ state: 'visible', timeout: remaining() });

    while (Date.now() < deadlineMs) {
      const visibleTabCount = await this.tablist2.evaluateAll(
        (tabs) =>
          tabs.filter((tab) => {
            const element = tab as HTMLElement;
            return !element.hidden && element.offsetParent !== null;
          }).length
      );
      if (visibleTabCount > 0) {
        return;
      }
      await this.page.waitForTimeout(Math.min(200, remaining()));
    }
    throw new Error(`Case details tabs did not become visible within ${timeoutMs}ms.`);
  }

  private async waitForTabPanelReadiness(tabPanel: Locator, deadlineMs: number): Promise<void> {
    const remaining = () => remainingNavigationTimeout(deadlineMs, 'waiting for case details tab panel');
    await tabPanel.waitFor({ state: 'visible', timeout: remaining() });
    const structuredContent = tabPanel.locator('table, form, ccd-read-collection-field, ccd-read-complex-type-field');
    const structuredContentCount = await structuredContent.count();
    if (structuredContentCount > 0) {
      await structuredContent.first().waitFor({ state: 'visible', timeout: remaining() });
      return;
    }

    const panelText = (await tabPanel.innerText({ timeout: remaining() })).trim();
    if (panelText.length > 0) {
      return;
    }
    await tabPanel.locator('*').first().waitFor({ state: 'attached', timeout: remaining() });
  }

  /**
   * Returns task key/value rows for each task as an array of objects.
   * Each object maps row label -> row value for a single task.
   */
  async getTaskKeyValueRows(): Promise<Record<string, string>[]> {
    await this.taskListContainer.waitFor({ state: 'visible' });
    await this.waitForSpinnerToComplete('while loading case tasks');
    try {
      await this.taskItem.first().waitFor({ state: 'visible' });
    } catch (error) {
      const emptyTaskList =
        (await this.taskItem.count()) === 0 &&
        (await this.taskListContainer.isVisible()) &&
        !(await this.page.locator('xuilib-loading-spinner:visible').first().isVisible());
      if (emptyTaskList) {
        const navigation = this.taskTabNavigation;
        const latestSearch = () =>
          navigation &&
          this.taskSearches
            .filter(
              (call) =>
                call.path === `/workallocation/case/task/${encodeURIComponent(navigation.caseId)}` &&
                call.sequence > navigation.startedSequence
            )
            .pop();
        const search = latestSearch();
        const empty = search?.empty;
        if (
          search &&
          empty &&
          (await empty) &&
          search.empty === empty &&
          search === latestSearch() &&
          this.taskTabNavigation === navigation
        )
          return [];
        throw new Error('Case task search did not succeed with an empty task array.');
      }
      throw error;
    }
    const taskCount = await this.taskItem.count();

    const results: Record<string, string>[] = [];

    for (let i = 0; i < taskCount; i++) {
      const task = this.taskItem.nth(i);
      const title = (await task.locator('p.govuk-body').innerText()).replace(/\s+/g, ' ').trim();
      const rows = task.locator('.govuk-summary-list__row');
      const rowCount = await rows.count();
      const taskData: Record<string, string> = {};

      if (title) {
        taskData['Title'] = title;
      }

      for (let j = 0; j < rowCount; j++) {
        const row = rows.nth(j);
        const key = (await row.locator('.govuk-summary-list__key .row-padding').innerText()).trim();
        const valueEl = row.locator('.govuk-summary-list__value');
        const rawText = (await valueEl.innerText()).replace(/\s+/g, ' ').trim();
        // Also capture the rendered HTML so tests can assert on links and markdown output
        const rawHtml = (await valueEl.evaluate((el: HTMLElement) => el.innerHTML || '')).trim();
        // If markdown rendered as headings, prefer returning value starting with the first heading
        let value = rawText;
        // Prefer a rendered heading if present; use evaluate to avoid locator timeouts
        const heading = await valueEl.evaluate((el: HTMLElement) => {
          const h = el.querySelector('h1,h2,h3') as HTMLElement | null;
          return h ? (h.textContent || '').trim() : '';
        });
        if (heading) {
          if (!value.startsWith(heading)) {
            value = `${heading}${value ? ' ' + value : ''}`.trim();
          }
        }
        if (key) {
          taskData[key] = value;
          // expose HTML for assertions (e.g. verify anchor hrefs rendered from markdown)
          taskData[`${key} HTML`] = rawHtml;
        }
      }

      if (Object.keys(taskData).length > 0) {
        results.push(taskData);
      }
    }

    return results;
  }
}
