import { createRequire } from 'node:module';

if (!process.env.PW_ENV_FILE) {
  createRequire(import.meta.url)('dotenv-extended/config');
}

type TestEnvironment = 'aat' | 'demo' | 'ithc';

type UserCredentials = {
  e: string;
  sec: string;
};

function resolveBaseUrl(value?: string): string {
  const normalized = value?.trim();
  return normalized && normalized.length > 0 ? normalized : 'https://manage-case.aat.platform.hmcts.net/';
}

function resolveTestEnv(value?: string, baseUrl?: string): TestEnvironment {
  const normalized = value?.trim().toLowerCase();
  if (normalized?.includes('demo')) {
    return 'demo';
  }
  if (normalized?.includes('ithc')) {
    return 'ithc';
  }
  if (normalized?.includes('aat')) {
    return 'aat';
  }

  const normalizedBaseUrl = (baseUrl ?? '').toLowerCase();
  if (normalizedBaseUrl.includes('.demo.')) {
    return 'demo';
  }
  if (normalizedBaseUrl.includes('.ithc.')) {
    return 'ithc';
  }
  return 'aat';
}

function resolveCredential(...candidates: Array<string | undefined>): string | undefined {
  return candidates.map((candidate) => candidate?.trim()).find((candidate): candidate is string => Boolean(candidate));
}

function resolveRequiredUser(
  userLabel: string,
  usernameCandidates: Array<string | undefined>,
  passwordCandidates: Array<string | undefined>
): UserCredentials {
  const username = resolveCredential(...usernameCandidates);
  const password = resolveCredential(...passwordCandidates);
  if (!username || !password) {
    throw new Error(
      `Required ${userLabel} credentials are not configured. Set SOLICITOR_USERNAME/DIVORCE_SOLICITOR_USERNAME/WA_SOLICITOR_USERNAME and the matching password variable.`
    );
  }

  return { e: username, sec: password };
}

function resolveOptionalUser(
  usernameCandidates: Array<string | undefined>,
  passwordCandidates: Array<string | undefined>
): UserCredentials | undefined {
  const username = resolveCredential(...usernameCandidates);
  const password = resolveCredential(...passwordCandidates);
  if (!username || !password) {
    return undefined;
  }

  return { e: username, sec: password };
}

const baseUrl = resolveBaseUrl(process.env.TEST_URL);
const testEnv = resolveTestEnv(process.env.TEST_ENV, baseUrl);

const sharedUiConfigKeys = [
  'clientId',
  'headerConfig',
  'hearingJurisdictionConfig',
  'idamWeb',
  'launchDarklyClientId',
  'oAuthCallback',
  'oidcEnabled',
  'paymentReturnUrl',
  'protocol',
  'ccdGatewayUrl',
  'substantiveEnabled',
  'accessManagementEnabled',
  'judicialBookingApi',
  'waWorkflowApi',
] as const;

const solicitorUsername = resolveCredential(
  process.env.SOLICITOR_USERNAME,
  process.env.DIVORCE_SOLICITOR_USERNAME,
  process.env.WA_SOLICITOR_USERNAME
);
const solicitorPassword = resolveCredential(
  process.env.SOLICITOR_PASSWORD,
  process.env.DIVORCE_SOLICITOR_PASSWORD,
  process.env.WA_SOLICITOR_PASSWORD
);

const users = {
  aat: {
    probateSolicitor: undefined,
    solicitor: resolveRequiredUser('solicitor', [solicitorUsername], [solicitorPassword]),
    waSolicitor: resolveRequiredUser(
      'WA solicitor',
      [process.env.WA_SOLICITOR_USERNAME, process.env.SOLICITOR_USERNAME, process.env.DIVORCE_SOLICITOR_USERNAME],
      [process.env.WA_SOLICITOR_PASSWORD, process.env.SOLICITOR_PASSWORD, process.env.DIVORCE_SOLICITOR_PASSWORD]
    ),
    caseOfficer_r1: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R1_EMAIL, process.env.IAC_CASEOFFICER_R1_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R1_PASSWORD, process.env.IAC_CASEOFFICER_R1_PASSWORD]
    ),
    caseOfficer_r2: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R2_EMAIL, process.env.IAC_CASEOFFICER_R2_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R2_PASSWORD, process.env.IAC_CASEOFFICER_R2_PASSWORD]
    ),
  },
  demo: {
    probateSolicitor: resolveOptionalUser([process.env.PROBATE_SOLICITOR_USERNAME], [process.env.PROBATE_SOLICITOR_PASSWORD]),
    solicitor: resolveRequiredUser('solicitor', [solicitorUsername], [solicitorPassword]),
    waSolicitor: resolveRequiredUser(
      'WA solicitor',
      [process.env.WA_SOLICITOR_USERNAME, process.env.SOLICITOR_USERNAME, process.env.DIVORCE_SOLICITOR_USERNAME],
      [process.env.WA_SOLICITOR_PASSWORD, process.env.SOLICITOR_PASSWORD, process.env.DIVORCE_SOLICITOR_PASSWORD]
    ),
    caseOfficer_r1: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R1_EMAIL, process.env.IAC_CASEOFFICER_R1_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R1_PASSWORD, process.env.IAC_CASEOFFICER_R1_PASSWORD]
    ),
    caseOfficer_r2: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R2_EMAIL, process.env.IAC_CASEOFFICER_R2_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R2_PASSWORD, process.env.IAC_CASEOFFICER_R2_PASSWORD]
    ),
  },
  ithc: {
    probateSolicitor: undefined,
    solicitor: resolveRequiredUser('solicitor', [solicitorUsername], [solicitorPassword]),
    waSolicitor: resolveRequiredUser(
      'WA solicitor',
      [process.env.WA_SOLICITOR_USERNAME, process.env.SOLICITOR_USERNAME, process.env.DIVORCE_SOLICITOR_USERNAME],
      [process.env.WA_SOLICITOR_PASSWORD, process.env.SOLICITOR_PASSWORD, process.env.DIVORCE_SOLICITOR_PASSWORD]
    ),
    caseOfficer_r1: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R1_EMAIL, process.env.IAC_CASEOFFICER_R1_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R1_PASSWORD, process.env.IAC_CASEOFFICER_R1_PASSWORD]
    ),
    caseOfficer_r2: resolveOptionalUser(
      [process.env.PW_IAC_CASEOFFICER_R2_EMAIL, process.env.IAC_CASEOFFICER_R2_USERNAME],
      [process.env.PW_IAC_CASEOFFICER_R2_PASSWORD, process.env.IAC_CASEOFFICER_R2_PASSWORD]
    ),
  },
};

export const config = {
  baseUrl,
  testEnv,
  jurisdictions: {
    aat: [
      { id: 'DIVORCE', caseTypeIds: ['xuiTestCaseType'] },
      { id: 'IA', caseTypeIds: [] },
      { id: 'PROBATE', caseTypeIds: [] },
    ],
    demo: [
      { id: 'DIVORCE', caseTypeIds: ['DIVORCE', 'FinancialRemedyMVP2'] },
      { id: 'IA', caseTypeIds: ['Asylum'], workbasketRole: 'caseOfficer_r1' as const },
      { id: 'PROBATE', caseTypeIds: ['GrantOfRepresentation'], workbasketRole: 'probateSolicitor' as const },
    ],
    ithc: [
      { id: 'DIVORCE', caseTypeIds: ['xuiTestCaseType'] },
      { id: 'IA', caseTypeIds: [] },
      { id: 'PROBATE', caseTypeIds: [] },
    ],
  },
  jurisdictionNames: {
    aat: ['Family Divorce', 'Family Private Law', 'Public Law', 'Immigration & Asylum', 'Manage probate application'],
    demo: ['Family Divorce - v104-26.1', 'Public Law', 'Immigration & Asylum'],
    ithc: ['Family Divorce', 'Public Law', 'Immigration & Asylum', 'Manage probate application'],
  },
  em: {
    aat: { docId: '249cfa9e-622c-4877-a588-e9daa3fe10d8' },
    demo: { docId: '005ed16f-be03-4620-a8ee-9bc90635f6f2' },
    ithc: { docId: '249cfa9e-622c-4877-a588-e9daa3fe10d8' },
  },
  users,
  configurationUi: {
    aat: [...sharedUiConfigKeys],
    demo: [...sharedUiConfigKeys],
    ithc: [...sharedUiConfigKeys],
  },
  workallocation: {
    aat: {
      locationId: '698118',
      judgeUser: {
        email: '330085EMP-@ejudiciary.net',
        id: '519e0c40-d30e-4f42-8a4c-2c79838f0e4e',
        name: 'Tom Cruz',
      },
      legalOpsUser: {
        email: '330085EMP-@ejudiciary.net',
        id: '519e0c40-d30e-4f42-8a4c-2c79838f0e4e',
        name: 'Tom Cruz',
      },
      iaCaseIds: ['1546883526751282'],
    },
    demo: {
      locationId: '765324',
      judgeUser: {
        email: '330085EMP-@ejudiciary.net',
        id: '519e0c40-d30e-4f42-8a4c-2c79838f0e4e',
        name: 'Tom Cruz',
      },
      iaCaseIds: ['1547458486131483'],
    },
    ithc: {
      locationId: '698118',
      judgeUser: {
        email: '330085EMP-@ejudiciary.net',
        id: '519e0c40-d30e-4f42-8a4c-2c79838f0e4e',
        name: 'Tom Cruz',
      },
      legalOpsUser: {
        email: '330085EMP-@ejudiciary.net',
        id: '519e0c40-d30e-4f42-8a4c-2c79838f0e4e',
        name: 'Tom Cruz',
      },
      iaCaseIds: ['1546883526751282'],
    },
  },
} as const;

export const __test__ = {
  resolveBaseUrl,
  resolveTestEnv,
  resolveCredential,
  resolveRequiredUser,
  resolveOptionalUser,
};
