import { IdamPage } from '@hmcts/playwright-common';
import { expect, test } from '@playwright/test';
import { SessionCapturePage } from '../../page-objects/pages/exui/sessionCapture.po';
import { UserUtils } from '../../utils/user.utils';

const approvedSignInOrigins = ['https://idam-web-public.aat.platform.hmcts.net', 'https://hmcts-access.aat.platform.hmcts.net'];
const aatManageCasesHosts = ['manage-case.aat.platform.hmcts.net', 'xui-webapp-staging.aat.platform.hmcts.net'];
const previewManageCasesHost = /^xui-webapp-pr-\d+\.preview\.platform\.hmcts\.net$/;

// The login form and authenticated user response contain credentials or session data.
test.use({ storageState: { cookies: [], origins: [] }, trace: 'off', screenshot: 'off', video: 'off' });

test(
  'interactive IDAM login with an underscore username opens the Manage Cases case list',
  { tag: ['@e2e', '@e2e-smoke', '@nightly'] },
  async ({ baseURL, page }) => {
    if (!baseURL) {
      throw new Error('Manage Cases base URL is required');
    }
    const target = new URL(baseURL);
    test.skip(
      target.protocol !== 'https:' ||
        Boolean(target.username || target.password || target.port) ||
        !(aatManageCasesHosts.includes(target.hostname) || previewManageCasesHost.test(target.hostname)),
      'This scenario uses the approved AAT identity and sign-in service'
    );
    const { email, password } = new UserUtils().getUserCredentials('COURT_ADMIN');
    expect(email.split('@')[0].includes('_'), 'The approved test username must contain an underscore').toBe(true);
    const idam = new IdamPage(page);
    const session = new SessionCapturePage(page);
    const submit = session.idamPrimarySubmitButton();
    const expectApprovedSignInForm = async () => {
      const origin = new URL(page.url()).origin;
      const actionOrigin = await submit.evaluate((button: HTMLButtonElement) => {
        const action = button.getAttribute('formaction') ?? button.form?.getAttribute('action') ?? '';
        return new URL(action, button.baseURI).origin;
      });
      expect(
        approvedSignInOrigins.includes(origin) && approvedSignInOrigins.includes(actionOrigin),
        'The sign-in form and its submit destination must use an approved AAT sign-in service'
      ).toBe(true);
    };

    await page.goto('/auth/login', { waitUntil: 'commit' });
    await expect(idam.usernameInput).toBeVisible();
    await expectApprovedSignInForm();
    await idam.usernameInput.fill(email).catch(() => {
      throw new Error('Could not enter the approved test username');
    });

    if (!(await idam.passwordInput.isVisible())) {
      await expectApprovedSignInForm();
      await submit.click();
      await expect(idam.passwordInput).toBeVisible();
    }
    await expectApprovedSignInForm();
    await idam.passwordInput.fill(password).catch(() => {
      throw new Error('Could not enter the approved test password');
    });
    await expectApprovedSignInForm();
    await submit.click();

    await page.waitForURL((url) => url.origin === target.origin);
    await expect(session.caseListLink).toBeVisible();
    await session.caseListLink.click();
    await expect(page.getByRole('heading', { name: 'Case list', exact: true })).toBeVisible();

    const authResponse = await page.request.get('/auth/isAuthenticated', { failOnStatusCode: false });
    expect(authResponse.status(), 'The session check should return HTTP 200').toBe(200);
    const auth = (await authResponse.json()) as boolean | { isAuthenticated?: boolean };
    expect(auth === true || (typeof auth === 'object' && auth?.isAuthenticated === true), 'The session is authenticated').toBe(
      true
    );

    const userResponse = await page.request.get('/api/user/details', { failOnStatusCode: false });
    expect(userResponse.status(), 'The authenticated user details should return HTTP 200').toBe(200);
    const { userInfo } = (await userResponse.json()) as { userInfo?: { email?: string } };
    expect(userInfo?.email?.toLowerCase() === email.toLowerCase(), 'Manage Cases identifies the same signed-in user').toBe(true);
  }
);
