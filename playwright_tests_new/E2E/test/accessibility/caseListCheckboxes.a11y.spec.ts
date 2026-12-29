import type { Locator } from '@playwright/test';
import { setupCaseListMocks, setupShareCaseBootstrapRoutes } from '../../../integration/helpers';
import { buildCaseListMock } from '../../../integration/mocks/caseList.mock';
import { setupAccessibilityMockSession } from '../../utils/accessibility/accessibilityMockSession';
import { expect, test as accessibilityTest } from '../../utils/test-setup/accessibilityTestFixture';

type CaseSelection = {
  reference: string;
  referencePattern: RegExp;
  checkbox: Locator;
};

const test = accessibilityTest.extend<{ caseSelections: CaseSelection[] }>({
  caseSelections: async ({ page, caseListPage }, use) => {
    const cases = buildCaseListMock(3);
    await setupAccessibilityMockSession(page);
    await setupShareCaseBootstrapRoutes(page);
    await setupCaseListMocks(page, { searchResponse: cases });
    await caseListPage.navigateTo();

    const rows = caseListPage.caseResultsTable.locator('tbody').getByRole('row');
    await expect(rows).toHaveCount(cases.results.length);
    const selections = cases.results.map((result) => {
      const reference = result.case_fields['[CASE_REFERENCE]'];
      const referencePattern = new RegExp(String.raw`\b${reference.replaceAll('-', String.raw`[\s-]?`)}\b`);
      const row = rows.filter({ has: page.getByText(referencePattern) });
      const checkbox = row.getByRole('cell').first().getByRole('checkbox');
      return { reference, referencePattern, checkbox };
    });
    for (const { checkbox } of selections) {
      await expect(checkbox).toBeVisible();
    }

    await use(selections);
  },
});

test.describe('Case List row checkbox accessibility', { tag: ['@accessibility', '@a11y'] }, () => {
  test('each checkbox is named for the case in its row', async ({ caseSelections }) => {
    for (const { reference, referencePattern, checkbox } of caseSelections) {
      await expect
        .soft(checkbox, `The selection checkbox must identify case ${reference}`)
        .toHaveAccessibleName(referencePattern);
    }
  });

  test('Space selects and clears each row and updates the Share Case action', async ({ page, caseListPage, caseSelections }) => {
    const shareCase = page.getByRole('button', { name: 'Share Case', exact: true });
    const selectedRows = caseListPage.caseResultsTable.locator('tbody').getByRole('checkbox', { checked: true });
    await expect(shareCase).toBeVisible();
    await expect(shareCase).toBeDisabled();

    for (const { checkbox } of caseSelections) {
      await expect(checkbox).not.toBeChecked();
      await checkbox.press('Space');
      await expect(checkbox).toBeFocused();
      await expect(checkbox).toBeChecked();
      await expect(selectedRows).toHaveCount(1);
      await expect(shareCase).toBeEnabled();

      await checkbox.press('Space');
      await expect(checkbox).not.toBeChecked();
      await expect(selectedRows).toHaveCount(0);
      await expect(shareCase).toBeDisabled();
    }
  });
});
