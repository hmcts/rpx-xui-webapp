import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Response } from '@playwright/test';
import { expect, test } from '../../../E2E/fixtures';
import { openDocumentUploadRecoveryJourney } from '../../helpers/documentUploadRecoveryMockRoutes.helper';
import {
  DOCUMENT_UPLOAD_RECOVERY_ERROR,
  DOCUMENT_UPLOAD_RECOVERY_FILE,
  DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
  DOCUMENT_UPLOAD_SECOND_REJECTED_FILE,
} from '../../mocks/documentUploadRecovery.mock';
import { routeCaseCreationFlow } from '../../utils/caseCreationRoutes';

const evidenceFile = fileURLToPath(new URL(`../../testData/documents/${DOCUMENT_UPLOAD_RECOVERY_FILE}`, import.meta.url));
const evidencePdf = readFileSync(evidenceFile);
const requiredEvidenceMessage = 'Select or fill the required Evidence document field';

function isDocumentUploadResponse(response: Response): boolean {
  return new URL(response.url()).pathname === '/documentsv2' && response.request().method() === 'POST';
}

test.describe('Create case document upload recovery', { tag: ['@integration', '@integration-create-case'] }, () => {
  test('retains entered work after an unavailable upload and submits one valid replacement', async ({ page, createCasePage }) => {
    const requests = await openDocumentUploadRecoveryJourney(page);

    await expect(createCasePage.caseTitleInput).toBeVisible();
    await createCasePage.caseTitleInput.fill('Evidence upload recovery');
    await createCasePage.caseReferenceInput.fill('123');

    const [firstUpload] = await Promise.all([
      page.waitForResponse(isDocumentUploadResponse),
      createCasePage.evidenceDocumentInput.setInputFiles(evidenceFile),
    ]);
    expect(firstUpload.status()).toBe(502);
    await expect(createCasePage.evidenceDocumentUploadError).toBeVisible();
    await expect(createCasePage.evidenceDocumentUploadError).toContainText(DOCUMENT_UPLOAD_RECOVERY_ERROR);
    expect(requests.uploadRequests).toHaveLength(1);

    await createCasePage.continueButton.click();
    await expect(createCasePage.errorSummary).toContainText(requiredEvidenceMessage);
    await expect(createCasePage.caseTitleInput).toHaveValue('Evidence upload recovery');
    await expect(createCasePage.caseReferenceInput).toHaveValue('123');
    await expect(createCasePage.checkYourAnswersHeading).toBeHidden();
    expect(requests.createCaseRequests).toHaveLength(0);

    const [replacementUpload] = await Promise.all([
      page.waitForResponse(isDocumentUploadResponse),
      createCasePage.evidenceDocumentInput.setInputFiles({
        name: DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
        mimeType: 'application/pdf',
        buffer: evidencePdf,
      }),
    ]);
    expect(replacementUpload.status()).toBe(200);
    await expect(createCasePage.evidenceDocumentCancelUploadButton).toBeDisabled();
    await expect(createCasePage.evidenceDocumentUploadError).toBeHidden();
    expect(requests.uploadRequests).toHaveLength(2);
    expect(requests.uploadRequests[1].postData()).toContain(`filename="${DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE}"`);

    await createCasePage.continueButton.click();
    await expect(createCasePage.checkYourAnswersHeading).toBeVisible();
    await expect(createCasePage.checkYourAnswers).toContainText('Evidence upload recovery');
    await expect(createCasePage.checkYourAnswers).toContainText(DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE);
    await expect(createCasePage.checkYourAnswers).not.toContainText(DOCUMENT_UPLOAD_RECOVERY_FILE);

    const submittedCase = routeCaseCreationFlow(page);
    await createCasePage.testSubmitButton.click();
    const submission = await submittedCase;
    expect(submission).toMatchObject({
      data: { CaseTitle: 'Evidence upload recovery', CaseReference: '123' },
    });
    expect((submission as { data: { EvidenceDocument: unknown } }).data.EvidenceDocument).toEqual({
      document_filename: DOCUMENT_UPLOAD_RECOVERY_REPLACEMENT_FILE,
      document_url: 'http://localhost:3000/documentsv2/synthetic-evidence',
      document_binary_url: 'http://localhost:3000/documentsv2/synthetic-evidence/binary',
      document_hash: 'synthetic-hash-token',
    });
    expect(requests.createCaseRequests).toHaveLength(1);
  });

  test('retains entered work and prevents submission after two rejected uploads', async ({ page, createCasePage }) => {
    const requests = await openDocumentUploadRecoveryJourney(page, 'repeated-rejection');

    await expect(createCasePage.caseTitleInput).toBeVisible();
    await createCasePage.caseTitleInput.fill('Repeated rejected uploads');
    await createCasePage.caseReferenceInput.fill('789');

    const [firstRejection] = await Promise.all([
      page.waitForResponse(isDocumentUploadResponse),
      createCasePage.evidenceDocumentInput.setInputFiles(evidenceFile),
    ]);
    expect(firstRejection.status()).toBe(422);
    await expect(createCasePage.evidenceDocumentUploadError).toBeVisible();
    await expect(createCasePage.evidenceDocumentUploadError).toContainText(DOCUMENT_UPLOAD_RECOVERY_ERROR);
    expect(requests.uploadRequests).toHaveLength(1);

    await createCasePage.continueButton.click();
    await expect(createCasePage.errorSummary).toContainText(requiredEvidenceMessage);
    await expect(createCasePage.caseTitleInput).toHaveValue('Repeated rejected uploads');
    await expect(createCasePage.caseReferenceInput).toHaveValue('789');
    await expect(createCasePage.checkYourAnswersHeading).toBeHidden();
    expect(requests.createCaseRequests).toHaveLength(0);

    const [secondRejection] = await Promise.all([
      page.waitForResponse(isDocumentUploadResponse),
      createCasePage.evidenceDocumentInput.setInputFiles({
        name: DOCUMENT_UPLOAD_SECOND_REJECTED_FILE,
        mimeType: 'application/pdf',
        buffer: evidencePdf,
      }),
    ]);
    expect(secondRejection.status()).toBe(422);
    await expect(createCasePage.evidenceDocumentUploadError).toBeVisible();
    await expect(createCasePage.evidenceDocumentUploadError).toContainText(DOCUMENT_UPLOAD_RECOVERY_ERROR);
    expect(requests.uploadRequests).toHaveLength(2);
    expect(requests.uploadRequests[1].postData()).toContain(`filename="${DOCUMENT_UPLOAD_SECOND_REJECTED_FILE}"`);

    await createCasePage.continueButton.click();
    await expect(createCasePage.errorSummary).toContainText(requiredEvidenceMessage);
    await expect(createCasePage.caseTitleInput).toHaveValue('Repeated rejected uploads');
    await expect(createCasePage.caseReferenceInput).toHaveValue('789');
    await expect(createCasePage.checkYourAnswersHeading).toBeHidden();
    expect(requests.createCaseRequests).toHaveLength(0);
  });
});
