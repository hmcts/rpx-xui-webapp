import { expect, test } from '@playwright/test';
import { FindCasePage } from '../../E2E/page-objects/pages/exui/findCase.po';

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
