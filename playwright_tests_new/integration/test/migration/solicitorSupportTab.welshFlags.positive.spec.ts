import { expect, test } from '../../helpers/migrationTest.fixture';
import { mockMigrationRequest, setupMigrationVisualRoutes } from '../../helpers/migrationVisualRoutes.helper';
import { welshTranslationsForPhrases } from '../../mocks/welshLanguage';
import {
  buildSolicitorSupportCaseMock,
  SOLICITOR_SUPPORT_CASE_REFERENCE,
  SUPPORT_FLAG_ENGLISH_COMMENT,
  SUPPORT_FLAG_ENGLISH_REASON,
  SUPPORT_FLAG_WELSH_COMMENT,
  SUPPORT_FLAG_WELSH_REASON,
} from '../../mocks/solicitorSupportTab.mock';

const casePath = `/cases/case-details/SSCS/Benefit_Xui/${SOLICITOR_SUPPORT_CASE_REFERENCE}`;

test(
  'Welsh solicitor Support tab displays the translated comment and withholds internal reasons',
  { tag: ['@integration', '@integration-govuk-migration'] },
  async ({ page, migrationOrigin }) => {
    await setupMigrationVisualRoutes(page, ['caseworker-sscs-solicitor'], { 'welsh-language': { value: true, version: 1 } });
    await mockMigrationRequest(
      page,
      migrationOrigin,
      'GET',
      `/data/internal/cases/${SOLICITOR_SUPPORT_CASE_REFERENCE}`,
      (route) => route.fulfill({ json: buildSolicitorSupportCaseMock() })
    );
    await mockMigrationRequest(page, migrationOrigin, 'POST', '/api/translation/cy', (route) =>
      route.fulfill({ json: welshTranslationsForPhrases(route.request().postDataJSON().phrases) })
    );

    await page.goto(casePath);
    const supportTab = page.getByRole('tab', { name: /^Support/ });
    await expect(supportTab).toHaveAttribute('aria-selected', 'true');

    const supportPanel = page.getByRole('tabpanel', { name: 'Support' });
    const flagsTable = supportPanel.locator('ccd-case-flag-table table');
    const flagRow = flagsTable.getByRole('row').filter({ hasText: 'Welsh forms and communications' });
    await expect(supportPanel.getByRole('heading', { name: 'Support requested', exact: true })).toBeVisible();
    await expect(flagRow).toContainText(SUPPORT_FLAG_ENGLISH_COMMENT);
    await expect(flagRow).not.toContainText(/Update Reason:/);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_ENGLISH_REASON);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_WELSH_REASON);

    const welshToggle = page.getByRole('contentinfo').getByRole('button', { name: 'Cymraeg', exact: true });
    await welshToggle.click();
    await expect(page.getByRole('contentinfo').getByRole('button', { name: 'English', exact: true })).toBeVisible();
    await expect(flagRow).toContainText(SUPPORT_FLAG_WELSH_COMMENT);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_ENGLISH_COMMENT);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_ENGLISH_REASON);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_WELSH_REASON);

    await page.getByRole('contentinfo').getByRole('button', { name: 'English', exact: true }).click();
    await expect(page.getByRole('contentinfo').getByRole('button', { name: 'Cymraeg', exact: true })).toBeVisible();
    await expect(flagRow).toContainText(SUPPORT_FLAG_ENGLISH_COMMENT);
    await expect(flagRow).not.toContainText(SUPPORT_FLAG_WELSH_COMMENT);
  }
);
