import { createHash } from 'node:crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { AccessibilityContext } from './accessibilityEvidencePublisher';

/** The subset of a published evidence entry the baseline reads. */
export type BaselineSourceEntry = {
  engine: string;
  feature?: string;
  pageState?: string;
  testTitle: string;
  context?: AccessibilityContext;
  htmlFileName: string;
  findings?: Array<{
    rule: string;
    targets: string[];
    anchor?: string;
    review?: boolean;
    components?: Array<string | null>;
    occurrences?: number;
  }>;
  checks?: Array<{ name: string; status: string; message?: string; rules?: string[] }>;
  /** Playwright test id and publish time, used to drop entries left over from an earlier attempt or run. */
  testId?: string;
  publishedAt?: string;
  /** Summary entries only: when the audit that produced this summary started. */
  auditStartedAt?: string;
  /**
   * Engines that completed for the page state. Set on summary entries, and on any entry that records its own coverage
   * (the real-login entries, which have no summary); entries without it say nothing about coverage.
   */
  engines?: string[];
  /** Summary entries only. */
  accessibilityTree?: string;
};

/** One finding, identified so the same defect on the same screen gets the same key in every run. */
export type FindingFingerprint = {
  key: string;
  engine: string;
  rule: string;
  scope: string;
  /** The selector with generated parts masked, or `(page)` for a page-level finding. Part of the key. */
  where: string;
  /** Owning component when it resolved; shown for orientation, not part of the key because resolution can vary. */
  component?: string;
  /** Review item rather than issue; not part of the key, since axe can move a node between the two. */
  review: boolean;
  count: number;
  htmlFileName: string;
  anchor?: string;
};

export type BaselineFinding = Pick<FindingFingerprint, 'key' | 'engine' | 'rule' | 'scope' | 'where' | 'review'> & {
  /** How many times the finding occurred when the baseline was taken. Missing in a version 1 baseline: unknown. */
  occurrences?: number;
};

/**
 * The file a team commits to say "these findings are known"; generated from a run, never edited by hand.
 * Version 2 adds `occurrences` per finding. A version 1 file is still read: its findings are compared as before,
 * but without occurrences nothing can be reported as increased.
 */
export type FindingsBaseline = {
  version: 1 | 2;
  generatedAt: string;
  /** Engines that completed for each page state when the baseline was taken. */
  scopes: Record<string, string[]>;
  findings: BaselineFinding[];
  /**
   * Accessibility tree per page state. Kept as text only for synthetic-data page states; any other state stores
   * `sha256:<hash>`, so page text from real data never reaches a committed file.
   */
  trees: Record<string, string>;
};

export type TreeChange = {
  scope: string;
  added: string[];
  removed: string[];
  /** True when the baseline held only a hash, so the lines that changed are unknown. */
  hashedOnly?: boolean;
  htmlFileName?: string;
};

/** A known finding that now occurs more often than in the baseline. */
export type IncreasedFinding = FindingFingerprint & { baselineOccurrences: number };

/** A page state, or engines on it, the comparison could not judge against the baseline. */
export type NotCoveredScope = {
  scope: string;
  engines: string[];
  /** True when findings were published for these engines but no entry recorded that the engines completed. */
  noCoverageRecord?: boolean;
};

/** A page state in the comparison, listed once with every engine that was not compared on it. */
export type NotInBaselineScope = {
  scope: string;
  engines: string[];
  /** Engines whose findings were published without a record that the engine completed. */
  enginesWithoutCoverageRecord?: string[];
};

export type BaselineComparison =
  | { baselineFound: false; baselinePath: string; error?: string }
  | {
      baselineFound: true;
      baselinePath: string;
      generatedAt: string;
      newFindings: FindingFingerprint[];
      /** Known findings that occur more often than in the baseline (only when the baseline recorded occurrences). */
      increasedFindings: IncreasedFinding[];
      /** Known findings that were review items in the baseline and are now issues. */
      escalatedFindings: FindingFingerprint[];
      resolvedFindings: BaselineFinding[];
      treeChanges: TreeChange[];
      /**
       * Page states, or engines on a page state, that the baseline did not cover, or whose findings carry no record of
       * which engines completed; their findings are not called new.
       */
      notInBaseline: NotInBaselineScope[];
    };

/**
 * Where a committed baseline is read from unless PW_A11Y_BASELINE_FILE says otherwise. Adopt it only from a run on
 * synthetic data; trees from other page states are stored as hashes, but selectors and rule names are kept as text.
 */
export const DEFAULT_BASELINE_FILE = 'playwright_tests_new/E2E/testData/accessibility/findings-baseline.json';
const MAX_TREE_CHANGE_LINES = 40;
const TREE_HASH_PREFIX = 'sha256:';

/** Names a page state independently of file names, so a renamed test does not count as a new screen. */
export function scopeOf(entry: Pick<BaselineSourceEntry, 'feature' | 'pageState' | 'testTitle' | 'context'>): string {
  const context = Object.entries(entry.context ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
  return `${entry.feature ?? entry.testTitle} / ${entry.pageState ?? entry.testTitle}${context ? ` (${context})` : ''}`;
}

const UUID = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi;
/**
 * Ids that Angular Material, the CDK and Angular itself number with a per-page counter (`mat-input-12`,
 * `mat-mdc-checkbox-3-input`, `cdk-overlay-0`, `ng-tns-c12-3`), plus the case UI toolkit's `collection-item-N`.
 * The counter changes with what else rendered first, so it says nothing about which control is meant.
 */
const COUNTER_ID = /(?<![a-z\d-])((?:mat|cdk|ngb|ng)-[a-z][a-z\d-]*?-|collection-item-)\d+(?!\d)/gi;
/** Angular animations also number the component in `ng-tns-c<component>-<n>`; that number is generated too, at any length. */
const ANIMATION_COMPONENT_ID = /(?<![a-z\d-])ng-tns-c\d+/gi;
/** Emulated view encapsulation attributes (`_ngcontent-ng-c1234567`, `_nghost-abc-c12`) carry a generated suffix. */
const ENCAPSULATION_ATTRIBUTE = /_ng(?:content|host)-[\w-]+/g;
/** Four or more digits: case references, hearing ids, timestamps. */
const LONG_DIGIT_RUN = /\d{4,}/g;

/**
 * Masks only recognised generated parts of a selector (UUIDs, counter-numbered framework ids, encapsulation
 * attributes and runs of four or more digits), so a known finding keeps its key when they change. Short numbers a
 * person wrote (`#address-line-2`, `#field-1`, `:nth-child(3)`, `h2`) stay, so different controls keep different keys.
 */
export function normaliseTarget(target: string): string {
  return target
    .replace(UUID, '#')
    .replace(ENCAPSULATION_ATTRIBUTE, (attribute) => attribute.replace(/\d+/g, '#'))
    .replace(COUNTER_ID, '$1#')
    .replace(ANIMATION_COMPONENT_ID, 'ng-tns-c#')
    .replace(LONG_DIGIT_RUN, '#');
}

/**
 * Page states on synthetic or mocked data hold no real case or person data, so their accessibility tree can be
 * kept as text. A state with no data mode recorded is treated as real data.
 */
export function isSyntheticDataMode(dataMode: string | undefined): boolean {
  return dataMode === 'synthetic' || Boolean(dataMode?.startsWith('mocked'));
}

/**
 * Drops engine entries an earlier attempt or run left behind: an engine that is clean on a retry publishes nothing,
 * so its old entry would otherwise still count. An engine entry is current when it was published after the audit that
 * produced the latest summary for the same test and page state started; a test that audits several page states keeps
 * each one's entries. Entries without timing data are kept.
 */
export function currentEntries<T extends BaselineSourceEntry>(entries: T[]): T[] {
  const auditKey = (entry: BaselineSourceEntry) => `${entry.testId}|${scopeOf(entry)}`;
  const auditStart = new Map<string, string>();
  for (const entry of entries) {
    if (entry.engine !== 'summary' || !entry.testId || !entry.auditStartedAt) continue;
    const known = auditStart.get(auditKey(entry));
    if (!known || entry.auditStartedAt > known) auditStart.set(auditKey(entry), entry.auditStartedAt);
  }
  return entries.filter((entry) => {
    if (entry.engine === 'summary' || !entry.testId || !entry.publishedAt) return true;
    const started = auditStart.get(auditKey(entry));
    return !started || entry.publishedAt >= started;
  });
}

export function collectFingerprints(entries: BaselineSourceEntry[]): FindingFingerprint[] {
  const byKey = new Map<string, FindingFingerprint>();
  for (const entry of currentEntries(entries)) {
    const scope = scopeOf(entry);
    if (entry.engine === 'summary') {
      for (const check of entry.checks ?? []) {
        if (!['failed', 'known', 'needs-review'].includes(check.status)) continue;
        const engine = `behaviour:${check.name}`;
        const rule = check.status === 'failed' ? 'failed-check' : check.status;
        const key = [engine, rule, scope, '(page)'].join(' | ');
        byKey.set(key, {
          key,
          engine,
          rule,
          scope,
          where: '(page)',
          review: check.status !== 'failed',
          count: 1,
          htmlFileName: entry.htmlFileName,
        });
      }
      continue;
    }
    for (const finding of entry.findings ?? []) {
      const places = finding.targets.length > 0 ? finding.targets : [''];
      places.forEach((target, index) => {
        const where = target ? normaliseTarget(target) : '(page)';
        const key = [entry.engine, finding.rule, scope, where].join(' | ');
        const existing = byKey.get(key);
        if (existing) {
          existing.count += finding.targets.length === 0 ? (finding.occurrences ?? 1) : 1;
          // An issue anywhere outranks a review item for the same place.
          existing.review &&= Boolean(finding.review);
          existing.component ??= finding.components?.[index] ?? undefined;
        } else {
          const component = finding.components?.[index];
          byKey.set(key, {
            key,
            engine: entry.engine,
            rule: finding.rule,
            scope,
            where,
            ...(component ? { component } : {}),
            review: Boolean(finding.review),
            count: finding.targets.length === 0 ? (finding.occurrences ?? 1) : 1,
            htmlFileName: entry.htmlFileName,
            anchor: finding.anchor,
          });
        }
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Engines that completed per page state, read from every entry that records them (summary entries, and entries
 * that carry their own coverage); page states that share a scope are merged.
 */
export function collectScopes(entries: BaselineSourceEntry[]): Record<string, string[]> {
  const scopes: Record<string, Set<string>> = {};
  for (const entry of entries) {
    const engines = (scopes[scopeOf(entry)] ??= new Set());
    entry.engines?.forEach((engine) => engines.add(engine));
    if (entry.engine === 'summary') {
      for (const check of entry.checks ?? []) {
        if (check.status !== 'skipped') engines.add(`behaviour:${check.name}`);
      }
    }
  }
  return Object.fromEntries(Object.entries(scopes).map(([scope, engines]) => [scope, Array.from(engines).sort()]));
}

/**
 * Engines with findings on a page state for which no entry recorded that the engine completed. Such findings cannot
 * be compared (a missing finding there proves nothing), so they are reported as not covered instead of being dropped.
 */
export function collectUncoveredScopes(entries: BaselineSourceEntry[]): NotCoveredScope[] {
  const scopes = collectScopes(entries);
  const uncovered = new Map<string, Set<string>>();
  for (const finding of collectFingerprints(entries)) {
    if (scopes[finding.scope]?.includes(finding.engine)) continue;
    const engines = uncovered.get(finding.scope) ?? new Set<string>();
    engines.add(finding.engine);
    uncovered.set(finding.scope, engines);
  }
  return Array.from(uncovered.entries())
    .map(([scope, engines]) => ({ scope, engines: Array.from(engines).sort(), noCoverageRecord: true }))
    .sort((a, b) => a.scope.localeCompare(b.scope));
}

const hashTree = (tree: string) => `${TREE_HASH_PREFIX}${createHash('sha256').update(tree).digest('hex')}`;

/** First summary per scope with a tree, in a stable order so a shared scope always yields the same tree. */
function treesByScope(entries: BaselineSourceEntry[]): Map<string, BaselineSourceEntry> {
  const byScope = new Map<string, BaselineSourceEntry>();
  const summaries = entries
    .filter((entry) => entry.engine === 'summary' && entry.accessibilityTree !== undefined)
    .sort((a, b) => a.htmlFileName.localeCompare(b.htmlFileName));
  for (const entry of summaries) {
    const scope = scopeOf(entry);
    if (!byScope.has(scope)) byScope.set(scope, entry);
  }
  return byScope;
}

export function buildBaseline(entries: BaselineSourceEntry[], generatedAt = new Date().toISOString()): FindingsBaseline {
  const trees: Record<string, string> = {};
  for (const [scope, entry] of treesByScope(entries)) {
    const tree = entry.accessibilityTree!;
    trees[scope] = isSyntheticDataMode(entry.context?.dataMode) ? tree : hashTree(tree);
  }
  return {
    version: 2,
    generatedAt,
    scopes: collectScopes(entries),
    findings: collectFingerprints(entries).map(({ key, engine, rule, scope, where, review, count }) => ({
      key,
      engine,
      rule,
      scope,
      where,
      review,
      occurrences: count,
    })),
    trees,
  };
}

/**
 * Compares this run with the baseline. Only page states and engines that ran in both are compared: a finding on a
 * screen the baseline never scanned is reported as "not in baseline", and a baseline finding counts as resolved only
 * when its engine completed on that screen in this run (a partial run or an engine error never resolves anything).
 */
export function compareWithBaseline(
  entries: BaselineSourceEntry[],
  baseline: FindingsBaseline,
  baselinePath: string
): BaselineComparison {
  const current = collectFingerprints(entries);
  const currentScopes = collectScopes(entries);
  const baselineByKey = new Map(baseline.findings.map((finding) => [finding.key, finding]));
  const currentKeys = new Set(current.map((finding) => finding.key));
  const coveredByBaseline = (scope: string, engine: string) => baseline.scopes[scope]?.includes(engine) ?? false;
  const ranNow = (scope: string, engine: string) => currentScopes[scope]?.includes(engine) ?? false;
  // A finding is compared only where its engine completed in both runs; the rest is listed as not covered.
  const compared = current.filter(
    (finding) => coveredByBaseline(finding.scope, finding.engine) && ranNow(finding.scope, finding.engine)
  );

  const notInBaseline = mergeNotCoveredScopes([
    ...Object.entries(currentScopes)
      .map(([scope, engines]) => ({ scope, engines: engines.filter((engine) => !coveredByBaseline(scope, engine)) }))
      .filter((item) => item.engines.length > 0),
    ...collectUncoveredScopes(entries),
  ]);

  const increasedFindings: IncreasedFinding[] = [];
  const escalatedFindings: FindingFingerprint[] = [];
  for (const finding of compared) {
    const known = baselineByKey.get(finding.key);
    if (!known) continue;
    if (typeof known.occurrences === 'number' && finding.count > known.occurrences) {
      increasedFindings.push({ ...finding, baselineOccurrences: known.occurrences });
    }
    if (known.review === true && !finding.review) escalatedFindings.push(finding);
  }

  const treeChanges: TreeChange[] = [];
  for (const [scope, entry] of treesByScope(entries)) {
    const before = baseline.trees[scope];
    const now = entry.accessibilityTree!;
    if (before === undefined) continue;
    if (before.startsWith(TREE_HASH_PREFIX)) {
      if (before !== hashTree(now)) {
        treeChanges.push({ scope, added: [], removed: [], hashedOnly: true, htmlFileName: entry.htmlFileName });
      }
    } else if (before !== now) {
      treeChanges.push({ scope, ...diffLines(before, now), htmlFileName: entry.htmlFileName });
    }
  }

  return {
    baselineFound: true,
    baselinePath,
    generatedAt: baseline.generatedAt,
    newFindings: compared.filter((finding) => !baselineByKey.has(finding.key)),
    increasedFindings,
    escalatedFindings,
    resolvedFindings: baseline.findings.filter(
      (finding) => !currentKeys.has(finding.key) && ranNow(finding.scope, finding.engine)
    ),
    treeChanges: treeChanges.sort((a, b) => a.scope.localeCompare(b.scope)),
    notInBaseline,
  };
}

/**
 * One row per page state: a scope can be outside the baseline for some engines and lack a coverage record for others.
 * Engines are merged, and those without a coverage record are named so the row still says why each is not compared.
 */
function mergeNotCoveredScopes(items: NotCoveredScope[]): NotInBaselineScope[] {
  const byScope = new Map<string, { engines: Set<string>; withoutRecord: Set<string> }>();
  for (const item of items) {
    const merged = byScope.get(item.scope) ?? { engines: new Set<string>(), withoutRecord: new Set<string>() };
    for (const engine of item.engines) {
      merged.engines.add(engine);
      if (item.noCoverageRecord) merged.withoutRecord.add(engine);
    }
    byScope.set(item.scope, merged);
  }
  return Array.from(byScope.entries())
    .map(([scope, { engines, withoutRecord }]) => ({
      scope,
      engines: Array.from(engines).sort(),
      ...(withoutRecord.size > 0 ? { enginesWithoutCoverageRecord: Array.from(withoutRecord).sort() } : {}),
    }))
    .sort((a, b) => a.scope.localeCompare(b.scope));
}

/** Lines present on one side only, as a multiset, so a moved block reads as unchanged and a repeated row is still counted. */
export function diffLines(before: string, after: string): { added: string[]; removed: string[] } {
  const counts = new Map<string, number>();
  for (const line of before.split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of after.split('\n')) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added.push(line);
  }
  const removed = Array.from(counts.entries()).flatMap(([line, left]) => Array<string>(left).fill(line));
  return { added: added.slice(0, MAX_TREE_CHANGE_LINES), removed: removed.slice(0, MAX_TREE_CHANGE_LINES) };
}

export function resolveBaselinePath(): string {
  return path.resolve(process.env.PW_A11Y_BASELINE_FILE || DEFAULT_BASELINE_FILE);
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isRecordOf = (value: unknown, check: (item: unknown) => boolean): boolean =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.values(value as object).every(check);

/** Checks every field the comparison reads, so a hand-merged or truncated file is ignored instead of throwing later. */
export function isFindingsBaseline(value: unknown): value is FindingsBaseline {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.version === 1 || candidate.version === 2) &&
    typeof candidate.generatedAt === 'string' &&
    isRecordOf(candidate.scopes, isStringArray) &&
    isRecordOf(candidate.trees, (tree) => typeof tree === 'string') &&
    Array.isArray(candidate.findings) &&
    candidate.findings.every(
      (finding) =>
        Boolean(finding) &&
        typeof finding === 'object' &&
        ['key', 'engine', 'rule', 'scope', 'where'].every(
          (field) => typeof (finding as Record<string, unknown>)[field] === 'string'
        ) &&
        ['undefined', 'number'].includes(typeof (finding as Record<string, unknown>).occurrences)
    )
  );
}

/** Reads the committed baseline; undefined when there is none or it is not a valid version 1 or 2 baseline. Never throws. */
export async function readBaseline(baselinePath: string): Promise<FindingsBaseline | undefined> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(baselinePath, 'utf8'));
    return isFindingsBaseline(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * One row per finding for a tracker import. Fields are quoted, and a cell that a spreadsheet would read as a formula
 * (including after leading whitespace) is prefixed with an apostrophe. With a comparison, `newKeys` marks findings new
 * since the baseline and `changes` names how a known finding changed (`increased`, `escalated`).
 */
export function toFindingsCsv(
  fingerprints: FindingFingerprint[],
  newKeys?: Set<string>,
  changes?: Map<string, string[]>
): string {
  const cell = (value: string | number | boolean) => {
    const text = String(value);
    const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const header = ['Engine', 'Rule', 'Type', 'Page state', 'Selector', 'Component', 'Occurrences', 'Evidence'];
  if (newKeys) header.push('New since baseline', 'Change since baseline');
  const rows = fingerprints.map((finding) => {
    const row: Array<string | number | boolean> = [
      finding.engine,
      finding.rule,
      finding.review ? 'review' : 'issue',
      finding.scope,
      finding.where,
      finding.component ?? '',
      finding.count,
      `${finding.htmlFileName}${finding.anchor ? `#${finding.anchor}` : ''}`,
    ];
    if (newKeys) row.push(newKeys.has(finding.key) ? 'yes' : 'no', (changes?.get(finding.key) ?? []).join(' and '));
    return row.map(cell).join(',');
  });
  return [header.map(cell).join(','), ...rows].join('\n') + '\n';
}
