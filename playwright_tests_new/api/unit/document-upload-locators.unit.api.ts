import { expect, test } from '@playwright/test';
import { buildCreateCaseLocators } from '../../E2E/page-objects/pages/exui/createCase.locators';

test.describe('document upload controls', { tag: '@svc-internal' }, () => {
  for (const buttonClass of ['button button-secondary', 'govuk-button govuk-button--secondary']) {
    test(`finds the cancel button with ${buttonClass}`, async ({ page }) => {
      await page.setContent(`
        <ccd-write-document-field>
          <input id="OtherDocumentUrl" type="file">
          <button class="${buttonClass}">Other cancel control</button>
        </ccd-write-document-field>
        <ccd-write-document-field>
          <input id="DocumentUrl" type="file">
          <button class="${buttonClass}" disabled>Cancel upload</button>
        </ccd-write-document-field>
      `);

      const { fileUploadCancelButton } = buildCreateCaseLocators(page);
      await expect(fileUploadCancelButton).toHaveText('Cancel upload', { timeout: 1000 });
      await expect(fileUploadCancelButton).toBeDisabled();
    });
  }

  for (const statusClass of ['error-message', 'govuk-error-message']) {
    test(`observes the pending upload status with ${statusClass}`, async ({ page }) => {
      await page.setContent(`
        <ccd-write-document-field>
          <div class="form-group-error"><span class="${statusClass}">Uploading...</span></div>
        </ccd-write-document-field>
      `);

      const { fileUploadStatusLabel } = buildCreateCaseLocators(page);
      await expect(fileUploadStatusLabel).toHaveText('Uploading...', { timeout: 1000 });
      await page.setContent('<ccd-write-document-field></ccd-write-document-field>');
      await expect(fileUploadStatusLabel).toBeHidden();
    });
  }
});
