import { expect, test } from '@playwright/test';
import { CaseListPage } from '../../E2E/page-objects/pages/exui/caseList.po';
import { TaskListPage } from '../../E2E/page-objects/pages/exui/taskList.po';

test.describe('case list pagination', { tag: '@svc-internal' }, () => {
  for (const layout of ['legacy', 'current'] as const) {
    test(`reads the first page in the ${layout} layout`, async ({ page }) => {
      await page.setContent(
        layout === 'legacy'
          ? `<ul class="ngx-pagination">
               <li class="pagination-previous disabled">Previous</li>
               <li class="current">1</li>
               <li class="pagination-next"><a>Next <span></span></a></li>
             </ul>`
          : `<nav class="govuk-pagination">
               <ol><li class="govuk-pagination__item govuk-pagination__item--current">1</li></ol>
               <div class="govuk-pagination__next"><a><span class="govuk-pagination__link-title">Next</span></a></div>
             </nav>`
      );
      const caseList = new CaseListPage(page);
      await expect(caseList.paginationCurrentPage).toHaveText('1', { timeout: 1000 });
      await expect(caseList.paginationPrevious).toBeHidden();
      await expect(caseList.paginationNext).toBeVisible();
      expect(await caseList.getPaginationFinalItem()).toBe('Next');
    });
  }
});

test.describe('work list pagination', { tag: '@svc-internal' }, () => {
  for (const layout of ['legacy', 'current'] as const) {
    test(`opens the requested work page in the ${layout} layout`, async ({ page }) => {
      const pagerClass = layout === 'legacy' ? 'ngx-pagination' : 'govuk-pagination';
      const pageLabel = layout === 'legacy' ? 'Page3' : 'Page 3';
      await page.setContent(`<nav class="${pagerClass}"><a aria-label="${pageLabel}" href="#page-3">3</a></nav>`);

      const workList = new TaskListPage(page);
      await expect(workList.paginationControls).toBeVisible({ timeout: 1000 });
      await workList.openPaginationPage(3);
      await expect(page).toHaveURL(/#page-3$/);
    });
  }
});
