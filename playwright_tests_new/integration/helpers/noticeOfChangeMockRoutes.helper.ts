import type { Page } from '@playwright/test';
import { setupPlatformServicesCaseListRoutes } from './platformServicesMockRoutes.helper';
import { incorrectNoticeOfChangeAnswersError, noticeOfChangeQuestions } from '../mocks/noticeOfChange.mock';

export async function setupIncorrectNoticeOfChangeAnswersRoutes(page: Page): Promise<void> {
  await setupPlatformServicesCaseListRoutes(page, {
    userId: 'SOLICITOR',
    roles: ['pui-case-manager', 'caseworker-divorce-solicitor'],
    roleCategory: 'PROFESSIONAL',
    roleAssignmentInfo: [],
  });
  await page.route(/\/api\/configuration\?configurationKey=termsAndConditionsEnabled(?:&|$)/, (route) =>
    route.fulfill({ json: false })
  );
  await page.route('**/api/monitoring-tools*', (route) => route.fulfill({ json: {} }));
  await page.route('**/api/noc/nocQuestions?*', (route) => route.fulfill({ json: noticeOfChangeQuestions }));
  await page.route('**/api/noc/validateNoCQuestions', (route) =>
    route.fulfill({ status: 400, json: incorrectNoticeOfChangeAnswersError })
  );
}
