import { isKnownAxeViolationExpired } from './axeKnownViolations';

// Known findings are reviewed by this date; after it they fail again until fixed or re-justified.
export const KNOWN_FINDING_REVIEW_BY = '2027-03-31';

/** Engines without their own known-violation list. Axe keeps `KnownAxeViolation`, which matches on axe's own fields. */
export type KnownFindingEngine = 'wave-like' | 'behaviour-check';

export interface KnownAccessibilityFinding {
  engine: KnownFindingEngine;
  rule: string;
  /** Limits the entry to findings whose captured HTML matches. Omit only when the rule is known on every target. */
  htmlPattern?: RegExp;
  /** Why the finding is tolerated and where the fix is tracked. */
  reason: string;
  /** ISO date (YYYY-MM-DD). After it, or if it cannot be read, the entry stops tolerating the finding. */
  reviewBy: string;
}

export function findKnownAccessibilityFinding(
  engine: KnownFindingEngine,
  finding: { rule: string; html?: string },
  knownFindings: KnownAccessibilityFinding[],
  today: Date = new Date()
): KnownAccessibilityFinding | undefined {
  return knownFindings.find(
    (known) =>
      known.engine === engine &&
      known.rule === finding.rule &&
      !isKnownAxeViolationExpired(known, today) &&
      (!known.htmlPattern || (finding.html !== undefined && known.htmlPattern.test(finding.html)))
  );
}

const CCD_TOOLKIT_ERROR_MESSAGE_REASON =
  'ccd-case-ui-toolkit renders field error messages without an id or aria-describedby, so ExUI cannot associate them; to be fixed in the toolkit';

/** The toolkit's field error: a span whose class is exactly "error-message" and which has no id. */
const CCD_TOOLKIT_ERROR_MESSAGE_HTML = /^<span(?![^>]*\sid=)[^>]*\sclass="error-message"[^>]*>/;

export const DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS: KnownAccessibilityFinding[] = [
  {
    engine: 'wave-like',
    rule: 'error-message-not-associated',
    htmlPattern: CCD_TOOLKIT_ERROR_MESSAGE_HTML,
    reason: CCD_TOOLKIT_ERROR_MESSAGE_REASON,
    reviewBy: KNOWN_FINDING_REVIEW_BY,
  },
  {
    engine: 'behaviour-check',
    rule: 'error-description-not-associated',
    htmlPattern: CCD_TOOLKIT_ERROR_MESSAGE_HTML,
    reason: CCD_TOOLKIT_ERROR_MESSAGE_REASON,
    reviewBy: KNOWN_FINDING_REVIEW_BY,
  },
];
