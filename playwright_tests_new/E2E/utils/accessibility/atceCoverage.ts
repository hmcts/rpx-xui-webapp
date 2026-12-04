import type { TestInfo } from '@playwright/test';

type ScannerResult = {
  engine: string;
  status: string;
  rules: string[];
  reviewRules?: string[];
};

type Result = 'passed' | 'failed' | 'blocked' | 'needs-manual';
type NamedCheck = { name: string; status: Result; rules?: string[] };
type CriterionCheck = NamedCheck & { criterion: number };

const manualChecks = [
  'Run the official WAVE tool on this state.',
  'Where a date-of-birth field exists, verify its day, month and year hints, correction and review with representative data.',
  'Verify error recovery and review where the journey accepts corrections.',
  'Verify label and hint wording, logical grouping and appropriate autocomplete for applicable fields.',
  'Verify heading hierarchy also makes sense visually.',
  'Check image backgrounds, interactive boundaries and focus colours where contrast cannot be calculated reliably.',
  'Verify landmark names describe their purpose and focus continues in the expected order.',
  'If this state has a drag action, verify keyboard and single-pointer alternatives reach the same result.',
  'Verify link purpose in context, visible disclosure of new windows and voice control.',
  'Where status changes without navigation, trigger the change and verify the actual screen-reader announcement.',
  'Check interactive states and any remaining visual cues in forced colours.',
  'Check the language of mixed-language content and listen to pronunciation where applicable.',
  'Check real browser zoom and mobile text enlargement on a supported device.',
  'Verify official WAVE structure and content results, including image alternative text in context.',
  'Verify reverse order, radio keys, modal focus, Escape and focus return where those widgets exist.',
  'Compare the identifying titles across distinct routes and verify the validation prefix where applicable.',
];

const scannerChecks = [
  [3, 'wave-like', 'Error-summary link target scan', /error-summary-target/],
  [
    4,
    'axe',
    'Form control and group semantics scan',
    /^(label|select-name|input-button-name|autocomplete-valid|aria-input-field-name|aria-required-attr)$/,
  ],
  [5, 'wave-like', 'Heading structure scan', /heading|h1/],
  [6, 'axe', 'Text contrast scan', /^color-contrast/],
  [7, 'wave-like', 'Landmark structure scan', /landmark|skip-link/],
  [9, 'wave-like', 'Link purpose and new window scan', /link-purpose|link-new-context-warning/],
  [9, 'axe', 'Link accessible-name scan', /^link-name$/],
  [10, 'screen-reader', 'Live-region semantic scan', /live-region|status-region/],
  [11, 'non-colour-cues', 'Text and other non-colour cues', /./],
  [12, 'axe', 'Page and part language scan', /html-has-lang|html-lang-valid|valid-lang|html-xml-lang-mismatch/],
  [14, 'wave-like', 'Local structural and content scan', /./],
  [16, 'wave-like', 'Document title and visible H1 scan', /document-title|error-title-prefix/],
] as const;

export function buildAtceCoverage(scanners: ScannerResult[], recordedChecks: CriterionCheck[]) {
  const checks = [...recordedChecks];
  for (const [criterion, engine, name, matches] of scannerChecks) {
    if (engine === 'non-colour-cues' && !scanners.some((scanner) => scanner.engine === engine)) continue;
    const scanner = scanners.find((result) => result.engine === engine);
    const rules = scanner?.rules.filter((rule) => matches.test(rule)) ?? [];
    const reviewRules = scanner?.reviewRules?.filter((rule) => matches.test(rule)) ?? [];
    const status =
      !scanner || scanner.status === 'error'
        ? 'blocked'
        : rules.length
          ? 'failed'
          : reviewRules.length
            ? 'needs-manual'
            : 'passed';
    checks.push({ criterion, name, status, rules: [...rules, ...reviewRules] });
  }

  return manualChecks.map((manual, index) => {
    const key = index + 1;
    const evidence =
      key === 2
        ? checks.map((check) => ({ ...check, name: `ATCE-${check.criterion} ${check.name}` }))
        : checks.filter((check) => check.criterion === key);
    const status: Result = evidence.some((check) => check.status === 'failed')
      ? 'failed'
      : evidence.some((check) => check.status === 'blocked')
        ? 'blocked'
        : !evidence.length || evidence.some((check) => check.status === 'needs-manual')
          ? 'needs-manual'
          : 'passed';
    return {
      criterion: `ATCE-${key}`,
      status,
      checks: evidence.map(({ name, status: result, rules }) => ({ name, status: result, rules })),
      manual: [manual],
    };
  });
}

export async function attachAtceCoverage(
  testInfo: TestInfo,
  screen: string,
  scanners: ScannerResult[],
  checks: CriterionCheck[] = []
): Promise<void> {
  await testInfo.attach('atce-screen-coverage.json', {
    contentType: 'application/json',
    body: JSON.stringify({
      screen,
      scanners: scanners.map(({ engine, status }) => ({ engine, status })),
      cases: buildAtceCoverage(scanners, checks),
    }),
  });
}
