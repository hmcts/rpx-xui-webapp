import type { TestInfo } from '@playwright/test';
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
  findings?: Array<{ rule: string; targets: string[]; summary?: string; anchor?: string }>;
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
  const entry: PublishedAccessibilityEvidenceEntry = {
    ...evidence.entry,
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
          </style>
        </head>
        <body>
          <div class="banner">
            <h1>ACCESSIBILITY EVIDENCE</h1>
            <p>Open each item for engine-specific findings, screenshots, JSON, and native reports where available.</p>
          </div>
          <h2>Page titles shared by different screens (WCAG 2.4.2)</h2>
          ${sharedTitles ? `<ul>${sharedTitles}</ul>` : '<p>No title is shared by screens with different paths.</p>'}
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
