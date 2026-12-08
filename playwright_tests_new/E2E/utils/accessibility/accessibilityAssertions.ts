import { expect, type Locator, type Page } from '@playwright/test';

export async function expectReachableMainContent(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });

  expect(
    page.url(),
    `Expected accessibility assessment to reach "${path}". Current URL "${page.url()}" means this is a reachability/setup problem, not an axe issue.`
  ).not.toMatch(/chrome-error:\/\/chromewebdata/i);

  const main = page.locator('main').first();
  await expect(
    main,
    `Expected "${path}" to expose visible main content before running any accessibility assertions.`
  ).toBeVisible({
    timeout: 3000,
  });
}

export async function expectKeyboardTabReachableControl(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.keyboard.press('Tab');

  const focusedControlIsReachable = await page.evaluate(() => {
    const element = document.activeElement;
    return (
      element instanceof HTMLElement &&
      element !== document.body &&
      element !== document.documentElement &&
      element.getClientRects().length > 0 &&
      !element.matches(':disabled, [aria-disabled="true"]') &&
      element.matches('a[href], button, input, select, textarea, summary, [tabindex], [role="button"], [role="link"]') &&
      element.tabIndex >= 0
    );
  });

  expect(focusedControlIsReachable, 'Pressing Tab should focus a visible, enabled control.').toBe(true);
}

export async function expectSkipLinkBypassesToMain(page: Page): Promise<void> {
  const skipLink = page.locator('a.govuk-skip-link').first();
  await expect(skipLink, 'A keyboard-operable skip link should be available.').toBeAttached();
  const href = await skipLink.getAttribute('href');
  expect(href, 'The skip link should include a fragment target.').not.toBeNull();
  const currentUrl = new URL(page.url());
  const targetUrl = new URL(href!, currentUrl);
  expect(targetUrl.origin, 'The skip link should stay on the current origin.').toBe(currentUrl.origin);
  expect(`${targetUrl.pathname}${targetUrl.search}`, 'The skip link should target the current page.').toBe(
    `${currentUrl.pathname}${currentUrl.search}`
  );
  expect(targetUrl.hash, 'The skip link should target a fragment on the current page.').toMatch(/^#[^#]+$/);
  const targetId = decodeURIComponent(targetUrl.hash.slice(1));
  const target = page.locator(`#${targetId}`).first();
  await expect(target, 'The skip link target should exist.').toBeAttached();
  const pointsToMain = await target.evaluate(
    (element) => element.matches('main, [role="main"]') || Boolean(element.querySelector('main, [role="main"]'))
  );
  expect(pointsToMain, 'The skip link should bypass repeated content to the main landmark.').toBe(true);

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  const focusableCount = await page
    .locator(
      'a[href]:visible, button:visible, input:not([type="hidden"]):visible, select:visible, textarea:visible, [tabindex]:not([tabindex="-1"]):visible'
    )
    .count();
  let skipLinkReached = false;
  for (let index = 0; index < focusableCount + 1; index += 1) {
    await page.keyboard.press('Tab');
    skipLinkReached = await skipLink.evaluate((element) => document.activeElement === element);
    if (skipLinkReached) break;
  }
  expect(skipLinkReached, 'Keyboard Tab navigation should reach the skip link.').toBe(true);
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).hash, 'Keyboard activation should follow the skip link to main content.').toBe(targetUrl.hash);
  const focusReachedMain = async () =>
    page.evaluate(() => {
      const main = document.querySelector('main, [role="main"]');
      return main instanceof HTMLElement && (document.activeElement === main || main.contains(document.activeElement));
    });
  if (!(await focusReachedMain())) {
    await page.keyboard.press('Tab');
    expect(
      await focusReachedMain(),
      'After activating the skip link, focus or the next Tab stop should be in main content.'
    ).toBe(true);
  }
}

export async function expectNarrowViewportReflow(page: Page): Promise<void> {
  const originalViewport = page.viewportSize();
  expect(originalViewport, 'A fixed viewport is required for the narrow-layout check.').not.toBeNull();

  await page.setViewportSize({ width: 320, height: originalViewport!.height });
  let hasHorizontalOverflow = false;
  let mainContentRemainsUsable = false;
  let overflowDetails = '';
  try {
    ({ hasHorizontalOverflow, mainContentRemainsUsable, overflowDetails } = await page.evaluate(() => {
      const main = document.querySelector('main');
      if (!(main instanceof HTMLElement)) {
        return { hasHorizontalOverflow: false, mainContentRemainsUsable: false, overflowDetails: 'No main landmark found.' };
      }
      const heading = main.querySelector('h1');
      const primaryControl = Array.from(main.querySelectorAll('button, input, select, textarea, a[href]')).find(
        (element) => element instanceof HTMLElement && element.getClientRects().length > 0
      );
      const mainBounds = main.getBoundingClientRect();
      const headingBounds = heading?.getBoundingClientRect();
      const controlBounds = primaryControl?.getBoundingClientRect();
      const overflowingElements = Array.from(document.body.querySelectorAll('*'))
        .filter((element): element is HTMLElement => {
          if (!(element instanceof HTMLElement) || element.getClientRects().length === 0) return false;
          const bounds = element.getBoundingClientRect();
          return bounds.left < -1 || bounds.right > window.innerWidth + 1;
        })
        .slice(0, 5)
        .map((element) => {
          const bounds = element.getBoundingClientRect();
          const classes = Array.from(element.classList).slice(0, 3).join('.');
          return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ''} [${Math.round(bounds.left)}, ${Math.round(bounds.right)}]`;
        });
      return {
        hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        mainContentRemainsUsable:
          mainBounds.width > 0 &&
          mainBounds.left >= 0 &&
          mainBounds.right <= window.innerWidth + 1 &&
          main.scrollWidth <= main.clientWidth + 1 &&
          (!headingBounds || (headingBounds.width > 0 && headingBounds.right > 0 && headingBounds.left < window.innerWidth)) &&
          (!primaryControl ||
            Boolean(
              controlBounds && controlBounds.width > 0 && controlBounds.left >= -1 && controlBounds.right <= window.innerWidth + 1
            )),
        overflowDetails: `viewport=${window.innerWidth}px, document=${document.documentElement.scrollWidth}px, main=${main.clientWidth}/${main.scrollWidth}px; overflowing elements: ${overflowingElements.join(', ') || 'none identified'}`,
      };
    }));
  } finally {
    await page.setViewportSize(originalViewport!);
  }

  expect(
    hasHorizontalOverflow,
    `The page should reflow at a 320px viewport without horizontal page overflow. ${overflowDetails}`
  ).toBe(false);
  expect(
    mainContentRemainsUsable,
    `Main content and visible controls should remain usable at a 320px viewport. ${overflowDetails}`
  ).toBe(true);
}

export async function expectHeaderLinksHaveTextAlternative(page: Page): Promise<void> {
  const unnamedHeaderLinks = await page.locator('header a, .govuk-header a, .govuk-service-navigation a').evaluateAll((links) =>
    links
      .filter((link) => {
        const element = link as HTMLElement;
        const style = window.getComputedStyle(element);
        return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
      })
      .map((link, index) => {
        const element = link as HTMLAnchorElement;
        const imageText = Array.from(element.querySelectorAll('img'))
          .map((image) => image.getAttribute('alt')?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        return {
          index,
          href: element.getAttribute('href') ?? '',
          html: element.outerHTML,
          textAlternative: [
            element.textContent?.trim() ?? '',
            element.getAttribute('aria-label')?.trim() ?? '',
            element.getAttribute('title')?.trim() ?? '',
            imageText,
          ]
            .filter(Boolean)
            .join(' '),
        };
      })
      .filter((link) => link.textAlternative.length === 0)
  );

  expect(
    unnamedHeaderLinks,
    [
      'Header links must expose visible text, aria-label, title, or image alt text.',
      'When this fails, keyboard and screen-reader users cannot identify the destination.',
      `Current URL: ${page.url()}`,
      `Unnamed links: ${JSON.stringify(unnamedHeaderLinks, null, 2)}`,
    ].join('\n')
  ).toEqual([]);
}

export async function expectFirstErrorSummaryLinkTargetsInvalidControl(page: Page): Promise<void> {
  const problems: string[] = [];
  const errorSummary = page.locator('.govuk-error-summary').first();
  await expect(
    errorSummary,
    'Expected a GOV.UK error summary after submitting an invalid form so users get a single error entry point.'
  ).toBeVisible({ timeout: 3000 });

  const title = await page.title();
  if (!title.startsWith('Error:')) {
    problems.push(`Document title should start with "Error:" after invalid form submission. Current title: "${title}".`);
  }

  if (!(await errorSummary.evaluate((element) => element === document.activeElement))) {
    problems.push('ATCE-3: invalid submission should focus the visible error summary.');
  }

  const firstErrorLink = errorSummary.locator('a').first();
  const hasVisibleTargetLink = (await firstErrorLink.count()) > 0 && (await firstErrorLink.isVisible());
  if (!hasVisibleTargetLink) {
    const summaryHtml = await errorSummary.evaluate((element) => element.outerHTML);
    problems.push(
      [
        'Error summary should include a visible link targeting the invalid control or field group.',
        `Error summary HTML: ${summaryHtml}`,
      ].join(' ')
    );
    expect(
      problems,
      [
        'GOV.UK invalid-form accessibility contract failed.',
        'These checks are user-impacting accessibility assertions, not page readiness checks.',
        `Current URL: ${page.url()}`,
        ...problems.map((problem) => `- ${problem}`),
      ].join('\n')
    ).toEqual([]);
    return;
  }

  const href = await firstErrorLink.getAttribute('href');
  const targetLink = resolveSamePageFragmentTarget(href, page.url());
  if (!targetLink.targetId) {
    problems.push(targetLink.error);
    expect(
      problems,
      [
        'GOV.UK invalid-form accessibility contract failed.',
        `Current URL: ${page.url()}`,
        ...problems.map((problem) => `- ${problem}`),
      ].join('\n')
    ).toEqual([]);
    return;
  }

  const targetId = targetLink.targetId;
  const target = page.locator(`#${cssEscape(targetId)}`).first();
  await expect(target, `Expected error summary target "${targetLink.href}" to exist on the page.`).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(firstErrorLink, 'ATCE-3: Tab reaches the summary link').toBeFocused();
  await page.keyboard.press('Enter');
  const focusState = await getFocusState(page, targetId);
  if (!focusState.activeIsTarget && !focusState.targetContainsFocus) {
    problems.push(
      [
        `Activating the first error-summary link with Enter should move focus to target "#${targetId}" or a control inside it.`,
        `Focus state: ${JSON.stringify(focusState)}`,
      ].join(' ')
    );
  }

  const descriptionState = await getTargetDescriptionState(target);
  if (!descriptionState.hasVisibleErrorDescription) {
    problems.push(
      [
        `Invalid control "#${targetId}" should reference a visible error message via aria-describedby.`,
        `Description state: ${JSON.stringify(descriptionState)}`,
      ].join(' ')
    );
  }

  expect(
    problems,
    [
      'GOV.UK invalid-form accessibility contract failed.',
      'These checks are user-impacting accessibility assertions, not page readiness checks.',
      `Current URL: ${page.url()}`,
      ...problems.map((problem) => `- ${problem}`),
    ].join('\n')
  ).toEqual([]);
}

export async function expectFilterControlsHaveAccessibleNames(filterPanel: Locator): Promise<void> {
  const unnamedControls = await filterPanel.locator('input, select, textarea, button').evaluateAll((controls) =>
    controls
      .filter((control) => {
        const element = control as HTMLElement;
        const style = window.getComputedStyle(element);
        return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
      })
      .map((control, index) => {
        const element = control as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;
        const id = element.id;
        const labels = id
          ? Array.from(document.querySelectorAll(`label[for="${id.replace(/"/g, '\\"')}"]`))
              .map((label) => label.textContent?.trim() ?? '')
              .filter(Boolean)
          : [];
        return {
          index,
          id,
          name: element.getAttribute('name') ?? '',
          type: element.getAttribute('type') ?? element.tagName.toLowerCase(),
          html: element.outerHTML,
          textAlternative: [
            element.textContent?.trim() ?? '',
            element.getAttribute('aria-label')?.trim() ?? '',
            element.getAttribute('aria-labelledby')?.trim() ?? '',
            element.getAttribute('title')?.trim() ?? '',
            element.getAttribute('placeholder')?.trim() ?? '',
            ...labels,
          ]
            .filter(Boolean)
            .join(' '),
        };
      })
      .filter((control) => control.textAlternative.length === 0)
  );

  expect(
    unnamedControls,
    [
      'Filter controls must have accessible names via label, aria-label, aria-labelledby, title, placeholder, or visible button text.',
      'Unnamed filters make task/case lists unusable for screen-reader users.',
      `Unnamed controls: ${JSON.stringify(unnamedControls, null, 2)}`,
    ].join('\n')
  ).toEqual([]);
}

export async function expectTableHeadersAreNamed(table: Locator): Promise<void> {
  const unnamedHeaders = await table.locator('th').evaluateAll((headers) =>
    headers
      .map((header, index) => ({
        index,
        html: (header as HTMLElement).outerHTML,
        text: (header.textContent ?? '').trim(),
        ariaLabel: (header as HTMLElement).getAttribute('aria-label')?.trim() ?? '',
      }))
      .filter((header) => !header.text && !header.ariaLabel)
  );

  expect(
    unnamedHeaders,
    [
      'Data tables must expose named column headers so users understand each cell value.',
      `Unnamed headers: ${JSON.stringify(unnamedHeaders, null, 2)}`,
    ].join('\n')
  ).toEqual([]);
}

async function getFocusState(
  page: Page,
  targetId: string
): Promise<{
  targetId: string;
  activeId: string;
  activeTag: string;
  activeHtml: string;
  targetContainsFocus: boolean;
  activeIsTarget: boolean;
}> {
  return page.evaluate((id) => {
    const targetElement = document.getElementById(id);
    const activeElement = document.activeElement;
    return {
      targetId: id,
      activeId: activeElement?.id ?? '',
      activeTag: activeElement?.tagName ?? '',
      activeHtml: activeElement instanceof HTMLElement ? activeElement.outerHTML : '',
      targetContainsFocus: Boolean(targetElement && activeElement && targetElement.contains(activeElement)),
      activeIsTarget: Boolean(targetElement && activeElement === targetElement),
    };
  }, targetId);
}

async function getTargetDescriptionState(target: Locator): Promise<{
  describedBy: string[];
  visibleDescriptions: { id: string; className: string; text: string }[];
  hasVisibleErrorDescription: boolean;
}> {
  return target.evaluate((element) => {
    const describedBy = (element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const visibleDescriptions = describedBy
      .map((id) => document.getElementById(id))
      .filter((description): description is HTMLElement => Boolean(description))
      .filter((description) => {
        const style = window.getComputedStyle(description);
        return style.visibility !== 'hidden' && style.display !== 'none' && description.getClientRects().length > 0;
      })
      .map((description) => ({
        id: description.id,
        className: description.className,
        text: description.textContent?.trim() ?? '',
      }));

    return {
      describedBy,
      visibleDescriptions,
      hasVisibleErrorDescription: visibleDescriptions.some(
        (description) => /error/i.test(description.id) || /error/i.test(String(description.className))
      ),
    };
  });
}

function cssEscape(value: string): string {
  return value.replaceAll(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, String.raw`\$1`);
}

function resolveSamePageFragmentTarget(
  href: string | null,
  currentUrl: string
): { href: string; targetId: string; error: string } {
  if (!href) {
    return {
      href: '',
      targetId: '',
      error: 'Error summary link should target an element id, for example "#reason". Current href is empty.',
    };
  }

  const targetUrl = new URL(href, currentUrl);
  const pageUrl = new URL(currentUrl);
  if (!targetUrl.hash) {
    return {
      href,
      targetId: '',
      error: `Error summary link should include a fragment targeting the invalid control, for example "#reason". Current href: "${href}".`,
    };
  }

  if (targetUrl.origin !== pageUrl.origin || targetUrl.pathname !== pageUrl.pathname || targetUrl.search !== pageUrl.search) {
    return {
      href,
      targetId: '',
      error: `Error summary link should target the current page plus an element fragment. Current href: "${href}", current URL: "${currentUrl}".`,
    };
  }

  const targetId = decodeURIComponent(targetUrl.hash.slice(1));
  if (!/^[A-Za-z][\w:.-]*$/.test(targetId)) {
    return {
      href,
      targetId: '',
      error: `Error summary link fragment should be a valid element id. Current href: "${href}".`,
    };
  }

  return { href, targetId, error: '' };
}
