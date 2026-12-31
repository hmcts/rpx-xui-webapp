import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '../../../E2E/fixtures';
import { openDocumentUploadRecoveryJourney } from '../../helpers/documentUploadRecoveryMockRoutes.helper';
import {
  DOCUMENT_UPLOAD_RECOVERY_FILE,
  DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
} from '../../mocks/documentUploadRecovery.mock';
import { CREATED_CASE_DETAILS_PATH, routeCaseCreationFlow } from '../../utils/caseCreationRoutes';

const evidenceFile = fileURLToPath(new URL(`../../testData/documents/${DOCUMENT_UPLOAD_RECOVERY_FILE}`, import.meta.url));
const evidencePdf = readFileSync(evidenceFile);
const cdamConfigurations = [
  { name: 'the CDAM flag and JSON fallback are absent', exclusionList: undefined },
  { name: 'CDAM is explicitly enabled with an empty exclusion list', exclusionList: '' },
] as const;

test.describe('Create case document upload success', { tag: ['@integration', '@integration-create-case'] }, () => {
  for (const { name, exclusionList } of cdamConfigurations) {
    test(`uploads, submits and displays evidence when ${name}`, async ({ page, createCasePage, navigationTimeout }) => {
      // Both requests start during app bootstrap, after the initial JavaScript bundles load.
      const [configResponse, flagResponse, requests] = await Promise.all([
        page.waitForResponse('**/assets/config/config.json*', { timeout: navigationTimeout }),
        page.waitForResponse('**/*launchdarkly.com/sdk/eval**', { timeout: navigationTimeout }),
        openDocumentUploadRecoveryJourney(page, 'first-attempt-success', { value: exclusionList }),
      ]);
      const config = await configResponse.json();
      const flags = await flagResponse.json();
      if (exclusionList === undefined) {
        expect(config.caseEditorConfig).not.toHaveProperty('documentSecureModeCaseTypeExclusions');
        expect(config.caseEditorConfig).not.toHaveProperty('mc_cdam_exclusion_list');
        expect(flags).not.toHaveProperty('mc-cdam-exclusion-list');
      } else {
        expect(config.caseEditorConfig).toMatchObject({
          documentSecureModeCaseTypeExclusions: exclusionList,
          mc_cdam_exclusion_list: exclusionList,
        });
        expect(flags['mc-cdam-exclusion-list']).toMatchObject({ value: exclusionList });
      }

      await expect(createCasePage.caseTitleInput).toBeVisible();
      await createCasePage.caseTitleInput.fill('First upload accepted');
      await createCasePage.caseReferenceInput.fill('456');

      const uploadResponse = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/documentsv2' && response.request().method() === 'POST'
      );
      await createCasePage.evidenceDocumentInput.setInputFiles({
        name: DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
        mimeType: 'application/pdf',
        buffer: evidencePdf,
      });
      const acceptedUpload = await uploadResponse;
      expect(acceptedUpload.status()).toBe(200);
      await expect(createCasePage.evidenceDocumentCancelUploadButton).toBeDisabled();
      await expect(createCasePage.evidenceDocumentUploadError).toBeHidden();
      await expect(createCasePage.caseTitleInput).toHaveValue('First upload accepted');
      await expect(createCasePage.caseReferenceInput).toHaveValue('456');
      expect(requests.uploadRequests).toHaveLength(1);
      expect(requests.uploadRequests[0].postData()).toContain(`filename="${DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE}"`);
      expect(requests.uploadRequests[0].postDataBuffer()?.includes(evidencePdf)).toBe(true);
      expect(requests.createCaseRequests).toHaveLength(0);

      await createCasePage.continueButton.click();
      await expect(createCasePage.checkYourAnswersHeading).toBeVisible();
      await expect(createCasePage.checkYourAnswers).toContainText('First upload accepted');
      await expect(createCasePage.checkYourAnswers).toContainText(DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE);

      const submitResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/data/case-types/xuiTestJurisdiction/cases' &&
          response.request().method() === 'POST'
      );
      const submittedCase = routeCaseCreationFlow(page);
      await createCasePage.testSubmitButton.click();
      const submission = await submittedCase;
      expect((await submitResponse).status()).toBe(201);
      expect(submission).toMatchObject({ data: { CaseTitle: 'First upload accepted', CaseReference: '456' } });
      expect((submission as { data: { EvidenceDocument: unknown } }).data.EvidenceDocument).toEqual({
        document_filename: DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
        document_url: 'http://localhost:3000/documentsv2/synthetic-evidence',
        document_binary_url: 'http://localhost:3000/documentsv2/synthetic-evidence/binary',
        document_hash: 'synthetic-hash-token',
      });
      expect(requests.uploadRequests).toHaveLength(1);
      expect(requests.createCaseRequests).toHaveLength(1);
      await expect(page).toHaveURL((url) => url.pathname === CREATED_CASE_DETAILS_PATH);
      await expect(page.getByRole('button', { name: DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE, exact: true })).toBeVisible();
    });
  }
});
