import type { Page } from '@playwright/test';

/** What a page holds that decides which judgement-only checks apply to it. */
export type PageContentInventory = {
  images: number;
  formControls: number;
  errorMessages: number;
  tables: number;
  media: number;
  frames: number;
  links: number;
  statusRegions: number;
  dialogs: number;
};

/** A WCAG check no engine can decide, left for the expert with the reason it applies to this page. */
export type ManualCheck = {
  criterion: string;
  title: string;
  prompt: string;
  /** How many relevant elements were found, for checks that depend on page content. */
  count?: number;
};

export type ReviewHandover = {
  manualChecks: ManualCheck[];
  /** The main landmark's accessibility tree in Playwright's ARIA snapshot form, with numbers (other than heading levels), month and weekday names and UUIDs masked; undefined when it could not be read. */
  accessibilityTree?: string;
};

const MAX_TREE_LINES = 400;

/** Checks that need judgement on every page, whatever it contains. */
const ALWAYS: ManualCheck[] = [
  {
    criterion: '1.3.2',
    title: 'Meaningful sequence',
    prompt: 'Read the accessibility tree below in order. Does it make sense without the visual layout?',
  },
  {
    criterion: '2.4.3',
    title: 'Focus order',
    prompt: 'The keyboard evidence lists every Tab stop in order. Does that order follow the task?',
  },
  {
    criterion: '2.4.6',
    title: 'Headings and labels',
    prompt: 'Do headings and labels describe their topic or purpose, not just exist?',
  },
  {
    criterion: '1.4.1',
    title: 'Use of colour',
    prompt: 'Is any status, required field or error shown by colour alone (for example a coloured tag with no text)?',
  },
  {
    criterion: '1.3.3',
    title: 'Sensory characteristics',
    prompt: 'Do instructions rely on shape, position or colour ("the green button", "on the right")?',
  },
  {
    criterion: '3.2.3 / 3.2.4',
    title: 'Consistent navigation and identification',
    prompt: 'Compare with other screens: are repeated menus in the same order and do the same controls use the same names?',
  },
];

/**
 * Builds the checklist an expert still has to work through for one page state: the always-applicable checks plus
 * those that the page's content makes relevant. Automated engines cannot judge any of these; listing them per page
 * lets a review start from what is left instead of from the whole standard.
 */
export function buildManualReviewChecklist(inventory: PageContentInventory): ManualCheck[] {
  const checks = [...ALWAYS];
  const when = (count: number, check: Omit<ManualCheck, 'count'>) => {
    if (count > 0) checks.push({ ...check, count });
  };
  when(inventory.images, {
    criterion: '1.1.1',
    title: 'Text alternatives',
    prompt: 'Does each image name say what the image is for, and are decorative images hidden?',
  });
  when(inventory.formControls, {
    criterion: '3.3.2 / 1.3.5',
    title: 'Labels, instructions and input purpose',
    prompt:
      'Are labels and hints enough to complete each field correctly? Do personal data fields (name, email, phone, address) have the right autocomplete?',
  });
  when(inventory.formControls, {
    criterion: '3.3.4',
    title: 'Error prevention',
    prompt: 'If submitting has legal or data consequences, can the user check, correct or reverse it first?',
  });
  when(inventory.errorMessages, {
    criterion: '3.3.1 / 3.3.3',
    title: 'Error identification and suggestion',
    prompt: 'Does each error message say what is wrong and how to fix it, in plain words?',
  });
  when(inventory.tables, {
    criterion: '1.3.1',
    title: 'Table structure',
    prompt: 'Do header cells, caption and scope match what the table actually shows?',
  });
  when(inventory.media, {
    criterion: '1.2.1 - 1.2.5',
    title: 'Time-based media',
    prompt: 'Do audio and video have captions, transcripts or audio description as needed?',
  });
  when(inventory.frames, {
    criterion: '4.1.2',
    title: 'Embedded frames',
    prompt: 'Does each frame title describe its content, and is the content inside accessible?',
  });
  when(inventory.links, {
    criterion: '2.4.4',
    title: 'Link purpose',
    prompt: 'Is the purpose of each link clear from its text or the sentence around it ("Change", "View" in tables)?',
  });
  when(inventory.statusRegions + inventory.dialogs, {
    criterion: '4.1.3',
    title: 'Status messages',
    prompt: 'Are messages announced at the right moment with useful wording, and not repeated or missed?',
  });
  return checks;
}

/** Month and weekday names, full and abbreviated, as dates relative to today render them. */
const DATE_WORDS =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\b/g;

/**
 * Masks UUIDs, digit runs (case references, dates, counts) and month and weekday names so the same screen with
 * different data, or on a different day, reads the same. Heading levels stay, so a changed level shows as a change.
 */
export function normaliseAccessibilityTree(tree: string): string {
  const lines = tree
    .replace(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi, '#')
    .replace(/(?<!\[level=)\d+/g, '#')
    .replace(DATE_WORDS, '#')
    .split('\n');
  return lines.length > MAX_TREE_LINES
    ? [...lines.slice(0, MAX_TREE_LINES), `# ${lines.length - MAX_TREE_LINES} more lines not shown`].join('\n')
    : lines.join('\n');
}

/**
 * Collects the expert handover for the current page state: the judgement-only checklist and the main landmark's
 * accessibility tree. Never throws; what cannot be read is left out.
 */
export async function collectReviewHandover(page: Page, includeTree = false): Promise<ReviewHandover> {
  const inventory = await page
    .evaluate((): PageContentInventory => {
      const visible = (element: Element) =>
        !element.closest('[aria-hidden="true"], [hidden], [inert]') &&
        element.getClientRects().length > 0 &&
        window.getComputedStyle(element).visibility !== 'hidden';
      const count = (selector: string) => Array.from(document.querySelectorAll(selector)).filter(visible).length;
      return {
        images: count('img:not([alt=""]), [role="img"], input[type="image"], area[href]'),
        formControls: count(
          'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea'
        ),
        errorMessages: count('.govuk-error-message, .govuk-error-summary, [role="alert"]'),
        tables: count('table, [role="table"], [role="grid"]'),
        media: count('video, audio'),
        frames: count('iframe'),
        links: count('a[href]'),
        statusRegions: count('[aria-live]:not([aria-live="off"]), [role="status"], [role="log"]'),
        dialogs: count('dialog[open], [role="dialog"], [role="alertdialog"]'),
      };
    })
    .catch(() => undefined);

  // PW_A11Y_ACCESSIBILITY_TREE=off skips the snapshot (at most 5 s per page state) when a run must be faster.
  const accessibilityTree =
    includeTree && process.env.PW_A11Y_ACCESSIBILITY_TREE !== 'off' ? await readMainAccessibilityTree(page) : undefined;

  return {
    manualChecks: inventory ? buildManualReviewChecklist(inventory) : [...ALWAYS],
    ...(accessibilityTree === undefined ? {} : { accessibilityTree }),
  };
}

async function readMainAccessibilityTree(page: Page): Promise<string | undefined> {
  try {
    const main = page.locator('main, [role="main"]').first();
    const root = (await main.count()) > 0 ? main : page.locator('body');
    return normaliseAccessibilityTree(await root.ariaSnapshot({ timeout: 5_000 }));
  } catch {
    return undefined;
  }
}
