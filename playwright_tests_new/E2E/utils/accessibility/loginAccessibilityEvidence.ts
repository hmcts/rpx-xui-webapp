import type { TestInfo } from '@playwright/test';
import { escapeHtml, publishAccessibilityEvidence } from './accessibilityEvidencePublisher';

import { summariseLoginAudit } from '../test-setup/realLoginAccessibility.cjs';
export { summariseLoginAudit };

// IDAM pages can contain OAuth parameters and entered credentials. Publish rule counts only.
export async function publishLoginAccessibilityEvidence(
  testInfo: TestInfo,
  stage: string,
  status: 'passed' | 'issues-found' | 'error' | 'blocked',
  rules: ReturnType<typeof summariseLoginAudit> = []
): Promise<void> {
  const context = { scenarioId: `login-${stage}`, authentication: 'real-interactive', dataMode: 'live', persona: 'COURT_ADMIN' };
  const receipt = { stage, status, rules, context };
  const axeStage = stage.startsWith('idam-');
  // These entries have no summary, so each records its own coverage: axe completed only when it produced a result.
  const engines = axeStage && (status === 'passed' || status === 'issues-found') ? ['axe'] : [];
  await publishAccessibilityEvidence(testInfo, {
    attachmentPrefix: `login-${stage}`,
    entry: {
      context,
      engine: axeStage ? 'axe' : 'summary',
      feature: 'Authentication',
      pageState: stage,
      status,
      violationCount: rules.reduce((count, rule) => count + rule.count, 0),
      rules: rules.map(({ rule }) => rule),
      targets: [],
      engines,
      // Page-level findings (rule only, no selector or DOM) so the baseline can compare login screens too.
      ...(axeStage ? { findings: rules.map(({ rule, count }) => ({ rule, targets: [], occurrences: count })) } : {}),
      summary: 'Real interactive login; sanitized evidence, no DOM, URL, screenshot or credentials retained.',
    },
    json: receipt,
    html: `<h1>Login accessibility: ${escapeHtml(stage)}</h1><pre>${escapeHtml(JSON.stringify(receipt, null, 2))}</pre>`,
  });
  await testInfo.attach(`login-${stage}.json`, { body: JSON.stringify(receipt), contentType: 'application/json' });
}
