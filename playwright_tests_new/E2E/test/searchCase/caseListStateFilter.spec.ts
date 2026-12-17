import { expect, test } from '../../fixtures';
import { openHomeWithCapturedSession } from './searchCase.setup';

type CaseListResponse = { results: { case_id: string }[] };

test(
  'Case List excludes closed Public Law cases when only other states are selected',
  {
    tag: ['@e2e', '@e2e-search-case', '@nightly'],
  },
  async ({ caseListPage, identityLease, page, tableUtils }) => {
    const lease = await identityLease.acquire({ pool: 'FPL_GLOBAL_SEARCH' });
    await openHomeWithCapturedSession(page, lease.identity.userIdentifier);
    await caseListPage.navigateTo();
    await caseListPage.searchByJurisdiction('Public Law');
    await caseListPage.searchByCaseType('Public Law Applications');

    await caseListPage.searchByState('Closed');
    await expect(caseListPage.stateCheckbox('Closed')).toBeChecked();
    const [closedState] = await caseListPage.getSelectedStateIds();
    expect(closedState).toBeTruthy();
    const closedResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/data/internal/searchCases' && url.searchParams.get('state') === closedState;
    });
    await caseListPage.applyFilters();
    const closed = await closedResponse;
    expect(closed.ok()).toBe(true);
    const { results: closedCases } = (await closed.json()) as CaseListResponse;
    expect(closedCases.length).toBeGreaterThan(0);
    const closedCaseIds = new Set(closedCases.map((row) => row.case_id));
    await expect(caseListPage.caseResultsTable.getByRole('cell', { name: 'Closed', exact: true }).first()).toBeVisible();

    await caseListPage.selectAllCaseStates();
    await caseListPage.openWorkBasketStatePanel();
    await caseListPage.stateCheckbox('Closed').uncheck();
    const selectedStates = await caseListPage.getSelectedStateIds();
    expect(selectedStates.length).toBeGreaterThan(0);
    expect(selectedStates).not.toContain(closedState);

    const openResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/data/internal/searchCases' && url.searchParams.get('state') !== closedState;
    });
    await caseListPage.applyFilters();
    const response = await openResponse;
    expect(response.ok()).toBe(true);
    expect(new URL(response.url()).searchParams.get('state')?.split(',').sort()).toEqual([...selectedStates].sort());
    const { results: openCases } = (await response.json()) as CaseListResponse;
    expect(openCases.length).toBeGreaterThan(0);
    expect(
      openCases.some((row) => closedCaseIds.has(row.case_id)),
      'Service returned a case from the closed-only result set'
    ).toBe(false);
    await expect
      .poll(
        async () => {
          const rows = await tableUtils.parseDataTable(caseListPage.caseResultsTable);
          return rows.length > 0 && rows.every((row) => row.State && row.State !== 'Closed');
        },
        { message: 'Expected real, non-empty results with no closed cases' }
      )
      .toBe(true);
  }
);
