import { expect, test } from '@playwright/test';
import { HearingsCYAPage } from '../../E2E/page-objects/pages/exui/hearingsCYA.po';

test.describe('hearing summary locators', { tag: '@svc-internal' }, () => {
  for (const attribute of ['id', 'class']) {
    test(`finds the requested section with the hearing summary ${attribute}`, async ({ page }) => {
      await page.setContent(`
        <div ${attribute}="hearing-summary"><h2>Stage</h2></div>
        <div ${attribute}="hearing-summary">
          <h2>Additional facilities</h2>
          <div class="govuk-summary-list__row">
            <div class="govuk-summary-list__key">Will additional security be required?</div>
            <div class="govuk-summary-list__value">Yes</div>
          </div>
        </div>
      `);

      const summary = new HearingsCYAPage(page);
      await expect(summary.sectionRows('Additional facilities')).toHaveCount(1, { timeout: 1000 });
      await expect(summary.rowValue('Additional facilities', 'Will additional security be required?')).toHaveText('Yes');
    });
  }
});
