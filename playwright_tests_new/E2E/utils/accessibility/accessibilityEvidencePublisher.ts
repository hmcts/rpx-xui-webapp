import type { Page, TestInfo } from '@playwright/test';
import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'node:crypto';
import type { AccessibilityEngine } from './accessibilityAudit';

export type AccessibilityContext = {
  scenarioId?: string;
  persona?: string;
  language?: string;
  authentication?: string;
  dataMode?: string;
};

const contexts = new WeakMap<TestInfo, AccessibilityContext>();
const pages = new WeakMap<TestInfo, Page>();

/** Registers the page whose DOM finding selectors refer to, so findings can be grouped by owning component. */
export function setAccessibilityEvidencePage(testInfo: TestInfo, page?: Page): void {
  if (page) pages.set(testInfo, page);
  else pages.delete(testInfo);
}

export function setAccessibilityEvidenceContext(testInfo: TestInfo, context?: AccessibilityContext): void {
  if (context) contexts.set(testInfo, context);
  else contexts.delete(testInfo);
}

export function formatAccessibilityContext(context?: AccessibilityContext): string {
  return Object.entries(context ?? {})
    .map(([key, value]) => `${key}: ${value}`)
    .join(' / ');
}

export type PublishedAccessibilityEvidenceEntry = {
  context?: AccessibilityContext;
  engine: AccessibilityEngine | 'summary';
  feature?: string;
  pageState?: string;
  testTitle: string;
  attachmentPrefix: string;
  htmlFileName: string;
  jsonFileName: string;
  screenshotFileName: string;
  violationCount: number;
  reviewCount?: number;
  reviewRules?: string[];
  status?: string;
  summary?: string;
  rules: string[];
  targets: string[];
  findings?: PublishedFinding[];
  summaryFileName?: string;
  reportFileName?: string;
  url?: string;
  /** Document title of the scanned state (summary entries only). */
  pageTitle?: string;
};

/**
 * Groups summary entries whose document title is shared by different screens (different URL paths).
 * A title that does not change between screens does not identify the page (2.4.2). Query strings and
 * fragments are ignored, so validation states of one form are not reported against each other.
 */
export function findSharedPageTitles(
  entries: PublishedAccessibilityEvidenceEntry[]
): Array<{ title: string; screens: Array<{ path: string; testTitle: string }> }> {
  const screensByTitle = new Map<string, Map<string, string>>();
  for (const entry of entries) {
    if (entry.engine !== 'summary' || entry.pageTitle === undefined || !entry.url) continue;
    let pathname = entry.url;
    try {
      pathname = new URL(entry.url).pathname;
    } catch {
      // Keep the raw value when the URL cannot be parsed.
    }
    const title = entry.pageTitle.trim();
    const screens = screensByTitle.get(title) ?? new Map<string, string>();
    if (!screens.has(pathname)) screens.set(pathname, entry.testTitle);
    screensByTitle.set(title, screens);
  }
  return Array.from(screensByTitle.entries())
    .filter(([, screens]) => screens.size > 1)
    .map(([title, screens]) => ({
      title,
      screens: Array.from(screens.entries())
        .map(([path, testTitle]) => ({ path, testTitle }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    }))
    .sort((a, b) => b.screens.length - a.screens.length || a.title.localeCompare(b.title));
}

export type PublishedFinding = {
  rule: string;
  targets: string[];
  summary?: string;
  anchor?: string;
  /** A review item rather than a failure. */
  review?: boolean;
  /** Owning component for each target, in the same order; null when the target could not be resolved. */
  components?: Array<string | null>;
};

/** Generic wrappers that own every element on the page and so say nothing about where a finding comes from. */
const APP_SHELL_COMPONENTS = ['exui-root', 'app-root'];

/**
 * Names the component that owns each target: the nearest custom element (an Angular component host such as
 * `ccd-write-date-field`), or a tag-and-class signature when no component encloses it. Targets that do not match
 * exactly one element (ambiguous selectors, iframe paths, removed nodes, invalid selectors) are null. Never throws; findings are returned unchanged on error.
 */
export async function resolveFindingComponents(
  page: Page | undefined,
  findings: PublishedFinding[]
): Promise<PublishedFinding[]> {
  const targets = Array.from(new Set(findings.flatMap((finding) => finding.targets)));
  if (!page || targets.length === 0) return findings;
  try {
    const resolved = await page.evaluate(
      ({ selectors, shell }) =>
        selectors.map((selector) => {
          let matches: NodeListOf<Element>;
          try {
            matches = document.querySelectorAll(selector);
          } catch {
            return null;
          }
          // A selector that matches several elements (a bare tag name, say) cannot say which one the finding is about.
          if (matches.length !== 1) return null;
          const element = matches[0];
          for (let node: Element | null = element; node;) {
            const tag = node.tagName.toLowerCase();
            if (tag.includes('-') && !shell.includes(tag)) return tag;
            const parent: Element | null = node.parentElement;
            const root = node.getRootNode();
            node = parent ?? (root instanceof ShadowRoot ? root.host : null);
          }
          const classes = Array.from(element.classList)
            .filter((value) => !/^(ng-|cdk-)/.test(value))
            .slice(0, 2);
          return `${element.tagName.toLowerCase()}${classes.map((value) => `.${value}`).join('')}`;
        }),
      { selectors: targets, shell: APP_SHELL_COMPONENTS }
    );
    const byTarget = new Map(targets.map((target, index) => [target, resolved[index]]));
    return findings.map((finding) => ({ ...finding, components: finding.targets.map((target) => byTarget.get(target) ?? null) }));
  } catch {
    return findings;
  }
}

export type ComponentFindingGroup = {
  component: string;
  engine: string;
  rule: string;
  review: boolean;
  occurrences: number;
  screens: Array<{ testTitle: string; htmlFileName: string; anchor?: string }>;
};

/**
 * Groups findings by engine, rule and owning component across every page state, so one defect in a shared
 * component reads as one item with many places rather than many separate items. Groups seen on the most
 * screens come first.
 */
export function groupFindingsByComponent(entries: PublishedAccessibilityEvidenceEntry[]): ComponentFindingGroup[] {
  const groups = new Map<string, ComponentFindingGroup>();
  for (const entry of entries) {
    for (const finding of entry.findings ?? []) {
      finding.targets.forEach((_, index) => {
        const component = finding.components?.[index];
        if (!component) return;
        const review = Boolean(finding.review);
        const key = [entry.engine, finding.rule, component, review].join('|');
        const group = groups.get(key) ?? {
          component,
          engine: entry.engine,
          rule: finding.rule,
          review,
          occurrences: 0,
          screens: [],
        };
        group.occurrences += 1;
        if (!group.screens.some((screen) => screen.htmlFileName === entry.htmlFileName)) {
          group.screens.push({ testTitle: entry.testTitle, htmlFileName: entry.htmlFileName, anchor: finding.anchor });
        }
        groups.set(key, group);
      });
    }
  }
  return Array.from(groups.values()).sort(
    (a, b) =>
      Number(a.review) - Number(b.review) ||
      b.screens.length - a.screens.length ||
      b.occurrences - a.occurrences ||
      a.component.localeCompare(b.component) ||
      a.rule.localeCompare(b.rule)
  );
}

const EVIDENCE_MANIFEST_FILE = 'manifest.json';
const EVIDENCE_ENTRY_PREFIX = 'manifest-entry-';

export async function publishAccessibilityEvidence(
  testInfo: TestInfo,
  evidence: {
    attachmentPrefix: string;
    entry: Omit<
      PublishedAccessibilityEvidenceEntry,
      'testTitle' | 'attachmentPrefix' | 'htmlFileName' | 'jsonFileName' | 'screenshotFileName'
    >;
    html: string | Buffer;
    json: unknown;
    screenshot?: Buffer;
    screenshotSuffix?: string;
    extraFiles?: Array<{ fileName: string; body: string | Buffer }>;
  }
): Promise<PublishedAccessibilityEvidenceEntry> {
  const evidenceDir = getEvidenceDir();
  const context = evidence.entry.context ?? contexts.get(testInfo);
  const contextKey = context ? JSON.stringify(Object.entries(context).sort(([a], [b]) => a.localeCompare(b))) : '';
  const variant = contextKey ? `-${createHash('sha256').update(contextKey).digest('hex').slice(0, 12)}` : '';
  const baseName = `${sanitiseFileName(testInfo.title)}-${evidence.attachmentPrefix}${variant}`;
  const htmlFileName = `${baseName}.html`;
  const jsonFileName = `${baseName}.json`;
  const screenshotFileName = evidence.screenshot ? `${baseName}${evidence.screenshotSuffix ?? '-screenshot.png'}` : '';
  const findings = evidence.entry.findings
    ? await resolveFindingComponents(pages.get(testInfo), evidence.entry.findings)
    : undefined;
  const entry: PublishedAccessibilityEvidenceEntry = {
    ...evidence.entry,
    ...(findings ? { findings } : {}),
    ...(context ? { context } : {}),
    testTitle: testInfo.title,
    attachmentPrefix: evidence.attachmentPrefix,
    htmlFileName,
    jsonFileName,
    screenshotFileName,
  };

  await fs.mkdir(evidenceDir, { recursive: true });
  await fs.writeFile(path.join(evidenceDir, htmlFileName), evidence.html);
  await fs.writeFile(path.join(evidenceDir, jsonFileName), JSON.stringify(evidence.json, null, 2));
  if (evidence.screenshot) {
    await fs.writeFile(path.join(evidenceDir, screenshotFileName), evidence.screenshot);
  }
  for (const extraFile of evidence.extraFiles ?? []) {
    await fs.writeFile(path.join(evidenceDir, extraFile.fileName), extraFile.body);
  }

  await writeEvidenceEntry(evidenceDir, baseName, entry);
  await writeEvidenceManifest(evidenceDir, entry);
  await writeEvidenceIndex(evidenceDir);
  return entry;
}

export function getEvidenceDir(): string {
  return path.resolve(
    process.env.PW_A11Y_EVIDENCE_DIR ||
      path.join(
        process.env.PLAYWRIGHT_REPORT_FOLDER || 'functional-output/tests/playwright-accessibility/odhin-report',
        'accessibility-evidence'
      )
  );
}

async function writeEvidenceEntry(
  evidenceDir: string,
  baseName: string,
  entry: PublishedAccessibilityEvidenceEntry
): Promise<void> {
  await fs.writeFile(path.join(evidenceDir, `${EVIDENCE_ENTRY_PREFIX}${baseName}.json`), JSON.stringify(entry, null, 2));
}

async function writeEvidenceManifest(evidenceDir: string, entry: PublishedAccessibilityEvidenceEntry): Promise<void> {
  const manifestPath = path.join(evidenceDir, EVIDENCE_MANIFEST_FILE);
  const existingEntries = await readEvidenceManifest(evidenceDir);
  const retainedEntries = existingEntries.filter((existingEntry) => evidenceEntryKey(existingEntry) !== evidenceEntryKey(entry));

  await fs.writeFile(manifestPath, JSON.stringify([...retainedEntries, entry], null, 2));
}

async function readEvidenceManifest(evidenceDir: string): Promise<PublishedAccessibilityEvidenceEntry[]> {
  const entriesByKey = new Map<string, PublishedAccessibilityEvidenceEntry>();

  try {
    const manifest = JSON.parse(await fs.readFile(path.join(evidenceDir, EVIDENCE_MANIFEST_FILE), 'utf8'));
    if (Array.isArray(manifest)) {
      for (const entry of manifest.filter(isPublishedEvidenceEntry)) {
        entriesByKey.set(evidenceEntryKey(entry), entry);
      }
    }
  } catch {
    // Missing or partially written aggregate manifests are tolerated; per-test entry files are the source of truth.
  }

  try {
    const fileNames = await fs.readdir(evidenceDir);
    await Promise.all(
      fileNames
        .filter((fileName) => fileName.startsWith(EVIDENCE_ENTRY_PREFIX) && fileName.endsWith('.json'))
        .map(async (fileName) => {
          try {
            const entry = JSON.parse(await fs.readFile(path.join(evidenceDir, fileName), 'utf8'));
            if (isPublishedEvidenceEntry(entry)) {
              entriesByKey.set(evidenceEntryKey(entry), entry);
            }
          } catch {
            // Ignore a single corrupt entry so one failed write does not break the whole report.
          }
        })
    );
  } catch {
    return Array.from(entriesByKey.values());
  }

  return Array.from(entriesByKey.values());
}

function evidenceEntryKey(entry: PublishedAccessibilityEvidenceEntry): string {
  return entry.htmlFileName;
}

function isPublishedEvidenceEntry(value: unknown): value is PublishedAccessibilityEvidenceEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<PublishedAccessibilityEvidenceEntry>;
  return (
    typeof candidate.testTitle === 'string' &&
    typeof candidate.attachmentPrefix === 'string' &&
    typeof candidate.htmlFileName === 'string' &&
    typeof candidate.jsonFileName === 'string' &&
    typeof candidate.screenshotFileName === 'string' &&
    typeof candidate.violationCount === 'number' &&
    Array.isArray(candidate.rules) &&
    Array.isArray(candidate.targets)
  );
}

async function writeEvidenceIndex(evidenceDir: string): Promise<void> {
  const entries = await readEvidenceManifest(evidenceDir);
  const sharedTitles = findSharedPageTitles(entries)
    .map(
      (shared) => `
        <li>
          <strong>${escapeHtml(shared.title || '(empty title)')}</strong> is used by ${shared.screens.length} screens:
          <ul>${shared.screens.map((screen) => `<li><code>${escapeHtml(screen.path)}</code> (${escapeHtml(screen.testTitle)})</li>`).join('')}</ul>
        </li>
      `
    )
    .join('');
  const componentRows = groupFindingsByComponent(entries)
    .map(
      (group) => `
        <tr>
          <td><code>${escapeHtml(group.component)}</code></td>
          <td>${escapeHtml(group.engine)}: ${escapeHtml(group.rule)}${group.review ? ' (review)' : ''}</td>
          <td>${group.screens.length}</td>
          <td>${group.occurrences}</td>
          <td>${group.screens
            .slice(0, 10)
            .map(
              (screen) =>
                `<a href="./${escapeAttribute(screen.htmlFileName)}${screen.anchor ? `#${escapeAttribute(screen.anchor)}` : ''}">${escapeHtml(screen.testTitle)}</a>`
            )
            .join('<br />')}${group.screens.length > 10 ? `<br />and ${group.screens.length - 10} more` : ''}</td>
        </tr>
      `
    )
    .join('');
  const rows = entries
    .sort((a, b) => a.testTitle.localeCompare(b.testTitle) || a.attachmentPrefix.localeCompare(b.attachmentPrefix))
    .map(
      (entry) => `
        <li>
          <a class="issue-link" href="./${escapeAttribute(entry.htmlFileName)}">${escapeHtml(entry.testTitle)}</a>
          <p>${escapeHtml(entry.feature ?? 'accessibility')} / ${escapeHtml(entry.pageState ?? entry.engine)}</p>
          <p>${escapeHtml(formatAccessibilityContext(entry.context))}</p>
          <p>Status: ${escapeHtml(entry.status ?? 'not recorded')}</p>
          <p>${entry.reviewCount ?? 0} node(s) needing investigation: ${escapeHtml((entry.reviewRules ?? []).join(', ') || 'none recorded')}</p>
          <p>${entry.violationCount} ${escapeHtml(entry.engine)} issue(s): ${escapeHtml(entry.rules.join(', '))}</p>
          ${entry.screenshotFileName ? `<a href="./${escapeAttribute(entry.screenshotFileName)}">screenshot</a> |` : ''}
          <a href="./${escapeAttribute(entry.jsonFileName)}">JSON evidence</a>
          ${entry.reportFileName ? `| <a href="./${escapeAttribute(entry.reportFileName)}">native report</a>` : ''}
        </li>
      `
    )
    .join('');

  await fs.writeFile(
    path.join(evidenceDir, 'index.html'),
    `
      <html>
        <head>
          <title>Accessibility Evidence</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 24px; color: #0b0c0c; }
            .banner { background: #1d70b8; color: #fff; padding: 16px; margin-bottom: 24px; }
            .issue-link { font-weight: bold; font-size: 18px; }
            li { margin-bottom: 16px; }
            table { border-collapse: collapse; width: 100%; margin-bottom: 24px; }
            th, td { border: 1px solid #b1b4b6; padding: 8px; text-align: left; vertical-align: top; }
            th { background: #f3f2f1; }
          </style>
        </head>
        <body>
          <div class="banner">
            <h1>ACCESSIBILITY EVIDENCE</h1>
            <p>Open each item for engine-specific findings, screenshots, JSON, and native reports where available.</p>
          </div>
          <h2>Page titles shared by different screens (WCAG 2.4.2)</h2>
          ${sharedTitles ? `<ul>${sharedTitles}</ul>` : '<p>No title is shared by screens with different paths.</p>'}
          <h2>Findings grouped by component</h2>
          <p>One row per rule and owning component across all page states. Fix a shared component once instead of reading the same finding on every screen. Review items are listed after failures.</p>
          ${
            componentRows
              ? `<table><thead><tr><th>Component</th><th>Engine: rule</th><th>Screens</th><th>Occurrences</th><th>Where</th></tr></thead><tbody>${componentRows}</tbody></table>`
              : '<p>No findings with a resolvable target.</p>'
          }
          <h2>Evidence by page state</h2>
          <ol>${rows}</ol>
        </body>
      </html>
    `
  );
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll('`', '&#96;');
}

export function sanitiseFileName(value: string, fallback = 'accessibility'): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120) || fallback
  );
}
