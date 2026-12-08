import { expect, test } from '../../fixtures';
import type { Page } from '@playwright/test';
import type { CaseDetailsPage } from '../../page-objects/pages/exui/caseDetails.po';
import { openEventBehaviourJourney } from '../../../integration/helpers/eventBehaviourMockRoutes.helper';
import { buildRichTextAccessibilityTrigger } from '../../../integration/mocks/richTextAccessibility.mock';
import { auditAccessibilityPage } from '../../utils/accessibility/accessibilityAudit';
import {
  assertAccessibilityStateCoverage,
  REQUIRED_PAGE_STATE_ENGINES,
} from '../../utils/accessibility/accessibilityStateCoverage';

const openRichTextEditor = async ({ page, caseDetailsPage }: { page: Page; caseDetailsPage: CaseDetailsPage }) => {
  await openEventBehaviourJourney(page, caseDetailsPage, {
    trigger: buildRichTextAccessibilityTrigger(),
  });
  await caseDetailsPage.selectCaseAction('Record outcome', {
    expectedLocator: page.getByRole('toolbar', { name: 'Outcome note formatting options' }),
  });
};

const richTextAccessibilityStates = [
  {
    title: 'Outcome note editor',
    feature: 'rich text editor',
    engines: REQUIRED_PAGE_STATE_ENGINES,
    setup: openRichTextEditor,
  },
  {
    title: 'Outcome note editor with required-field error',
    feature: 'rich text editor',
    engines: REQUIRED_PAGE_STATE_ENGINES,
    setup: async ({ page, caseDetailsPage }: { page: Page; caseDetailsPage: CaseDetailsPage }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      await editor.focus();
      await editor.blur();
    },
  },
];
const initialEditorState = richTextAccessibilityStates[0];
const requiredFieldErrorState = richTextAccessibilityStates[1];
assertAccessibilityStateCoverage(richTextAccessibilityStates);
test.describe(
  'rich text editor accessibility interactions @accessibility @a11y @wave-a11y',
  {
    annotation: [
      { type: 'feature', description: 'rich text editor' },
      { type: 'page-state', description: 'Outcome note editor' },
    ],
  },
  () => {
    test.beforeEach(async ({ page, caseDetailsPage }) => {
      await initialEditorState.setup({ page, caseDetailsPage });
    });

    test('audits the initial editor state', async ({ page }, testInfo) => {
      await auditAccessibilityPage(page, testInfo, {
        defaultEngines: initialEditorState.engines,
        requiredEngines: initialEditorState.engines,
        checkSkipLink: true,
        checkNarrowViewport: true,
        feature: initialEditorState.feature,
        pageState: initialEditorState.title,
        continueAfterFindings: true,
      });
    });

    test('exposes the editor, toolbar and validation semantics to assistive technology', async ({ page }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      const toolbar = page.getByRole('toolbar', { name: 'Outcome note formatting options' });

      await expect(editor).toHaveAttribute('aria-multiline', 'true');
      await expect(editor).toHaveAttribute('aria-required', 'true');
      await expect(editor).toHaveAttribute('aria-invalid', 'false');
      await expect(editor).toHaveAttribute('aria-labelledby', /OutcomeNote_label/);
      await expect(editor).toHaveAttribute('aria-describedby', /OutcomeNote_hint/);
      await expect(toolbar).toBeVisible();
      await expect(toolbar.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'false');
      const buttons = [
        'Undo',
        'Redo',
        'Bold',
        'Italic',
        'Underline',
        'Paragraph',
        'Numbered List',
        'Bullet List',
        'Decrease Indent',
        'Increase Indent',
      ];
      for (const label of buttons) {
        await expect(toolbar.getByRole('button', { name: label })).toBeVisible();
      }
      await expect(toolbar.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-keyshortcuts', 'Control+B');
      await expect(toolbar.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
    });

    test('supports keyboard formatting and exposes the active command state', async ({ page }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      const boldButton = page
        .getByRole('toolbar', { name: 'Outcome note formatting options' })
        .getByRole('button', { name: 'Bold' });

      await editor.focus();
      await editor.press('ControlOrMeta+b');
      await editor.pressSequentially('Formatted outcome note');

      await expect(boldButton).toHaveAttribute('aria-pressed', 'true');
      await expect(editor.locator('strong, b')).toContainText('Formatted outcome note');
    });

    test(
      'reports the required-field error through the editor description',
      {
        annotation: { type: 'accessibility-expected-scans', description: '1' },
      },
      async ({ page, caseDetailsPage }, testInfo) => {
        const editor = page.getByRole('textbox', { name: 'Outcome note' });

        await requiredFieldErrorState.setup({ page, caseDetailsPage });

        await expect(editor).toHaveAttribute('aria-invalid', 'true');
        await expect(editor).toHaveAttribute('aria-describedby', /OutcomeNote_error/);
        await expect(page.getByText('Outcome note is required')).toBeVisible();
        await auditAccessibilityPage(page, testInfo, {
          defaultEngines: requiredFieldErrorState.engines,
          requiredEngines: requiredFieldErrorState.engines,
          feature: requiredFieldErrorState.feature,
          pageState: requiredFieldErrorState.title,
        });
      }
    );

    test('exposes italic and underline state through toolbar buttons', async ({ page }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      const toolbar = page.getByRole('toolbar', { name: 'Outcome note formatting options' });

      await editor.focus();
      await editor.press('ControlOrMeta+i');
      await editor.press('ControlOrMeta+u');
      await editor.pressSequentially('Emphasised and underlined');

      await expect(toolbar.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
      await expect(toolbar.getByRole('button', { name: 'Underline' })).toHaveAttribute('aria-pressed', 'true');
      await expect(editor.locator('em, i')).toContainText('Emphasised and underlined');
      await expect(editor.locator('u')).toContainText('Emphasised and underlined');
    });

    test('supports ordered and unordered list commands with accessible state', async ({ page }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      const toolbar = page.getByRole('toolbar', { name: 'Outcome note formatting options' });

      await editor.focus();
      await toolbar.getByRole('button', { name: 'Numbered List' }).click();
      await editor.pressSequentially('Ordered item');
      await expect(toolbar.getByRole('button', { name: 'Numbered List' })).toHaveAttribute('aria-pressed', 'true');
      await expect(editor.locator('ol')).toContainText('Ordered item');

      await editor.press('Enter');
      await toolbar.getByRole('button', { name: 'Bullet List' }).click();
      await editor.pressSequentially('Bullet item');
      await expect(toolbar.getByRole('button', { name: 'Bullet List' })).toHaveAttribute('aria-pressed', 'true');
      await expect(editor.locator('ul')).toContainText('Bullet item');
    });

    test('keeps the editor and toolbar keyboard reachable', async ({ page }) => {
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      const toolbar = page.getByRole('toolbar', { name: 'Outcome note formatting options' });
      const undo = toolbar.getByRole('button', { name: 'Undo' });
      const redo = toolbar.getByRole('button', { name: 'Redo' });
      const bold = toolbar.getByRole('button', { name: 'Bold' });

      await editor.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(undo).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(redo).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(bold).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(editor).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(bold).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(redo).toBeFocused();
    });
  }
);
