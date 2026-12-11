import { expect, Locator, Page } from '@playwright/test';
import { HearingJourneyModel } from '../../../utils/hearing-model.ts';

type HearingAction = 'view-details' | 'view-or-edit' | 'cancel' | 'add-or-edit' | 'link';

export class HearingsTabPage {
  constructor(private readonly page: Page) {}

  readonly container = this.page.locator('exui-case-hearings, exui-case-hearings-ce');
  readonly emptyState = this.page.getByText('No current and upcoming hearings found', { exact: false });
  readonly reloadButton = this.page.locator('#reload-hearing-tab');
  readonly loadErrorMessage = this.container.getByText(
    'There was a system error and your request could not be processed. Please try again.',
    {
      exact: true,
    }
  );
  readonly requestHearingButton = this.page.getByRole('button', { name: /request a hearing/i });
  readonly continueButton = this.page.getByRole('button', { name: /^continue$/i });
  readonly backLink = this.page.getByRole('link', { name: /^back$/i });
  readonly linkedHearingRadio = this.page.locator('#linked-form input[type="radio"]').first();
  readonly particularOrderRadio = this.page.locator('#particularOrder');
  readonly hearingOrderSelects = this.page.locator('select[id^="hearingsOrder"]');
  readonly viewDetailsButtons = this.page.locator('[id^="link-view-details-"]');
  readonly additionalSecurityYes = this.page.locator('#addition-security-confirmation #additionalSecurityYes');
  readonly additionalSecurityNo = this.page.locator('#addition-security-confirmation #additionalSecurityNo');

  readonly doNotCancelHearingLink = this.page.getByRole('link', { name: 'Do not cancel hearing', exact: true });
  readonly linkedSummaryRows = this.page.locator('exui-check-your-answers tbody tr');
  readonly editLinkedHearingsButton = this.page.getByRole('button', { name: 'Edit', exact: true });
  readonly submitLinkedHearingsButton = this.page.getByRole('button', { name: 'Link hearings', exact: true });
  readonly cancelLinkedHearingsLink = this.page.getByRole('link', { name: 'Cancel', exact: true });
  readonly confirmationHearingsLink = this.page.getByRole('link', {
    name: 'view the status of this hearing in the hearings tab',
  });

  cancellationReason(key: string): Locator {
    return this.page.locator(`#hearing-option-container #${key}`);
  }

  manageLinksButton(hearingId: string): Locator {
    return this.page.locator(`#link-manage-links-${hearingId}`);
  }

  linkedCaseTable(caseName: string): Locator {
    return this.page
      .locator('#linked-form table')
      .filter({ has: this.page.getByRole('columnheader', { name: new RegExp(caseName) }) });
  }

  clearLinkedCaseLink(caseName: string): Locator {
    return this.linkedCaseTable(caseName).getByRole('link', { name: 'Clear', exact: true });
  }

  linkedCaseSelection(caseName: string): Locator {
    return this.linkedCaseTable(caseName).getByRole('radio');
  }

  linkedHearingOrder(hearingId: string): Locator {
    return this.page
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: hearingId, exact: true }) })
      .getByRole('combobox');
  }

  sectionHeading(name: string): Locator {
    return this.page.getByText(name, { exact: true }).first();
  }

  currentAndUpcomingHeading(name: string): Locator {
    return this.sectionHeading(name);
  }

  pastOrCancelledHeading(name = 'Past or cancelled'): Locator {
    return this.sectionHeading(name);
  }

  linkHearingButton(hearingId: string): Locator {
    return this.page.locator(`#link-hearing-link-${hearingId}`);
  }

  viewOrEditButton(hearingId: string): Locator {
    return this.page.locator(`#link-view-or-edit-${hearingId}`);
  }

  hearingIdCell(hearingId: string): Locator {
    return this.container.getByRole('cell', { name: hearingId, exact: true });
  }

  viewDetailsButton(hearingId: string): Locator {
    return this.page.locator(`#link-view-details-${hearingId}`);
  }

  cancelButton(hearingId: string): Locator {
    return this.page.locator(`#link-cancel-${hearingId}`);
  }

  addOrEditButton(hearingId: string): Locator {
    return this.page.locator(`#link-add-or-edit-${hearingId}`);
  }

  actionButton(hearingId: string, action: HearingAction): Locator {
    switch (action) {
      case 'view-or-edit':
        return this.viewOrEditButton(hearingId);
      case 'cancel':
        return this.cancelButton(hearingId);
      case 'add-or-edit':
        return this.addOrEditButton(hearingId);
      case 'link':
        return this.linkHearingButton(hearingId);
      case 'view-details':
      default:
        return this.viewDetailsButton(hearingId);
    }
  }

  hearingRow(hearingId: string, action: HearingAction = 'view-details'): Locator {
    return this.page
      .locator('tr.govuk-table__row')
      .filter({ has: this.actionButton(hearingId, action) })
      .first();
  }

  async waitForReady(hearingId?: string, action: HearingAction = 'view-details'): Promise<void> {
    await expect(this.container).toBeVisible({ timeout: 30_000 });
    await expect(this.currentAndUpcomingHeading('Current and upcoming')).toBeVisible({ timeout: 30_000 });

    if (!hearingId) {
      return;
    }

    const actionButton = this.actionButton(hearingId, action);
    try {
      await expect(actionButton).toBeVisible({ timeout: 20_000 });
    } catch (error) {
      if (await this.emptyState.isVisible()) {
        throw new Error('Hearings tab rendered empty state instead of the expected LISTED hearing row.');
      }

      if (await this.reloadButton.isVisible()) {
        throw new Error('Hearings tab rendered the reload state instead of the expected LISTED hearing row.');
      }

      throw error;
    }
  }

  async openViewDetails(hearingId: string): Promise<void> {
    await this.viewDetailsButton(hearingId).click();
  }

  async openLinkHearing(hearingId: string): Promise<void> {
    await this.linkHearingButton(hearingId).click();
  }

  async openRequestHearing(): Promise<void> {
    await expect(this.requestHearingButton).toBeVisible({ timeout: 30_000 });
    await this.requestHearingButton.click();
  }

  async openViewOrEdit(hearingId: string): Promise<void> {
    await this.viewOrEditButton(hearingId).click();
  }

  async expectNoViewDetailsButtons(timeoutMs: number): Promise<void> {
    await expect(this.viewDetailsButtons).toHaveCount(0, { timeout: timeoutMs });
  }

  async continueFlow(): Promise<void> {
    await this.continueButton.click();
  }

  async goBack(): Promise<void> {
    await this.backLink.click();
  }

  async selectOrderedLinkedHearings(): Promise<void> {
    await this.linkedHearingRadio.check();
    await this.continueFlow();
    await this.particularOrderRadio.check();

    const orderCount = await this.hearingOrderSelects.count();
    for (let index = 0; index < orderCount; index += 1) {
      await this.hearingOrderSelects.nth(index).selectOption(String(index + 1));
    }
  }

  async additionalSecurity(model: HearingJourneyModel): Promise<void> {
    const value = model.get('hearingFacilities', 'additionalSecurity');

    if (value === 'Yes') {
      await this.additionalSecurityYes.click();
    } else {
      await this.additionalSecurityNo.click();
    }
  }

  async setHearingPositions(positions: string[]): Promise<void> {
    for (const [index, position] of positions.entries()) {
      await this.hearingOrderSelects.nth(index).selectOption(position);
    }
  }
}
