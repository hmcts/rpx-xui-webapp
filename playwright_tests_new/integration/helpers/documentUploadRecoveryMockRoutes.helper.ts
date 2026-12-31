import type { Page, Request } from '@playwright/test';
import { setupCaseworkerJurisdictionsRoute } from './caseworkerJurisdictionMockRoutes.helper';
import { openDynamicFieldConfigJourney } from './dynamicFieldConfigMockRoutes.helper';
import { buildXuiAppShellAppConfigMock, setupXuiAppShellBaseRoutes } from './xuiAppShellMockRoutes.helper';
import { buildHearingsUserDetailsMock } from '../mocks/hearings.mock';
import {
  DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
  DOCUMENT_UPLOAD_REJECTION_BODY,
  documentUploadRecoveryCaseData,
  successfulDocumentUploadResponse,
} from '../mocks/documentUploadRecovery.mock';

export async function openDocumentUploadRecoveryJourney(
  page: Page,
  scenario: 'recovery' | 'first-attempt-success' | 'repeated-rejection' = 'recovery',
  cdamExclusionList?: { value: string | undefined }
): Promise<{
  uploadRequests: Request[];
  createCaseRequests: Request[];
}> {
  const uploadRequests: Request[] = [];
  const createCaseRequests: Request[] = [];

  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/data/case-types/xuiTestJurisdiction/cases') {
      createCaseRequests.push(request);
    }
  });

  await setupXuiAppShellBaseRoutes(page);
  if (cdamExclusionList) {
    const { value } = cdamExclusionList;
    const appConfig = buildXuiAppShellAppConfigMock();
    const caseEditorConfig = appConfig.caseEditorConfig as Record<string, unknown>;
    if (value === undefined) {
      delete caseEditorConfig.documentSecureModeCaseTypeExclusions;
      delete caseEditorConfig.mc_cdam_exclusion_list;
    } else {
      caseEditorConfig.documentSecureModeCaseTypeExclusions = value;
      caseEditorConfig.mc_cdam_exclusion_list = value;
    }
    await page.route('**/assets/config/config.json*', (route) => route.fulfill({ json: appConfig }));
    await page.route('**/*launchdarkly.com/sdk/eval**', (route) =>
      route.fulfill({ json: value === undefined ? {} : { 'mc-cdam-exclusion-list': { value, version: 1 } } })
    );
    // Fail closed if the browser selects the legacy upload route in either CDAM scenario.
    await page.route(/\/documents(?:\?.*)?$/, (route) => route.fulfill({ status: 400, json: {} }));
  }
  await setupCaseworkerJurisdictionsRoute(page, ['DIVORCE']);
  await page.route('**/auth/isAuthenticated*', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(true) });
  });
  await page.route(/\/api\/configuration\?configurationKey=termsAndConditionsEnabled(?:&|$)/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(false) });
  });
  await page.route('**/api/monitoring-tools*', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  await page.route('**/data/internal/profile*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(buildHearingsUserDetailsMock(['caseworker-divorce', 'caseworker-divorce-solicitor'])),
    });
  });

  await page.route('**/documentsv2', async (route) => {
    uploadRequests.push(route.request());
    if (scenario === 'repeated-rejection') {
      await route.fulfill({ status: 422, contentType: 'text/plain', body: DOCUMENT_UPLOAD_REJECTION_BODY });
      return;
    }
    if (scenario === 'recovery' && uploadRequests.length === 1) {
      await route.fulfill({ status: 502, contentType: 'application/json', body: '{}' });
      return;
    }

    const carriesReplacement = route.request().postData()?.includes(`filename="${DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE}"`);
    await route.fulfill(
      carriesReplacement
        ? { status: 200, contentType: 'application/json', body: JSON.stringify(successfulDocumentUploadResponse()) }
        : { status: 400, contentType: 'application/json', body: '{}' }
    );
  });

  const hostname = process.env.TEST_URL ? new URL(process.env.TEST_URL).hostname : '';
  await openDynamicFieldConfigJourney(page, {
    skipSessionCookies: ['localhost', '127.0.0.1', '[::1]'].includes(hostname),
    caseData: documentUploadRecoveryCaseData(),
  });
  return { uploadRequests, createCaseRequests };
}
