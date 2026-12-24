import type { Page } from '@playwright/test';

export class NoticeOfChangePage {
  constructor(private readonly page: Page) {}

  readonly clientDetailsHeading = this.page.getByRole('heading', { name: "Enter your client's details", exact: true });
  readonly clientNameInput = this.page.getByRole('textbox', { name: "What is your client's name?", exact: true });
  readonly errorSummaryHeading = this.page.getByRole('heading', { name: 'There is a problem', exact: true });
  readonly incorrectAnswersError = this.page.locator('#error-answers-not-correct');

  async open(): Promise<void> {
    await this.page.getByRole('link', { name: 'Notice of change', exact: true }).click();
  }

  async enterCaseReference(caseReference: string): Promise<void> {
    await this.page.getByRole('textbox', { name: 'Online case reference number', exact: true }).fill(caseReference);
  }

  async enterClientName(name: string): Promise<void> {
    await this.clientNameInput.fill(name);
  }

  async continue(): Promise<void> {
    await this.page.getByRole('button', { name: 'Continue', exact: true }).click();
  }
}
