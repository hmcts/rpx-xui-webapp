import { expect, test } from '@playwright/test';
import { summariseLoginAudit } from '../../E2E/utils/accessibility/loginAccessibilityEvidence';

test('login evidence contains rule counts but excludes credential-bearing DOM and OAuth URLs', { tag: '@svc-internal' }, () => {
  const summary = summariseLoginAudit([
    { id: 'label', impact: 'critical', nodes: [{ html: '<input value="private@example.test">', target: ['#secret'] }] },
  ]);
  expect(summary).toEqual([{ rule: 'label', impact: 'critical', count: 1 }]);
  expect(JSON.stringify(summary)).not.toContain('private@example.test');
});

test('login blocked receipt publishes context without screenshot or raw failure data', { tag: '@svc-internal' }, async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { publishLoginAccessibilityEvidence } = await import('../../E2E/utils/accessibility/loginAccessibilityEvidence');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-login-'));
  const previous = process.env.PW_A11Y_EVIDENCE_DIR;
  process.env.PW_A11Y_EVIDENCE_DIR = directory;
  try {
    await publishLoginAccessibilityEvidence(
      { title: 'Login', attach: async () => undefined } as never,
      'credential-configuration',
      'blocked'
    );
    const [entry] = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
    expect(entry).toMatchObject({
      status: 'blocked',
      screenshotFileName: '',
      context: {
        scenarioId: 'login-credential-configuration',
        persona: 'COURT_ADMIN',
        authentication: 'real-interactive',
        dataMode: 'live',
      },
    });
  } finally {
    if (previous === undefined) delete process.env.PW_A11Y_EVIDENCE_DIR;
    else process.env.PW_A11Y_EVIDENCE_DIR = previous;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test(
  'login axe evidence records the engine that completed and page-level findings the baseline compares',
  { tag: '@svc-internal' },
  async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { publishLoginAccessibilityEvidence } = await import('../../E2E/utils/accessibility/loginAccessibilityEvidence');
    const { collectUncoveredScopes, buildBaseline } = await import('../../E2E/utils/accessibility/accessibilityFindingsBaseline');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-login-'));
    const previous = { dir: process.env.PW_A11Y_EVIDENCE_DIR, baseline: process.env.PW_A11Y_BASELINE_FILE };
    process.env.PW_A11Y_EVIDENCE_DIR = directory;
    process.env.PW_A11Y_BASELINE_FILE = path.join(directory, 'none.json');
    const testInfo = { title: 'Login', testId: 'login', attach: async () => undefined } as never;
    try {
      await publishLoginAccessibilityEvidence(testInfo, 'idam-entry', 'issues-found', [
        { rule: 'label', impact: 'critical', count: 2 },
      ]);
      await publishLoginAccessibilityEvidence(testInfo, 'idam-password', 'error');
      await publishLoginAccessibilityEvidence(testInfo, 'authenticated-handoff', 'passed');
      const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
      const byStage = Object.fromEntries(manifest.map((entry: { pageState: string }) => [entry.pageState, entry]));
      expect(byStage['idam-entry']).toMatchObject({
        engine: 'axe',
        engines: ['axe'],
        findings: [{ rule: 'label', targets: [], occurrences: 2 }],
      });
      expect(byStage['idam-password']).toMatchObject({ engine: 'axe', engines: [] });
      expect(byStage['authenticated-handoff']).toMatchObject({ engine: 'summary', engines: [] });
      expect(JSON.stringify(manifest)).not.toContain('#secret');

      expect(collectUncoveredScopes(manifest)).toEqual([]);
      const baseline = buildBaseline(manifest);
      expect(baseline.findings.map((finding) => [finding.rule, finding.where, finding.occurrences])).toEqual([
        ['label', '(page)', 2],
      ]);
      expect(Object.entries(baseline.scopes).filter(([, engines]) => engines.includes('axe'))).toHaveLength(1);
    } finally {
      if (previous.dir === undefined) delete process.env.PW_A11Y_EVIDENCE_DIR;
      else process.env.PW_A11Y_EVIDENCE_DIR = previous.dir;
      if (previous.baseline === undefined) delete process.env.PW_A11Y_BASELINE_FILE;
      else process.env.PW_A11Y_BASELINE_FILE = previous.baseline;
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
);
