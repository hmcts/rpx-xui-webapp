import { expect as baseExpect, test } from '../../../E2E/fixtures';
import { openDynamicFieldConfigJourney } from '../../helpers/dynamicFieldConfigMockRoutes.helper';
import { setupMigrationVisualRoutes } from '../../helpers/migrationVisualRoutes.helper';
import { unavailableDateEventData } from '../../mocks/dynamicFieldConfig.mock';

const expect = baseExpect.configure({ timeout: 12_000 });

test(
  'EXUI-5220 keeps applicant and respondent date fields independent through event entry and Check Your Answers',
  { tag: ['@integration', '@integration-platform-services'] },
  async ({ page, createCasePage }) => {
    await setupMigrationVisualRoutes(page, ['caseworker-cmc']);
    await openDynamicFieldConfigJourney(page, { skipSessionCookies: true, caseData: unavailableDateEventData() });

    const applicant = page.getByRole('group', { name: 'Applicant (Optional)', exact: true });
    const respondent = page.getByRole('group', { name: 'Respondent (Optional)', exact: true });
    const applicantDate = applicant.getByRole('group', { name: 'Single date (Optional)', exact: true });
    await expect(applicantDate.locator('input[id$="date-day"]')).toHaveValue('07');
    await expect(applicant.getByRole('group', { name: 'From date (Optional)', exact: true })).toBeHidden();
    await expect(applicant.getByRole('group', { name: 'To date (Optional)', exact: true })).toBeHidden();
    await expect(
      respondent.getByRole('group', { name: 'From date (Optional)', exact: true }).locator('input[id$="fromDate-day"]')
    ).toHaveValue('03');
    await expect(
      respondent.getByRole('group', { name: 'To date (Optional)', exact: true }).locator('input[id$="toDate-day"]')
    ).toHaveValue('04');
    await expect(respondent.getByRole('group', { name: 'Single date (Optional)', exact: true })).toBeHidden();

    await createCasePage.continueButton.click();
    const review = page.getByRole('table', { name: 'check your answers table', exact: true });
    await expect(review).toBeVisible();
    const applicantReview = review.getByRole('row').filter({ has: page.getByText('Applicant', { exact: true }) });
    const respondentReview = review.getByRole('row').filter({ has: page.getByText('Respondent', { exact: true }) });
    await expect(applicantReview.getByText('7 Feb 2026', { exact: true })).toBeVisible();
    await expect(respondentReview.getByText('3 Mar 2026', { exact: true })).toBeVisible();
    await expect(respondentReview.getByText('4 Mar 2026', { exact: true })).toBeVisible();
    for (const date of ['3 Feb 2026', '4 Feb 2026', '3 Mar 2026', '4 Mar 2026']) {
      await expect(applicantReview.getByText(date, { exact: true })).toHaveCount(0);
    }
    for (const date of ['7 Feb 2026', '7 Mar 2026']) {
      await expect(respondentReview.getByText(date, { exact: true })).toHaveCount(0);
    }
  }
);
