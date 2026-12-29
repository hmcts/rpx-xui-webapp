import { expect, test } from '@playwright/test';
import { CaseDetailsPage } from '../../E2E/page-objects/pages/exui/caseDetails.po';

test.describe('case event callback validation', { tag: '@svc-internal' }, () => {
  for (const summaryClass of ['error-summary', 'govuk-error-summary']) {
    test(`finds the callback summary with ${summaryClass}`, async ({ page }) => {
      await page.setContent(`
        <div class="${summaryClass}"><h2>Other validation problem</h2></div>
        <div class="${summaryClass}">
          <h2>The callback data failed validation</h2>
          <p>Record remission decision is not valid for the appeal type.</p>
        </div>
      `);
      const { callbackValidationErrorSummary } = new CaseDetailsPage(page);
      await expect(callbackValidationErrorSummary).toContainText('Record remission decision is not valid', { timeout: 1000 });
    });
  }
});
