import { expect, test } from '../../../E2E/fixtures';
import { setupIncorrectNoticeOfChangeAnswersRoutes } from '../../helpers/noticeOfChangeMockRoutes.helper';
import { incorrectClientName, noticeOfChangeCaseReference } from '../../mocks/noticeOfChange.mock';
import { NoticeOfChangePage } from '../../pages/noticeOfChange.page';

test.describe('Notice of change', { tag: ['@integration', '@integration-notice-of-change'] }, () => {
  test('incorrect client name keeps the solicitor on the client details page', async ({ page, caseListPage }) => {
    await setupIncorrectNoticeOfChangeAnswersRoutes(page);
    const noticeOfChangePage = new NoticeOfChangePage(page);

    await caseListPage.navigateTo();
    await noticeOfChangePage.open();
    await noticeOfChangePage.enterCaseReference(noticeOfChangeCaseReference);
    const questionsResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/noc/nocQuestions'
    );
    await noticeOfChangePage.continue();
    const questionsResponse = await questionsResponsePromise;
    expect(questionsResponse.status()).toBe(200);
    expect(new URL(questionsResponse.url()).searchParams.get('caseId')).toBe(noticeOfChangeCaseReference);
    await expect(noticeOfChangePage.clientDetailsHeading).toBeVisible();
    await expect(noticeOfChangePage.incorrectAnswersError).toBeHidden();

    await noticeOfChangePage.enterClientName(incorrectClientName);
    const validationResponsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/noc/validateNoCQuestions' && response.request().method() === 'POST'
    );
    await noticeOfChangePage.continue();
    const validationResponse = await validationResponsePromise;
    expect(validationResponse.status()).toBe(400);
    expect(validationResponse.request().postDataJSON()).toEqual({
      case_id: noticeOfChangeCaseReference,
      answers: [{ question_id: 'clientName', value: incorrectClientName }],
    });

    await expect(noticeOfChangePage.errorSummaryHeading).toBeVisible();
    await expect(noticeOfChangePage.incorrectAnswersError).toBeVisible();
    await expect(noticeOfChangePage.incorrectAnswersError).toHaveText(
      "Enter the client details exactly as they're written on the case, including any mistakes"
    );
    await expect(page).toHaveURL(/\/noc$/);
    await expect(noticeOfChangePage.clientDetailsHeading).toBeVisible();
    await expect(noticeOfChangePage.clientNameInput).toBeVisible();
    await expect(noticeOfChangePage.clientNameInput).toHaveValue(incorrectClientName);
  });
});
