import { expect, test } from '@playwright/test';
import { openFileChooserByKeyboard } from '../../E2E/utils/accessibility/openFileChooserByKeyboard';

test('ATCE-8 uses real Tab and Enter to open the native file chooser', { tag: '@svc-internal' }, async ({ page }) => {
  await page.setContent('<button>Start</button><label for="file">Choose a file</label><input type="file" id="file">');
  const input = page.getByLabel('Choose a file');
  const chooser = await openFileChooserByKeyboard(page, input);
  await chooser.setFiles({ name: 'proof.txt', mimeType: 'text/plain', buffer: Buffer.from('test fixture') });
  await expect(input).toHaveValue(/proof\.txt$/);
});

test('ATCE-8 rejects a file input removed from Tab order', { tag: '@svc-internal' }, async ({ page }) => {
  await page.setContent(
    '<button>Start</button><label for="file">Choose a file</label><input type="file" id="file" tabindex="-1">'
  );
  await expect(openFileChooserByKeyboard(page, page.getByLabel('Choose a file'))).rejects.toThrow(/Tab reaches/);
});
