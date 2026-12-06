import type { Page, TestInfo } from '@playwright/test';
import { attachAccessibilityEvidence, runAxeAudit } from './axeEvidence';

export interface KnownAxeViolation {
  id: string;
  description: string;
  maxNodes: number;
  /** Optional exact target allow-list for rules whose known node is stable. */
  targets?: string[];
  /** Why the finding is tolerated and where the fix is tracked. */
  reason: string;
  /** ISO date (YYYY-MM-DD). After this date the entry stops suppressing the finding, so it is reviewed again. */
  reviewBy: string;
}

/** Also used for the known findings of the other engines, which share the `reviewBy` contract. */
export function isKnownAxeViolationExpired(
  knownViolation: Pick<KnownAxeViolation, 'reviewBy'>,
  today: Date = new Date()
): boolean {
  const reviewBy = new Date(`${knownViolation.reviewBy}T23:59:59.999Z`);
  if (Number.isNaN(reviewBy.getTime())) {
    // An unreadable date must not silently keep a finding suppressed.
    return true;
  }
  return today.getTime() > reviewBy.getTime();
}

export interface AxeViolationSummary {
  id: string;
  description: string;
  nodeCount: number;
  targets?: string[];
}

interface AxeViolationLike {
  id: string;
  description: string;
  nodes?: unknown[];
}

export function summarizeAxeViolations(violations: AxeViolationLike[]): AxeViolationSummary[] {
  return violations
    .map((violation) => {
      const targets = violation.nodes?.flatMap((node) => {
        const target = (node as { target?: unknown }).target;
        return Array.isArray(target) ? target.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))) : [];
      });
      return {
        id: violation.id,
        description: violation.description,
        nodeCount: violation.nodes?.length ?? 0,
        ...(targets?.length ? { targets } : {}),
      };
    })
    .sort(compareViolationSummary);
}

export function findUnexpectedAxeViolations(
  actual: AxeViolationSummary[],
  knownViolations: KnownAxeViolation[],
  today: Date = new Date()
): AxeViolationSummary[] {
  const activeKnownViolations = knownViolations.filter((known) => !isKnownAxeViolationExpired(known, today));
  return actual.filter((violation) => {
    const knownViolation = activeKnownViolations.find(
      (known) => known.id === violation.id && known.description === violation.description
    );
    return (
      !knownViolation ||
      violation.nodeCount > knownViolation.maxNodes ||
      (knownViolation.targets &&
        (!violation.targets || violation.targets.some((target) => !knownViolation.targets?.includes(target))))
    );
  });
}

export async function auditKnownAxeViolations(page: Page, testInfo?: TestInfo): Promise<AxeViolationSummary[]> {
  const results = await runAxeAudit(page);
  await attachAccessibilityEvidence(page, testInfo, results, 'known-accessibility-baseline');

  return summarizeAxeViolations(results.violations);
}

function compareViolationSummary(left: AxeViolationSummary, right: AxeViolationSummary): number {
  return `${left.id}:${left.description}`.localeCompare(`${right.id}:${right.description}`);
}
