import type { Page } from '@playwright/test';
import { findKnownAccessibilityFinding, type KnownAccessibilityFinding } from './accessibilityKnownFindings';

/**
 * Only `failed` fails the audit. `known` is a tolerated known finding, `needs-review` asks a person to judge, and
 * `skipped` means the check did not run because an earlier check left the audited state.
 */
export type AccessibilityCheckStatus = 'passed' | 'failed' | 'known' | 'needs-review' | 'skipped';

/** What a check returns when it ran but its result is neither a pass nor a failure. */
export type AccessibilityCheckReport = { status: 'known' | 'needs-review'; message: string; rules?: string[] };

export type AccessibilityBehaviourCheck = { name: string; run: () => Promise<void | AccessibilityCheckReport> };

export type AccessibilityCheckOutcome = {
  name: string;
  status: AccessibilityCheckStatus;
  message?: string;
  rules?: string[];
};

export type AccessibilityCheckProblem = { message: string; rule?: string; html?: string };

/** A check failure that lists its problems, so rule-tagged problems can be matched against known findings. */
export class AccessibilityCheckProblemsError extends Error {
  constructor(
    heading: string,
    readonly problems: AccessibilityCheckProblem[]
  ) {
    super([heading, ...problems.map((problem) => problem.message)].join('\n'));
    this.name = 'AccessibilityCheckProblemsError';
  }
}

/** The state a check needs was not there, so the checks after it would not test the audited state either. */
export class AccessibilityCheckPreconditionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessibilityCheckPreconditionError';
  }
}

export async function expectPrecondition(assertion: Promise<unknown>): Promise<void> {
  try {
    await assertion;
  } catch (error) {
    throw new AccessibilityCheckPreconditionError(errorMessage(error));
  }
}

export function isAccessibilityCheckFailure(check: Pick<AccessibilityCheckOutcome, 'status'>): boolean {
  return check.status === 'failed';
}

export function classifyAccessibilityCheckError(
  error: unknown,
  knownFindings: KnownAccessibilityFinding[],
  today: Date = new Date()
): Omit<AccessibilityCheckOutcome, 'name'> {
  const message = errorMessage(error);
  if (error instanceof AccessibilityCheckPreconditionError) {
    return { status: 'failed', message: `Precondition failed: ${message}` };
  }
  if (!(error instanceof AccessibilityCheckProblemsError) || error.problems.length === 0) {
    return { status: 'failed', message };
  }
  const known = error.problems.map((problem) =>
    problem.rule
      ? findKnownAccessibilityFinding('behaviour-check', { rule: problem.rule, html: problem.html }, knownFindings, today)
      : undefined
  );
  const rules = Array.from(new Set(error.problems.flatMap((problem) => (problem.rule ? [problem.rule] : []))));
  if (known.every(Boolean)) {
    const reasons = Array.from(new Set(known.map((entry) => entry?.reason)));
    return { status: 'known', message: `Known finding (${reasons.join('; ')}): ${message}`, rules };
  }
  return { status: 'failed', message, ...(rules.length ? { rules } : {}) };
}

/**
 * Runs the checks in order against the audited state. Once a check's precondition fails, or a check leaves the
 * audited URL (a `correct` step that submits a valid form), the remaining checks are recorded as skipped.
 */
export async function runAccessibilityBehaviourChecks(
  page: Page,
  checks: AccessibilityBehaviourCheck[],
  options: { auditedUrl: string; knownFindings: KnownAccessibilityFinding[]; today?: Date }
): Promise<AccessibilityCheckOutcome[]> {
  const outcomes: AccessibilityCheckOutcome[] = [];
  let skipReason = '';
  for (const check of checks) {
    if (skipReason) {
      outcomes.push({ name: check.name, status: 'skipped', message: skipReason });
      continue;
    }
    try {
      const report = await check.run();
      outcomes.push(report ? { name: check.name, ...report } : { name: check.name, status: 'passed' });
    } catch (error) {
      outcomes.push({ name: check.name, ...classifyAccessibilityCheckError(error, options.knownFindings, options.today) });
      if (error instanceof AccessibilityCheckPreconditionError) {
        skipReason = `Not run: the precondition of "${check.name}" failed, so this check would not test the audited state.`;
      }
    }
    if (!skipReason && !isSameDocument(page.url(), options.auditedUrl)) {
      skipReason = `Not run: "${check.name}" left the audited page (${options.auditedUrl} -> ${page.url()}).`;
    }
  }
  return outcomes;
}

/** Fragment changes (an error-summary link) stay on the audited page; any other URL change does not. */
function isSameDocument(currentUrl: string, auditedUrl: string): boolean {
  try {
    const current = new URL(currentUrl);
    const audited = new URL(auditedUrl);
    current.hash = '';
    audited.hash = '';
    return current.href === audited.href;
  } catch {
    return currentUrl === auditedUrl;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
