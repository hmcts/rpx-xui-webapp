import { expect, type FileChooser, type Locator, type Page } from '@playwright/test';

export async function openFileChooserByKeyboard(
  page: Page,
  input: Locator,
  { maxTabPresses = 60 }: { maxTabPresses?: number } = {}
): Promise<FileChooser> {
  await expect(input).toBeVisible();
  for (let attempt = 0; attempt < maxTabPresses; attempt += 1) {
    if (await input.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(input, 'ATCE-8: Tab reaches the file upload control').toBeFocused({ timeout: 1000 });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    page.bringToFront().then(() => page.keyboard.press('Enter')),
  ]);
  return chooser;
}
