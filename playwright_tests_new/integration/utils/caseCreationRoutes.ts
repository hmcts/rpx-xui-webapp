import type { Page, Route } from '@playwright/test';
import type { CreateCasePage } from '../../E2E/page-objects/pages/exui/createCase.po';

export const CREATED_CASE_ID = '1234123412341234';
export const CREATED_CASE_JURISDICTION = 'DIVORCE';
export const CREATED_CASE_TYPE = 'xuiTestJurisdiction';
export const CREATED_CASE_DETAILS_PATH = `/cases/case-details/${CREATED_CASE_JURISDICTION}/${CREATED_CASE_TYPE}/${CREATED_CASE_ID}`;

type SubmittedCaseData = {
  EvidenceDocument?: {
    document_filename: string;
    document_url: string;
    document_binary_url: string;
    document_hash?: string;
  };
  Gender?: string;
  TextField0?: string;
  TextField1?: string;
  TextField2?: string;
  TextField3?: string;
  Person1?: {
    Title?: string;
    FirstName?: string;
    LastName?: string;
    PersonGender?: string;
  };
};

type CaseCreationRouteEnv = {
  CCD_DATA_STORE_URL?: string;
  TEST_ENV?: string;
  TEST_URL?: string;
};

const defaultTestEnv = 'aat';

function buildCcdGatewayUrl(protocol: string, environment: string): string {
  const environmentSegment = ['prod', 'production'].includes(environment) ? '' : `.${environment}`;
  return `${protocol}//gateway-ccd${environmentSegment}.platform.hmcts.net`;
}

export function resolveCcdDataStoreUrl(
  env: CaseCreationRouteEnv = {
    CCD_DATA_STORE_URL: process.env.CCD_DATA_STORE_URL,
    TEST_ENV: process.env.TEST_ENV,
    TEST_URL: process.env.TEST_URL,
  }
): string {
  const configuredUrl = env.CCD_DATA_STORE_URL?.trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, '');
  }

  const testUrl = env.TEST_URL?.trim();
  if (testUrl) {
    try {
      const { protocol, hostname } = new URL(testUrl);
      const hmctsPlatformMatch = hostname.match(/^manage-case(?:-[^.]+)?(?:\.([^.]+))?\.platform\.hmcts\.net$/);
      if (hmctsPlatformMatch) {
        return buildCcdGatewayUrl(protocol, hmctsPlatformMatch[1] ?? 'prod');
      }
    } catch {
      // Fall back to the default below; invalid TEST_URL should not break mock route setup.
    }
  }

  return buildCcdGatewayUrl('http:', env.TEST_ENV?.trim() || defaultTestEnv);
}

function buildTextCaseField(id: string, label: string, value: string | undefined) {
  return {
    id,
    label,
    value: value ?? '',
    formatted_value: value ?? '',
    metadata: false,
    field_type: {
      id: 'Text',
      type: 'Text',
      min: null,
      max: null,
      regular_expression: null,
      fixed_list_items: [],
      complex_fields: [],
      collection_field_type: null,
    },
  };
}

function buildMetadataField(id: string, label: string, value: string | number) {
  return {
    ...buildTextCaseField(id, label, String(value)),
    value,
    formatted_value: value,
    metadata: true,
  };
}

function formatCaseGender(value: string | undefined): string | undefined {
  if (value === 'notGiven') {
    return 'Not given';
  }
  return value;
}

function buildCreatedCaseDetails(createdCaseId: string, submittedData: SubmittedCaseData) {
  const ccdDataStoreUrl = resolveCcdDataStoreUrl();

  return {
    _links: { self: { href: `${ccdDataStoreUrl}/internal/cases/${createdCaseId}` } },
    case_id: createdCaseId,
    case_type: {
      id: 'xuiTestJurisdiction',
      name: 'xuiTestJurisdiction',
      description: 'xuiTestJurisdiction',
      jurisdiction: {
        id: 'DIVORCE',
        name: 'DIVORCE',
        description: 'DIVORCE',
      },
      printEnabled: false,
    },
    state: {
      id: 'CaseCreated',
      name: 'Case created',
      description: 'Case created',
      title_display: '# ${[CASE_REFERENCE]}',
    },
    metadataFields: [
      buildMetadataField('[CASE_REFERENCE]', 'Case Reference', Number(createdCaseId)),
      buildMetadataField('[JURISDICTION]', 'Jurisdiction', 'DIVORCE'),
      buildMetadataField('[CASE_TYPE]', 'Case Type', 'xuiTestJurisdiction'),
    ],
    tabs: [
      {
        id: 'Data',
        label: 'Data',
        order: 1,
        fields: [
          buildTextCaseField('CaseGender', 'Select your gender', formatCaseGender(submittedData.Gender)),
          buildTextCaseField('TextField0', 'Text Field 0', submittedData.TextField0),
          buildTextCaseField('TextField2', 'Text Field 2', submittedData.TextField2),
          buildTextCaseField('TextField3', 'Text Field 3', submittedData.TextField3),
          buildTextCaseField('Person1Title', 'Title', submittedData.Person1?.Title),
          buildTextCaseField('Person1FirstName', 'First Name', submittedData.Person1?.FirstName),
          buildTextCaseField('Person1LastName', 'Last Name', submittedData.Person1?.LastName),
          buildTextCaseField('Person1Gender', 'Gender', submittedData.Person1?.PersonGender),
          ...(submittedData.EvidenceDocument
            ? [
                {
                  ...buildTextCaseField('EvidenceDocument', 'Evidence document', undefined),
                  value: submittedData.EvidenceDocument,
                  formatted_value: submittedData.EvidenceDocument,
                  field_type: { id: 'Document', type: 'Document' },
                },
              ]
            : []),
        ],
      },
      {
        id: 'History',
        label: 'History',
        order: 2,
        fields: [
          buildTextCaseField('Date', 'Date', '01 Jan 2026'),
          buildTextCaseField('Author', 'Author', 'Integration solicitor'),
          buildTextCaseField('EndState', 'End state', 'Case created'),
          buildTextCaseField('Event', 'Event', 'Create a case'),
          buildTextCaseField('Summary', 'Summary', '-'),
          buildTextCaseField('Comment', 'Comment', '-'),
        ],
      },
    ],
    triggers: [
      {
        id: 'updateCase',
        name: 'Update case',
      },
    ],
    channels: [],
    events: [],
  };
}

export async function routeCaseCreationFlow(page: Page): Promise<unknown> {
  let submittedData: SubmittedCaseData = {};
  let resolveInterceptedRequest: (body: unknown) => void;
  const interceptedRequestPromise = new Promise<unknown>((resolve) => {
    resolveInterceptedRequest = resolve;
  });

  await page.route('**/data/case-types/xuiTestJurisdiction/cases?ignore-warning=false*', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      try {
        const requestBody = request.postDataJSON() as { data?: SubmittedCaseData };
        submittedData = requestBody.data ?? {};
        resolveInterceptedRequest(requestBody);
      } catch {
        resolveInterceptedRequest(null);
      }
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        id: CREATED_CASE_ID,
        jurisdiction: CREATED_CASE_JURISDICTION,
        case_type: CREATED_CASE_TYPE,
      }),
    });
  });

  await page.route(`**/data/internal/cases/${CREATED_CASE_ID}*`, async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(buildCreatedCaseDetails(CREATED_CASE_ID, submittedData)),
    });
  });

  await page.route('**/aggregated/caseworkers/**/jurisdictions*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: CREATED_CASE_JURISDICTION,
          name: CREATED_CASE_JURISDICTION,
          caseTypes: [
            {
              id: CREATED_CASE_TYPE,
              name: CREATED_CASE_TYPE,
              states: [
                {
                  id: 'CaseCreated',
                  name: 'Case created',
                },
              ],
            },
          ],
        },
      ]),
    });
  });

  await page.route(/\/caseworkers\/[^/]+\/jurisdictions(?:\?.*)?$/, async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: CREATED_CASE_JURISDICTION,
          name: CREATED_CASE_JURISDICTION,
          caseTypes: [
            {
              id: CREATED_CASE_TYPE,
              name: CREATED_CASE_TYPE,
              states: [
                {
                  id: 'CaseCreated',
                  name: 'Case created',
                },
              ],
            },
          ],
        },
      ]),
    });
  });

  const emptyCaseListInputs = { workbasketInputs: [], searchInputs: [] };
  await page.route('**/data/internal/case-types/**/work-basket-inputs*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyCaseListInputs),
    });
  });

  await page.route('**/caseworkers/**/jurisdictions/**/case-types/**/work-basket-inputs*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyCaseListInputs),
    });
  });

  await page.route('**/data/internal/case-types/**/search-inputs*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ searchInputs: [] }),
    });
  });

  await page.route('**/data/internal/searchCases*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ cases: [], total: 0 }),
    });
  });

  return interceptedRequestPromise;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function waitForCreatedCaseDetailsPage(page: Page): Promise<void> {
  const expectedUrlPattern = new RegExp(`${escapeRegex(CREATED_CASE_DETAILS_PATH)}(?:$|[?#])`);

  try {
    await page.waitForURL(expectedUrlPattern, { timeout: 30_000 });
  } catch (error) {
    const timeoutMessage = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Expected case creation submit to route to ${CREATED_CASE_DETAILS_PATH}, but current URL is ${page.url()}. ${timeoutMessage}`
    );
  }
}

type SubmitCaseOptions = {
  waitForCreatedCaseDetails?: boolean;
};

export async function submitCaseAndCaptureRequest(
  page: Page,
  createCasePage: Pick<CreateCasePage, 'testSubmitButton'>,
  options: SubmitCaseOptions = {}
): Promise<unknown> {
  const interceptedCreateCaseRequestBodyPromise = routeCaseCreationFlow(page);
  await Promise.all([interceptedCreateCaseRequestBodyPromise, createCasePage.testSubmitButton.click({ noWaitAfter: true })]);
  const interceptedCreateCaseRequestBody = await interceptedCreateCaseRequestBodyPromise;
  if (options.waitForCreatedCaseDetails) {
    await waitForCreatedCaseDetailsPage(page);
  }
  return interceptedCreateCaseRequestBody;
}
