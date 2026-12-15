import type { TestInfo } from '@playwright/test';
import { allowsRawAccessibilityEvidence, escapeHtml, publishAccessibilityEvidence } from './accessibilityEvidencePublisher';

type InteractionFinding = { rule: string; message: string; selector?: string; html?: string };

const ENGINE_DESCRIPTIONS = {
  keyboard:
    'Focus was moved with real Tab and Enter key presses. Each stop is checked for visible focus and whether other content covers it; the controls Tab never reached are listed, and the skip link is activated.',
  reflow:
    'The viewport was resized to 640 CSS px (200% zoom of a 1280 px screen) and 320 CSS px (400% zoom). At 640 px, text sizes and controls are compared with the default layout (1.4.4 resize text); a control shown only after one menu toggle is a review item. Elements that make the page scroll sideways are listed (partial 1.4.10 reflow coverage at 320 px); data tables, media and preformatted text are exempt.',
  'visual-states':
    'Focus was moved with Tab while forced colours (Windows High Contrast) were emulated, and the pointer was moved over links and buttons. Focus that disappears with forced colours and text contrast that drops while hovered are listed; links and buttons the hover scan could not reach or measure are listed for review.',
} as const;

export async function attachInteractionEvidence(
  testInfo: TestInfo,
  options: {
    engine: keyof typeof ENGINE_DESCRIPTIONS;
    attachmentPrefix: string;
    feature: string;
    pageState: string;
    url: string;
    findings: InteractionFinding[];
    details: unknown;
    /** Findings with these rules are review items: published as needs-review, not as issues. */
    reviewRules?: ReadonlySet<string>;
  }
): Promise<void> {
  const reviewRules = options.reviewRules ?? new Set<string>();
  const issues = options.findings.filter((finding) => !reviewRules.has(finding.rule));
  const reviews = options.findings.filter((finding) => reviewRules.has(finding.rule));
  const raw = allowsRawAccessibilityEvidence(testInfo);
  const findings: InteractionFinding[] = raw
    ? options.findings
    : options.findings.map(({ rule }) => ({ rule, message: 'Finding details withheld for this data mode.' }));
  const url = raw ? options.url : '';
  const details = raw ? options.details : undefined;
  const json = { url, findingCount: findings.length, findings, details };
  const html = buildInteractionEvidenceHtml(options.engine, url, findings, details);

  await testInfo.attach(`${options.attachmentPrefix}.json`, {
    body: JSON.stringify(json, null, 2),
    contentType: 'application/json',
  });
  await testInfo.attach(`${options.attachmentPrefix}.html`, { body: html, contentType: 'text/html' });
  await publishAccessibilityEvidence(testInfo, {
    attachmentPrefix: options.attachmentPrefix,
    entry: {
      engine: options.engine,
      feature: options.feature,
      pageState: options.pageState,
      status: issues.length > 0 ? 'issues-found' : reviews.length > 0 ? 'needs-review' : 'passed',
      violationCount: issues.length,
      reviewCount: reviews.length,
      reviewRules: Array.from(new Set(reviews.map((finding) => finding.rule))),
      rules: Array.from(new Set(issues.map((finding) => finding.rule))),
      targets: raw ? issues.map((finding) => finding.selector ?? options.url) : [],
      // Page-level findings (no selector) are kept with no targets so the baseline can still track them.
      findings: findings.map((finding, index) => ({
        rule: finding.rule,
        targets: finding.selector ? [finding.selector] : [],
        summary: finding.message,
        anchor: `finding-${index + 1}`,
        ...(reviewRules.has(finding.rule) ? { review: true } : {}),
      })),
      url,
    },
    html,
    json,
  });
}

function buildInteractionEvidenceHtml(
  engine: keyof typeof ENGINE_DESCRIPTIONS,
  url: string,
  findings: InteractionFinding[],
  details: unknown
): string {
  const cards = findings
    .map(
      (finding, index) => `
        <section class="issue" id="finding-${index + 1}">
          <h2>${index + 1}. ${escapeHtml(finding.rule)}</h2>
          <p>${escapeHtml(finding.message)}</p>
          <p><strong>Selector:</strong> <code>${escapeHtml(finding.selector ?? 'page')}</code></p>
          ${finding.html ? `<details><summary>Captured DOM excerpt</summary><pre>${escapeHtml(finding.html)}</pre></details>` : ''}
        </section>
      `
    )
    .join('');
  return `<!doctype html><html lang="en">
    <head>
      <meta charset="utf-8">
      <title>${escapeHtml(engine)} accessibility evidence</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 24px; color: #0b0c0c; }
        .issue { border-left: 6px solid #d4351c; padding: 8px 16px; margin-bottom: 16px; background: #f3f2f1; }
        .pass { border-left: 6px solid #00703c; padding: 8px 16px; background: #f3f2f1; }
        pre, code { white-space: pre-wrap; }
      </style>
    </head>
    <body>
      <h1>${escapeHtml(engine)} accessibility evidence</h1>
      <p><strong>URL:</strong> <code>${escapeHtml(url)}</code></p>
      <p>${escapeHtml(ENGINE_DESCRIPTIONS[engine])}</p>
      ${cards || `<section class="pass"><h2>No ${escapeHtml(engine)} issues found</h2></section>`}
      <h2>Recorded data</h2>
      <pre>${escapeHtml(JSON.stringify(details ?? {}, null, 2))}</pre>
    </body>
  </html>`;
}
