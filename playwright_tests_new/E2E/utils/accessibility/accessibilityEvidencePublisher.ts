import type { Page, TestInfo } from '@playwright/test';
import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'node:crypto';
import type { AccessibilityEngine } from './accessibilityAudit';
import {
  buildBaseline,
  collectFingerprints,
  compareWithBaseline,
  readBaseline,
  resolveBaselinePath,
  toFindingsCsv,
  type BaselineComparison,
} from './accessibilityFindingsBaseline';
import type { ManualCheck } from './accessibilityReviewHandover';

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

export function allowsRawAccessibilityEvidence(testInfo: TestInfo, context = contexts.get(testInfo)): boolean {
  const mode = context?.dataMode;
  return mode === 'synthetic' || mode === 'mocked-backend' || mode === 'mocked-case-data-and-welsh-translations';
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
  /**
   * Engines that completed without an execution error; the baseline compares only these. Set on summary entries and
   * on entries that have no summary and record their own coverage (real login).
   */
  engines?: string[];
  /** Judgement-only checks left for the expert (summary entries only). */
  manualChecks?: ManualCheck[];
  /** Main landmark's ARIA snapshot, numbers and UUIDs masked (summary entries only). */
  accessibilityTree?: string;
  /** Recorded interaction checks (summary entries only); skipped checks do not count as covered. */
  checks?: Array<{ name: string; status: string; message?: string; rules?: string[] }>;
  /** When the audit behind this summary started (summary entries only); older engine entries for the test are stale. */
  auditStartedAt?: string;
  /** Set on every entry when published. */
  testId?: string;
  publishedAt?: string;
  runId?: string;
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
  /** Count for a page-level finding that has no DOM target, such as a sanitized login rule count. */
  occurrences?: number;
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
/** This run's findings in baseline form: copy it to the baseline path to accept every current finding as known. */
export const FINDINGS_FINGERPRINTS_FILE = 'findings-fingerprints.json';
export const FINDINGS_COMPARISON_FILE = 'findings-compared-with-baseline.json';
export const FINDINGS_CSV_FILE = 'findings.csv';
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
    testId: testInfo.testId,
    publishedAt: new Date().toISOString(),
    runId: process.env.PW_A11Y_EVIDENCE_RUN_ID,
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
  if (!entry.runId) {
    await writeEvidenceManifest(evidenceDir, entry);
    await writeEvidenceIndex(evidenceDir);
  }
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
  await writeFileAtomically(path.join(evidenceDir, `${EVIDENCE_ENTRY_PREFIX}${baseName}.json`), JSON.stringify(entry, null, 2));
}

async function writeEvidenceManifest(evidenceDir: string, entry: PublishedAccessibilityEvidenceEntry): Promise<void> {
  const manifestPath = path.join(evidenceDir, EVIDENCE_MANIFEST_FILE);
  const existingEntries = await readEvidenceManifest(evidenceDir);
  const retainedEntries = existingEntries.filter((existingEntry) => evidenceEntryKey(existingEntry) !== evidenceEntryKey(entry));

  await writeFileAtomically(manifestPath, JSON.stringify([...retainedEntries, entry], null, 2));
}

async function readEvidenceManifest(evidenceDir: string): Promise<PublishedAccessibilityEvidenceEntry[]> {
  const entriesByKey = new Map<string, PublishedAccessibilityEvidenceEntry>();
  const runId = process.env.PW_A11Y_EVIDENCE_RUN_ID;
  const isCurrent = (entry: PublishedAccessibilityEvidenceEntry) => !runId || entry.runId === runId;

  try {
    const manifest = JSON.parse(await fs.readFile(path.join(evidenceDir, EVIDENCE_MANIFEST_FILE), 'utf8'));
    if (Array.isArray(manifest)) {
      for (const entry of manifest.filter(isPublishedEvidenceEntry).filter(isCurrent)) {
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
            if (isPublishedEvidenceEntry(entry) && isCurrent(entry)) {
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

/**
 * Groups the expert checklist across page states: each check with the screens it applies to, most widespread first.
 */
export function groupManualChecks(
  entries: PublishedAccessibilityEvidenceEntry[]
): Array<{ criterion: string; title: string; prompt: string; screens: Array<{ testTitle: string; htmlFileName: string }> }> {
  const groups = new Map<
    string,
    { criterion: string; title: string; prompt: string; screens: Array<{ testTitle: string; htmlFileName: string }> }
  >();
  for (const entry of entries) {
    if (entry.engine !== 'summary') continue;
    for (const check of entry.manualChecks ?? []) {
      const key = `${check.criterion}|${check.title}`;
      const group = groups.get(key) ?? { criterion: check.criterion, title: check.title, prompt: check.prompt, screens: [] };
      group.screens.push({ testTitle: entry.testTitle, htmlFileName: entry.htmlFileName });
      groups.set(key, group);
    }
  }
  return Array.from(groups.values()).sort(
    (a, b) => b.screens.length - a.screens.length || a.criterion.localeCompare(b.criterion, undefined, { numeric: true })
  );
}

const baselineCache = new Map<string, ReturnType<typeof readBaseline>>();
let prettierModule: Promise<typeof import('prettier') | undefined> | undefined;

/**
 * The baseline path as people should read it: relative to the repository (the working directory of the run) when it
 * is inside it, so the index and the comparison file never carry a workspace path.
 */
export function displayBaselinePath(baselinePath: string, root = process.cwd()): string {
  const relative = path.relative(root, baselinePath);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.split(path.sep).join('/') : baselinePath;
}

/**
 * Serialises JSON the way the repository's Prettier config would write it at `targetPath`, so a file copied there
 * passes `prettier -c`. Falls back to plain JSON when Prettier cannot be loaded or fails.
 */
export async function formatJsonForRepository(value: unknown, targetPath: string): Promise<string> {
  const json = JSON.stringify(value, null, 2);
  try {
    prettierModule ??= import('prettier').catch(() => undefined);
    const prettier = await prettierModule;
    if (!prettier) return `${json}\n`;
    const options = (await prettier.resolveConfig(targetPath)) ?? {};
    return await prettier.format(json, { ...options, filepath: targetPath, parser: 'json' });
  } catch {
    return `${json}\n`;
  }
}

async function writeBaselineFiles(
  evidenceDir: string,
  entries: PublishedAccessibilityEvidenceEntry[]
): Promise<BaselineComparison> {
  const baselinePath = resolveBaselinePath();
  const shownPath = displayBaselinePath(baselinePath);
  // Reporting only: a problem here is shown in the index and must never fail the audit that is publishing.
  try {
    if (!baselineCache.has(baselinePath)) baselineCache.set(baselinePath, readBaseline(baselinePath));
    const baseline = await baselineCache.get(baselinePath);
    const comparison: BaselineComparison = baseline
      ? compareWithBaseline(entries, baseline, shownPath)
      : { baselineFound: false, baselinePath: shownPath };
    const newKeys = comparison.baselineFound ? new Set(comparison.newFindings.map((finding) => finding.key)) : undefined;
    const changes = new Map<string, string[]>();
    if (comparison.baselineFound) {
      const mark = (key: string, change: string) => changes.set(key, [...(changes.get(key) ?? []), change]);
      comparison.increasedFindings.forEach((finding) => mark(finding.key, 'increased'));
      comparison.escalatedFindings.forEach((finding) => mark(finding.key, 'escalated'));
    }
    // Formatted as the repository's Prettier would, so the file can be adopted as the baseline and still pass lint.
    await writeFileAtomically(
      path.join(evidenceDir, FINDINGS_FINGERPRINTS_FILE),
      await formatJsonForRepository(buildBaseline(entries), baselinePath)
    );
    await writeFileAtomically(path.join(evidenceDir, FINDINGS_COMPARISON_FILE), JSON.stringify(comparison, null, 2));
    await writeFileAtomically(
      path.join(evidenceDir, FINDINGS_CSV_FILE),
      toFindingsCsv(collectFingerprints(entries), newKeys, changes)
    );
    return comparison;
  } catch (error) {
    return { baselineFound: false, baselinePath: shownPath, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Writes through a temporary file and a rename, so a reader or a parallel writer never sees a half-written file. */
async function writeFileAtomically(filePath: string, body: string): Promise<void> {
  const temporary = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await fs.writeFile(temporary, body);
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

const evidenceLink = (htmlFileName: string | undefined, anchor: string | undefined, label: string) =>
  htmlFileName
    ? `<a href="./${escapeAttribute(htmlFileName)}${anchor ? `#${escapeAttribute(anchor)}` : ''}">${escapeHtml(label)}</a>`
    : escapeHtml(label);

/** The "compared with baseline" section of the evidence index. */
export function buildBaselineSectionHtml(comparison: BaselineComparison): string {
  const adopt = `To accept the current findings as known, copy <a href="./${FINDINGS_FINGERPRINTS_FILE}">${FINDINGS_FINGERPRINTS_FILE}</a> from a complete run to <code>${escapeHtml(comparison.baselinePath)}</code> (or point <code>PW_A11Y_BASELINE_FILE</code> at it). The comparison never changes a test result.`;
  if (!comparison.baselineFound) {
    return comparison.error
      ? `<p>The baseline comparison could not be produced (${escapeHtml(comparison.error)}). Test results are unaffected. ${adopt}</p>`
      : `<p>No baseline found, so every finding below is unreviewed. ${adopt}</p>`;
  }
  const list = <T>(items: T[], render: (item: T) => string, empty: string) =>
    items.length > 0
      ? `<ul>${items
          .slice(0, 200)
          .map((item) => `<li>${render(item)}</li>`)
          .join('')}</ul>${items.length > 200 ? `<p>and ${items.length - 200} more in the JSON.</p>` : ''}`
      : `<p>${empty}</p>`;
  return `
    <p>Baseline taken ${escapeHtml(comparison.generatedAt)}. ${adopt} Full detail: <a href="./${FINDINGS_COMPARISON_FILE}">${FINDINGS_COMPARISON_FILE}</a>.</p>
    <h3>New since baseline (${comparison.newFindings.length})</h3>
    ${list(
      comparison.newFindings,
      (finding) =>
        `${evidenceLink(finding.htmlFileName, finding.anchor, `${finding.engine}: ${finding.rule}`)}${finding.review ? ' (review)' : ''} on <strong>${escapeHtml(finding.scope)}</strong> at <code>${escapeHtml(finding.where)}</code>${finding.component ? ` in <code>${escapeHtml(finding.component)}</code>` : ''}`,
      'Nothing new on the page states and engines the baseline covers.'
    )}
    <h3>Occurring more often than in the baseline (${comparison.increasedFindings.length})</h3>
    ${list(
      comparison.increasedFindings,
      (finding) =>
        `${evidenceLink(finding.htmlFileName, finding.anchor, `${finding.engine}: ${finding.rule}`)} on <strong>${escapeHtml(finding.scope)}</strong> at <code>${escapeHtml(finding.where)}</code>: ${finding.baselineOccurrences} then, ${finding.count} now`,
      'No known finding occurs more often (a version 1 baseline records no occurrences, so it cannot show this).'
    )}
    <h3>Review items that are now issues (${comparison.escalatedFindings.length})</h3>
    ${list(
      comparison.escalatedFindings,
      (finding) =>
        `${evidenceLink(finding.htmlFileName, finding.anchor, `${finding.engine}: ${finding.rule}`)} on <strong>${escapeHtml(finding.scope)}</strong> at <code>${escapeHtml(finding.where)}</code>`,
      'No known review item has become an issue.'
    )}
    <h3>Accessibility tree changed (${comparison.treeChanges.length})</h3>
    ${list(
      comparison.treeChanges,
      (change) =>
        change.hashedOnly
          ? `${evidenceLink(change.htmlFileName, undefined, change.scope)}: changed (the baseline keeps only a hash for page states not on synthetic or mocked data; compare with the page summary)`
          : `${evidenceLink(change.htmlFileName, undefined, change.scope)}<details><summary>${change.added.length || change.removed.length ? `${change.added.length} line(s) added, ${change.removed.length} removed` : 'Node order changed'}</summary><pre>${escapeHtml(
              [...change.removed.map((line) => `- ${line}`), ...change.added.map((line) => `+ ${line}`)].join('\n')
            )}</pre></details>`,
      'No change in roles, names or structure of the main content.'
    )}
    <h3>Gone since baseline (${comparison.resolvedFindings.length})</h3>
    ${list(
      comparison.resolvedFindings,
      (finding) =>
        `${escapeHtml(`${finding.engine}: ${finding.rule}`)} on <strong>${escapeHtml(finding.scope)}</strong> at <code>${escapeHtml(finding.where)}</code>`,
      'No baseline finding has gone on the page states this run covered.'
    )}
    <h3>Not covered by the baseline (${comparison.notInBaseline.length})</h3>
    ${list(
      comparison.notInBaseline,
      (item) =>
        `<strong>${escapeHtml(item.scope)}</strong>: ${escapeHtml(item.engines.join(', '))}${
          item.enginesWithoutCoverageRecord
            ? ` (findings for ${escapeHtml(item.enginesWithoutCoverageRecord.join(', '))} published without a record of which engines completed, so they are not compared)`
            : ''
        }`,
      'Every page state and engine in this run is in the baseline.'
    )}
  `;
}

/**
 * Rebuilds the index and the baseline files from every entry file. Parallel workers each do this after publishing;
 * a worker that finds entry files written after it read them builds again, so whichever worker writes last has
 * included every entry that existed when it finished.
 */
async function writeEvidenceIndex(evidenceDir: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await listEntryFiles(evidenceDir);
    await renderEvidenceIndex(evidenceDir, await readEvidenceManifest(evidenceDir));
    const after = await listEntryFiles(evidenceDir);
    // A new entry, or one rewritten in place (a retry keeps its file name), means this pass may have missed it.
    if (Array.from(after).every(([fileName, modified]) => before.get(fileName) === modified)) return;
  }
}

/** Entry file names with their modification times. Entry files are renamed into place, so each is complete. */
async function listEntryFiles(evidenceDir: string): Promise<Map<string, number>> {
  const files = new Map<string, number>();
  try {
    for (const fileName of await fs.readdir(evidenceDir)) {
      if (!fileName.startsWith(EVIDENCE_ENTRY_PREFIX) || !fileName.endsWith('.json')) continue;
      const stat = await fs.stat(path.join(evidenceDir, fileName)).catch(() => undefined);
      if (stat) files.set(fileName, stat.mtimeMs);
    }
  } catch {
    // An unreadable directory has nothing to rebuild from.
  }
  return files;
}

export async function finalizeAccessibilityEvidence(): Promise<void> {
  const evidenceDir = getEvidenceDir();
  const entries = await readEvidenceManifest(evidenceDir);
  await fs.mkdir(evidenceDir, { recursive: true });
  await writeFileAtomically(path.join(evidenceDir, EVIDENCE_MANIFEST_FILE), JSON.stringify(entries, null, 2));
  await renderEvidenceIndex(evidenceDir, entries);
}

async function renderEvidenceIndex(evidenceDir: string, entries: PublishedAccessibilityEvidenceEntry[]): Promise<void> {
  const comparison = await writeBaselineFiles(evidenceDir, entries);
  const manualRows = groupManualChecks(entries)
    .map(
      (group) => `
        <tr>
          <td>${escapeHtml(group.criterion)} ${escapeHtml(group.title)}</td>
          <td>${escapeHtml(group.prompt)}</td>
          <td>${group.screens.length}</td>
          <td>${group.screens
            .slice(0, 10)
            .map((screen) => evidenceLink(screen.htmlFileName, undefined, screen.testTitle))
            .join('<br />')}${group.screens.length > 10 ? `<br />and ${group.screens.length - 10} more` : ''}</td>
        </tr>
      `
    )
    .join('');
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

  await writeFileAtomically(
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
          <h2>Compared with the baseline</h2>
          ${buildBaselineSectionHtml(comparison)}
          <p>Every finding as one row per page state and component: <a href="./${FINDINGS_CSV_FILE}">${FINDINGS_CSV_FILE}</a> (for a tracker import).</p>
          <h2>Still needs a person</h2>
          <p>Checks no engine can decide, with the page states they apply to. Each page summary repeats its own list and shows its accessibility tree.</p>
          ${
            manualRows
              ? `<table><thead><tr><th>WCAG check</th><th>What to judge</th><th>Page states</th><th>Where</th></tr></thead><tbody>${manualRows}</tbody></table>`
              : '<p>No page summary recorded a checklist.</p>'
          }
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
