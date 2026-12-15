import { Page } from '@playwright/test';

type GlobalSearchResult = {
  caseReference?: string;
  stateId?: string;
};

type GlobalSearchResponse = {
  results?: GlobalSearchResult[];
};

export type ResolveCaseReferenceOptions = {
  jurisdictionIds?: string[];
  preferredStates?: string[];
  caseReferencePattern?: string;
  maxReturnRecordCount?: number;
};

const CASE_REFERENCE_REGEX = /^\d{16}$/;
const TRANSIENT_GLOBAL_SEARCH_STATUSES = new Set([429, 502, 503, 504]);
const GLOBAL_SEARCH_REQUEST_TIMEOUT_MS = 30_000;
// One budget for API attempts and backoff, so a slow search ends with a clear error well
// inside the caller's test timeout instead of a generic test timeout.
const CASE_REFERENCE_RESOLUTION_BUDGET_MS = 90_000;
// Status recorded when the request itself timed out, so the bounded retry still applies.
const GLOBAL_SEARCH_REQUEST_TIMED_OUT = 'request timeout';

type GlobalSearchRequestBody = {
  searchCriteria: {
    CCDCaseTypeIds: null;
    CCDJurisdictionIds: string[] | null;
    caseManagementBaseLocationIds: null;
    caseManagementRegionIds: null;
    caseReferences: string[];
    otherReferences: null;
    parties: [];
    stateIds: null;
  };
  sortCriteria: null;
  maxReturnRecordCount: number;
  startRecordNumber: 1;
};

function buildGlobalSearchRequestBody(
  caseReferencePattern: string,
  jurisdictionIds: string[] | null,
  maxReturnRecordCount: number
): GlobalSearchRequestBody {
  return {
    searchCriteria: {
      CCDCaseTypeIds: null,
      CCDJurisdictionIds: jurisdictionIds,
      caseManagementBaseLocationIds: null,
      caseManagementRegionIds: null,
      caseReferences: [caseReferencePattern],
      otherReferences: null,
      parties: [],
      stateIds: null,
    },
    sortCriteria: null,
    maxReturnRecordCount,
    startRecordNumber: 1,
  };
}

async function executeGlobalSearchRequest(
  page: Page,
  caseReferencePattern: string,
  jurisdictionIds: string[] | null,
  maxReturnRecordCount = 10,
  timeoutMs = GLOBAL_SEARCH_REQUEST_TIMEOUT_MS
) {
  return page.request.post('/api/globalsearch/results', {
    data: buildGlobalSearchRequestBody(caseReferencePattern, jurisdictionIds, maxReturnRecordCount),
    failOnStatusCode: false,
    timeout: timeoutMs,
  });
}

function remainingRequestTimeout(deadlineMs: number): number {
  return Math.min(GLOBAL_SEARCH_REQUEST_TIMEOUT_MS, deadlineMs - Date.now());
}

function isRequestTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(error.message));
}

function normalizeCaseReference(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^[\d\s-]+$/.test(value)) return undefined;
  const digits = value.replaceAll(/[\s-]/g, '');
  return CASE_REFERENCE_REGEX.test(digits) ? digits : undefined;
}

function normalize(value: string): string {
  return value.toLowerCase().replaceAll(/[\s_-]/g, '');
}

function stateMatchesPreference(stateId: string, preferredStates: string[]): boolean {
  const normalizedState = normalize(stateId);
  return preferredStates.some((preferredState) => normalizedState.includes(normalize(preferredState)));
}

/**
 * Resolve a valid 16-digit CCD case reference from Global Search API
 *
 * **Cognitive Complexity: 16** (SonarQube limit: 15)
 * Inline complexity is intentional and preferable to method fragmentation.
 *
 * **Why Complexity is Acceptable:**
 * - Self-contained linear retry loop with clear exit conditions
 * - Search, state preference and result selection share the same response
 * - Alternative (extracting 5+ tiny helpers) would obscure error handling flow
 * - Similar pattern to approved createCase.po.ts methods (agents.md Section 6.2.10)
 *
 * **Resolution Strategy:**
 * 1. Query /api/globalsearch/results with jurisdiction/state filters
 * 2. Retry on transient failures (429 rate limit, 502-504 gateway timeouts, request timeouts) with linear backoff
 * 3. Prefer results matching preferredStates, fallback to any valid result
 * 4. API attempts and backoff share one 90s deadline (per request at most 30s)
 *
 * **Known AAT Environment Issues Handled:**
 * - Transient 429 rate limiting during parallel test execution
 * - Gateway timeouts (502-504) during infrastructure deployments
 *
 * See: agents.md Section 6.2.10, docs/DECISIONS.md Decision 001
 *
 * @param page - Playwright Page instance with authenticated session
 * @param options - Search criteria configuration
 * @param options.jurisdictionIds - Filter by CCD jurisdiction IDs (e.g., ['PUBLICLAW'])
 * @param options.preferredStates - Prefer cases in these states (e.g., ['Submitted', 'Case management'])
 * @param options.caseReferencePattern - Search pattern (default: '*' for any case)
 * @param options.maxReturnRecordCount - Maximum results to retrieve (default: 50)
 * @returns 16-digit CCD case reference suitable for test execution
 * @throws Error if no valid case found after the bounded search attempts
 *
 * @example
 * const caseRef = await resolveCaseReferenceFromGlobalSearch(page, {
 *   jurisdictionIds: ['PUBLICLAW'],
 *   preferredStates: ['Submitted', 'Case management']
 * });
 */
// NOSONAR typescript:S3776 - Cognitive Complexity 16 acceptable per agents.md Section 6.2.10
export async function resolveCaseReferenceFromGlobalSearch(
  page: Page,
  options: ResolveCaseReferenceOptions = {}
): Promise<string> {
  const { jurisdictionIds, preferredStates = [], caseReferencePattern = '*', maxReturnRecordCount = 50 } = options;
  const maxAttempts = Number.parseInt(process.env.CASE_REFERENCE_RESOLVE_API_ATTEMPTS || '3', 10);
  let results: GlobalSearchResult[] = [];
  let lastStatus: number | typeof GLOBAL_SEARCH_REQUEST_TIMED_OUT = 0;
  let attempts = 0;
  const deadlineMs = Date.now() + CASE_REFERENCE_RESOLUTION_BUDGET_MS;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const requestTimeoutMs = remainingRequestTimeout(deadlineMs);
    if (requestTimeoutMs <= 0) {
      break;
    }
    attempts = attempt;
    let response: Awaited<ReturnType<typeof executeGlobalSearchRequest>> | undefined;
    try {
      response = await executeGlobalSearchRequest(
        page,
        caseReferencePattern,
        jurisdictionIds ?? null,
        maxReturnRecordCount,
        requestTimeoutMs
      );
    } catch (error) {
      if (!isRequestTimeoutError(error)) {
        throw error;
      }
      lastStatus = GLOBAL_SEARCH_REQUEST_TIMED_OUT;
    }

    if (response) {
      lastStatus = response.status();
      if (lastStatus === 200) {
        const payload = (await response.json()) as GlobalSearchResponse;
        results = Array.isArray(payload.results) ? payload.results : [];
        break;
      }
    }

    const retryable = lastStatus === GLOBAL_SEARCH_REQUEST_TIMED_OUT || TRANSIENT_GLOBAL_SEARCH_STATUSES.has(lastStatus);
    if (!retryable || attempt >= maxAttempts || Date.now() >= deadlineMs) {
      break;
    }
    await page.waitForTimeout(Math.max(0, Math.min(attempt * 1000, deadlineMs - Date.now())));
  }

  if (lastStatus !== 200) {
    throw new Error(
      `Global search API returned status ${lastStatus} when resolving case reference after ${attempts}/${maxAttempts} attempts ` +
        `within ${CASE_REFERENCE_RESOLUTION_BUDGET_MS}ms`
    );
  }

  const eligibleResults =
    preferredStates.length > 0
      ? results.filter((result) => result?.stateId && stateMatchesPreference(result.stateId, preferredStates))
      : results;

  const selectedResult = eligibleResults.find((result) => result && normalizeCaseReference(result.caseReference));
  const fallbackResult = results.find((result) => result && normalizeCaseReference(result.caseReference));
  const resolvedCaseReference = normalizeCaseReference(selectedResult?.caseReference ?? fallbackResult?.caseReference);
  if (resolvedCaseReference) {
    return resolvedCaseReference;
  }

  throw new Error('No 16-digit case references returned by global search API');
}

export async function resolveCaseReferenceWithFallback(
  page: Page,
  fallbackResolver: () => Promise<string>,
  options: ResolveCaseReferenceOptions = {}
): Promise<string> {
  try {
    return await resolveCaseReferenceFromGlobalSearch(page, options);
  } catch {
    return fallbackResolver();
  }
}
