import { expect, test } from '@playwright/test';
import { ExuiHeaderComponent } from '../../E2E/page-objects/components/exui/exui-header.component';

test.describe('rendered header language state', { tag: '@svc-internal' }, () => {
  for (const layout of ['legacy', 'current'] as const) {
    test(`recognises English in the ${layout} header`, async ({ page }) => {
      const headerLinks =
        layout === 'legacy'
          ? '<a class="hmcts-header__link" href="/">Manage Cases</a><a class="hmcts-header__navigation-link">Sign out</a>'
          : '<a class="exui-header__service-name" href="/">Manage Cases</a><button class="exui-header__account-link">Sign out</button>';
      await page.route('http://127.0.0.1/header-fixture', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<exui-header>${headerLinks}<button class="language">Cymraeg</button></exui-header>`,
        })
      );
      await page.goto('http://127.0.0.1/header-fixture');
      await page.evaluate(() => {
        sessionStorage.setItem('clientContext', JSON.stringify({ client_context: { user_language: { language: 'en' } } }));
      });

      const header = new ExuiHeaderComponent(page);
      await header.switchLanguage('English');
      await expect(header.appHeaderLink).toHaveText('Manage Cases', { timeout: 1000 });
      await expect(header.signOutLink).toHaveText('Sign out', { timeout: 1000 });
    });
  }
});
