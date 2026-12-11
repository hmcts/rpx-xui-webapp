import { expect, test } from '@playwright/test';
import { FindCasePage } from '../../E2E/page-objects/pages/exui/findCase.po';
import { GlobalSearchPage } from '../../E2E/page-objects/pages/exui/globalSearch.po';

test.describe('Find case navigation', { tag: '@svc-internal' }, () => {
  for (const [container, link] of [
    ['hmcts-primary-navigation__search', 'hmcts-primary-navigation__link'],
    ['exui-service-navigation__item--search', 'govuk-service-navigation__link'],
  ]) {
    test(`locates the search link in ${container}`, async ({ page }) => {
      await page.setContent(`
        <nav><a href="/cases/case-search">Menu link</a></nav>
        <div class="${container}"><a class="${link}" href="/cases/case-search">Find case</a></div>
      `);
      await expect(new FindCasePage(page).findCaseLinkOnTopRight).toHaveText('Find case', { timeout: 1000 });
    });
  }
});

test.describe('Global Search navigation', { tag: '@svc-internal' }, () => {
  for (const linkClass of ['hmcts-primary-navigation__link', 'govuk-service-navigation__link']) {
    test(`locates Global Search with ${linkClass}`, async ({ page }) => {
      await page.setContent(`
        <nav>
          <a class="${linkClass}" href="/cases/case-search">Find case</a>
          <a class="${linkClass}" href="/search">Search</a>
        </nav>
      `);
      await expect(new GlobalSearchPage(page).searchLinkOnMenuBar).toHaveText('Search', { timeout: 1000 });
    });
  }
});
