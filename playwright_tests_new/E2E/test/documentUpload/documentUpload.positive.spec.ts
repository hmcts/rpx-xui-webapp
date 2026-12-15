import { Response } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { applySessionCookies } from '../../../common/sessionCapture';
import { TEST_DATA } from './constants';
import { EXUI_TIMEOUTS } from '../../page-objects/pages/exui/exui-timeouts';
import { expectCaseBanner } from '../../utils';
import { createLogger } from '@hmcts/playwright-common';
import { uploadEmploymentDraftDocument } from '../../utils/test-setup/journeys/employmentJourneys';
import { buildCasePayloadFromTemplate } from '../../utils/test-setup/payloads/registry';
import { setupCaseForJourney } from '../../utils/test-setup/caseSetup';
import { RuntimeUserAlias } from '../../utils/runtimeUserCredentials';
import { openFileChooserByKeyboard } from '../../utils/accessibility/openFileChooserByKeyboard';
import { recordAccessibilityCheck } from '../../utils/accessibility/accessibilityCheckEvidence';
import { auditAccessibilityPage } from '../../utils/accessibility/accessibilityAudit';
import {
  assertDocumentUploadRuntimeAliasConfigured,
  createDocumentUploadUpdateEventTracker,
  resolveDocumentUploadTranslatedLabel,
} from '../../utils/test-setup/documentUploadLiveSupport';

const logger = createLogger({ serviceName: 'document-upload-tests', format: 'pretty' });
const DOCUMENT_UPLOAD_SUBMIT_TIMEOUT_MS = 60_000;
const CANCEL_UPLOAD_LABEL = 'Cancel upload';
const DOCUMENT_UPLOAD_V2_SCENARIOS = [
  {
    title: 'ATCE-8 keyboard opens the file chooser and uploads without dragging',
    language: 'English',
    uploadMode: 'keyboard-chooser',
    cancelUploadLabel: CANCEL_UPLOAD_LABEL,
  },
  {
    title: 'file chooser upload works in English',
    language: 'English',
    uploadMode: 'file-input',
    cancelUploadLabel: CANCEL_UPLOAD_LABEL,
  },
  {
    title: 'browser file drag-and-drop upload works in English',
    language: 'English',
    uploadMode: 'drag-drop',
    cancelUploadLabel: CANCEL_UPLOAD_LABEL,
  },
  {
    title: 'browser file drag-and-drop upload works in Cymraeg',
    language: 'Cymraeg',
    uploadMode: 'drag-drop',
    cancelUploadLabel: CANCEL_UPLOAD_LABEL,
  },
] as const;

// Document upload journeys combine case creation, multi-step CCD wizard navigation,
// file upload + ClamAV scan, and submit polling. The 5 minute envelope covers the
// upper bound observed in nightly runs against AAT and is overridable via env.
const DOCUMENT_UPLOAD_TEST_TIMEOUT_MS = Number.parseInt(process.env.PW_DOCUMENT_UPLOAD_TEST_TIMEOUT_MS ?? '', 10) || 300_000;

test.describe.configure({ timeout: DOCUMENT_UPLOAD_TEST_TIMEOUT_MS });

test.describe('Document upload V2', { tag: ['@e2e', '@e2e-document-upload'] }, () => {
  test.afterEach(async () => {
    const testInfo = test.info();
    if (!testInfo.annotations.some(({ type, description }) => type === 'accessibility-criterion' && description === 'ATCE-8'))
      return;
    for (const [screen, check] of [
      ['Document V2 upload', 'keyboard file chooser uploads'],
      ['Document V2 upload', 'upload confirmation shows the filename'],
      ['Case Details', 'uploaded document persists'],
    ]) {
      const name = `ATCE-8 ${screen} ${check}.json`;
      if (testInfo.attachments.some((attachment) => attachment.name === name)) continue;
      await testInfo.attach(name, {
        contentType: 'application/json',
        body: JSON.stringify({ criterion: 'ATCE-8', screen, check, outcome: 'blocked' }),
      });
    }
  });
  for (const scenario of DOCUMENT_UPLOAD_V2_SCENARIOS) {
    test(
      `Check the documentV2 ${scenario.title}`,
      {
        annotation:
          scenario.uploadMode === 'keyboard-chooser' ? [{ type: 'accessibility-criterion', description: 'ATCE-8' }] : [],
        tag:
          scenario.uploadMode === 'keyboard-chooser'
            ? ['@accessibility', '@a11y']
            : scenario.uploadMode === 'file-input'
              ? '@nightly'
              : [],
      },
      async ({ page, createCasePage, caseDetailsPage, identityLease }, testInfo) => {
        if (scenario.uploadMode === 'keyboard-chooser') {
          test.skip(
            process.env.PLAYWRIGHT_INCLUDE_A11Y !== 'true',
            'Keyboard upload accessibility journey runs in the accessibility opt-in.'
          );
        }
        assertDocumentUploadRuntimeAliasConfigured(RuntimeUserAlias.DIVORCE_SOLICITOR);
        const lease = await identityLease.acquire({ pool: 'DIVORCE_SOLICITOR' });
        const testValue = `document-v2-${testInfo.parallelIndex}-${testInfo.retry}-${Date.now()}`;
        logger.info('Generated test value', { testValue, worker: testInfo.workerIndex });

        await applySessionCookies(page, lease.identity.userIdentifier);
        const setup = await setupCaseForJourney({
          scenario: 'document-upload-v2-divorce',
          jurisdiction: TEST_DATA.V2.JURISDICTION,
          caseType: TEST_DATA.V2.CASE_TYPE,
          apiEventId: 'createCase',
          mode: 'api-required',
          apiPayload: buildCasePayloadFromTemplate('divorce.xui-test-case-type.create-case', {
            overrides: {
              TextField: testValue,
            },
          }),
          page,
          createCasePage,
          caseDetailsPage,
          testInfo,
        });
        const caseNumber = setup.caseNumber;
        logger.info('Created divorce case', { caseNumber, testValue });
        await test.step('Verify case details tab does not contain an uploaded file', async () => {
          await caseDetailsPage.selectCaseDetailsTab(TEST_DATA.V2.TAB_NAME);
          await caseDetailsPage.caseViewerTable.waitFor({ state: 'visible' });
          const textFieldRow = caseDetailsPage.caseViewerRow(TEST_DATA.V2.TEXT_FIELD_LABEL);
          await expect(textFieldRow).toContainText(testValue);
        });

        await test.step(`Upload a document to the case in ${scenario.language}`, async () => {
          const updateEventTracker = createDocumentUploadUpdateEventTracker(caseNumber);
          caseDetailsPage.page.on('response', updateEventTracker.onResponse);
          try {
            await createCasePage.exuiHeader.switchLanguage('English');
            await caseDetailsPage.selectCaseDetailsTab(TEST_DATA.V2.TAB_NAME);
            await caseDetailsPage.selectCaseAction(TEST_DATA.V2.ACTION, {
              expectedLocator: createCasePage.fileUploadInput,
              retry: false,
            });
            const welshTranslationResponse =
              scenario.language === 'Cymraeg'
                ? caseDetailsPage.page.waitForResponse(
                    (response) => response.url().includes('/api/translation/cy') && response.status() === 200
                  )
                : undefined;
            await createCasePage.exuiHeader.switchLanguage(scenario.language, {
              waitForTranslatedContent: scenario.language === 'English',
            });
            const cancelUploadLabel = welshTranslationResponse
              ? await resolveDocumentUploadTranslatedLabel(await welshTranslationResponse, CANCEL_UPLOAD_LABEL)
              : scenario.cancelUploadLabel;
            await expect(createCasePage.fileUploadCancelButton).toContainText(cancelUploadLabel);
            await expect(createCasePage.fileUploadComponent).not.toContainText(TEST_DATA.V2.FILE_NAME);
            if (scenario.uploadMode === 'keyboard-chooser') {
              await auditAccessibilityPage(page, testInfo, {
                feature: 'Document V2',
                pageState: 'Document upload form',
                defaultEngines: ['axe', 'wave-like', 'screen-reader'],
                requiredEngines: ['axe', 'wave-like', 'screen-reader'],
                checkSkipLink: true,
                checkNarrowViewport: true,
                continueAfterFindings: true,
              });
            }
            const uploadFormUrl = caseDetailsPage.page.url();
            if (scenario.uploadMode === 'drag-drop') {
              await createCasePage.dragAndDropFile(
                TEST_DATA.V2.FILE_NAME,
                TEST_DATA.V2.FILE_TYPE,
                TEST_DATA.V2.FILE_CONTENT,
                createCasePage.fileUploadInput,
                { dropTarget: createCasePage.fileUploadComponent }
              );
              await expect(
                caseDetailsPage.page,
                'Document drag-and-drop should not navigate away or open the file in the browser'
              ).toHaveURL(uploadFormUrl);
            } else if (scenario.uploadMode === 'keyboard-chooser') {
              await recordAccessibilityCheck(
                testInfo,
                'Document V2 upload',
                'ATCE-8',
                'keyboard file chooser uploads',
                async () => {
                  const chooser = await openFileChooserByKeyboard(page, createCasePage.fileUploadInput);
                  const [response] = await Promise.all([
                    page.waitForResponse(
                      (candidate) =>
                        /^\/documentsv2\/?$/.test(new URL(candidate.url()).pathname) && candidate.request().method() === 'POST',
                      { timeout: 30_000 }
                    ),
                    chooser.setFiles({
                      name: TEST_DATA.V2.FILE_NAME,
                      mimeType: TEST_DATA.V2.FILE_TYPE,
                      buffer: Buffer.from(TEST_DATA.V2.FILE_CONTENT),
                    }),
                  ]);
                  expect(response.status(), 'Keyboard chooser upload response').toBe(200);
                  await expect(page).toHaveURL(uploadFormUrl);
                  await expect(createCasePage.fileUploadCancelButton).toBeDisabled({
                    timeout: EXUI_TIMEOUTS.UPLOAD_STATUS_SETTLE,
                  });
                }
              );
              await recordAccessibilityCheck(
                testInfo,
                'Document V2 upload',
                'ATCE-8',
                'upload confirmation shows the filename',
                () =>
                  expect.soft(createCasePage.fileUploadComponent).toContainText(TEST_DATA.V2.FILE_NAME, {
                    timeout: EXUI_TIMEOUTS.UPLOAD_STATUS_SETTLE,
                  })
              );
            } else {
              await createCasePage.uploadFile(
                TEST_DATA.V2.FILE_NAME,
                TEST_DATA.V2.FILE_TYPE,
                TEST_DATA.V2.FILE_CONTENT,
                createCasePage.fileUploadInput
              );
            }
            await createCasePage.clickContinueMultipleTimes(3, createCasePage.complexType3FileUploadInput);
            await createCasePage.uploadFile(
              'complex-type-required-document.pdf',
              'application/pdf',
              '%PDF-1.4\n%test\n%%EOF',
              createCasePage.complexType3FileUploadInput
            );
            await createCasePage.clickSubmitAndWait('after uploading V2 document', {
              timeoutMs: DOCUMENT_UPLOAD_SUBMIT_TIMEOUT_MS,
              maxAutoAdvanceAttempts: 3,
            });
            await expect(caseDetailsPage.caseAlertSuccessMessage).toBeVisible({ timeout: 30_000 });
          } finally {
            caseDetailsPage.page.off('response', updateEventTracker.onResponse);
          }
          expect(updateEventTracker.successfulPosts()).toBe(1);
        });

        await test.step('Verify the document upload was successful', async () => {
          await expect
            .poll(
              async () => {
                const bannerVisible = await caseDetailsPage.caseAlertSuccessMessage.isVisible().catch(() => false);
                if (bannerVisible) {
                  const bannerText = await caseDetailsPage.caseAlertSuccessMessage.innerText().catch(() => '');
                  if (
                    bannerText.includes(caseNumber) &&
                    bannerText.includes(`has been updated with event: ${TEST_DATA.V2.ACTION}`)
                  ) {
                    return true;
                  }
                }

                await caseDetailsPage.selectCaseDetailsTab(TEST_DATA.V2.TAB_NAME).catch(() => undefined);
                const tableVisible = await caseDetailsPage.caseTab1Table.isVisible().catch(() => false);
                if (!tableVisible) {
                  return false;
                }
                const documentRow = caseDetailsPage.caseTab1Table.getByRole('row', { name: TEST_DATA.V2.DOCUMENT_FIELD_LABEL });
                const documentText = await documentRow.innerText().catch(() => '');
                return documentText.includes(TEST_DATA.V2.FILE_NAME);
              },
              { timeout: 45_000, intervals: [1_000, 2_000, 3_000] }
            )
            .toBe(true);

          const bannerVisible = await caseDetailsPage.caseAlertSuccessMessage.isVisible().catch(() => false);
          if (bannerVisible) {
            const bannerText = await caseDetailsPage.caseAlertSuccessMessage.innerText();
            expectCaseBanner(bannerText, caseNumber, `has been updated with event: ${TEST_DATA.V2.ACTION}`);
          }

          await caseDetailsPage.selectCaseDetailsTab(TEST_DATA.V2.TAB_NAME);
          await caseDetailsPage.caseTab1Table.waitFor({ state: 'visible' });
          const textFieldRow = caseDetailsPage.caseTab1Table.getByRole('row', { name: TEST_DATA.V2.TEXT_FIELD_LABEL });
          await expect(textFieldRow).toContainText(testValue);

          const documentRow = caseDetailsPage.caseTab1Table.getByRole('row', { name: TEST_DATA.V2.DOCUMENT_FIELD_LABEL });
          if (scenario.uploadMode === 'keyboard-chooser') {
            await recordAccessibilityCheck(testInfo, 'Case Details', 'ATCE-8', 'uploaded document persists', () =>
              expect(documentRow).toContainText(TEST_DATA.V2.FILE_NAME)
            );
          } else {
            await expect(documentRow).toContainText(TEST_DATA.V2.FILE_NAME);
          }
        });
      }
    );
  }
});

test.describe(
  'Document upload V1',
  { tag: ['@e2e', '@e2e-document-upload', '@e2e-document-upload-v1', '@e2e-reliability'] },
  () => {
    test('Check the documentV1 upload works as expected', async ({
      page,
      createCasePage,
      caseDetailsPage,
      tableUtils,
      identityLease,
    }, testInfo) => {
      assertDocumentUploadRuntimeAliasConfigured(RuntimeUserAlias.SEARCH_EMPLOYMENT_CASE);
      const lease = await identityLease.acquire({ pool: 'SEARCH_EMPLOYMENT_CASE' });
      const testValue = `document-v1-${testInfo.parallelIndex}-${testInfo.retry}-${Date.now()}`;
      const testFileName = `${testValue}.pdf`;
      logger.info('Generated test values', { testValue, testFileName, worker: testInfo.workerIndex });

      await applySessionCookies(page, lease.identity.userIdentifier);
      const setup = await setupCaseForJourney({
        scenario: 'document-upload-v1-employment',
        jurisdiction: TEST_DATA.V1.JURISDICTION,
        caseType: TEST_DATA.V1.CASE_TYPE,
        apiEventId: 'initiateCase',
        mode: 'api-required',
        apiPayload: buildCasePayloadFromTemplate('employment.et-england-wales.initiate-case'),
        page,
        createCasePage,
        caseDetailsPage,
        testInfo,
      });
      const caseNumber = setup.caseNumber;
      logger.info('Created employment case', { caseNumber, testValue });

      await test.step('Start document upload process', async () => {
        await caseDetailsPage.selectCaseAction(TEST_DATA.V1.ACTION, {
          expectedLocator: createCasePage.documentCollectionButton,
          timeoutMs: DOCUMENT_UPLOAD_SUBMIT_TIMEOUT_MS,
        });
      });

      await test.step('Upload a document to the case', async () => {
        await uploadEmploymentDraftDocument(createCasePage, testFileName, TEST_DATA.V1.FILE_TYPE, TEST_DATA.V1.FILE_CONTENT);
      });

      await test.step('Verify document was uploaded successfully', async () => {
        await caseDetailsPage.selectCaseDetailsTab('Documents');
        await caseDetailsPage.caseActionGoButton.waitFor({ state: 'visible' });
        const table = await caseDetailsPage.getDocumentsList();
        expect(table.length, 'Documents table should contain at least 1 row').toBeGreaterThan(0);
        expect(table[0]).toMatchObject({
          Number: '1',
          Document: testFileName,
          'Document Category': 'Misc',
          'Type of Document': 'Other',
        });

        const documentsTable = caseDetailsPage.caseDocumentsTable.first();
        const parsedRows = await tableUtils.parseDataTable(documentsTable, caseDetailsPage.page);
        const hasUploadedDocument = parsedRows.some((row) => row.Document === testFileName);
        expect(hasUploadedDocument, 'TableUtils should find the uploaded document row').toBe(true);
      });
    });
  }
);
