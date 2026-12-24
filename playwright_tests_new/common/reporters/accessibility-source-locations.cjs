/* global __dirname, module, require */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { outcome } = require('./presentation/accessibility.cjs');

const checkoutRoot = path.resolve(__dirname, '../../..');
const accessibilityRoot = 'playwright_tests_new/E2E/utils/accessibility/';
const headerFile = 'src/app/components/hmcts-global-header/hmcts-global-header.component.html';
const appComponentFile = 'src/app/containers/app/app.component.ts';
const titleFile = 'src/app/services/error-title/error-title.service.ts';
const actualsRoot = 'src/hearings/containers/hearing-actuals/';
const actualsTemplates = {
  'hearing actuals details': [
    'hearing-actuals-add-edit-summary/hearing-actuals-add-edit-summary.component.html',
    3,
    ['Hearing details', 'Hearing stage and result', 'Hearing date(s)'],
  ],
  'hearing actuals check answers': [
    'hearing-actuals-edit-summary/hearing-actuals-edit-summary.component.html',
    3,
    ['Check your answers', 'Hearing details', 'Hearing date(s)'],
  ],
  'hearing actuals stage and result': [
    'hearing-stage-result/hearing-stage-result.component.html',
    2,
    ['Hearing stage and result', 'Hearing result'],
  ],
};

// Resolve line numbers from the reference checkout, never from a rule name or a saved line number.
function analyseAccessibilitySources(entries, artifacts, sourceRoot = checkoutRoot) {
  const cache = new Map();
  function locate(file, needle, kind, reason, expectedMatches = 1) {
    if (!cache.has(file)) {
      let source;
      try {
        const full = path.resolve(sourceRoot, file);
        if (
          fs.lstatSync(full).isFile() &&
          !fs.lstatSync(full).isSymbolicLink() &&
          fs.realpathSync(full).startsWith(fs.realpathSync(sourceRoot) + path.sep)
        )
          source = fs.readFileSync(full, 'utf8');
      } catch {
        /* Missing reference source remains unresolved. */
      }
      cache.set(file, source);
    }
    const source = cache.get(file);
    if (source === undefined) return [];
    const lines = source.split(/\r?\n/);
    const matches = lines.flatMap((text, index) => (text.includes(needle) ? [{ text, index }] : []));
    if (matches.length !== expectedMatches) return [];
    const sourceSha256 = createHash('sha256').update(source).digest('hex');
    return matches.map(({ text, index }) => ({
      file,
      line: index + 1,
      kind,
      reason,
      excerpt: text.trim().slice(0, 240),
      sourceSha256,
    }));
  }
  const records = [];
  for (const entry of entries) {
    const artifact = artifacts.get(entry.jsonFileName);
    let native;
    try {
      if (artifact?.bytes) native = JSON.parse(artifact.bytes.toString('utf8'));
    } catch {
      /* Retain the evidence gap. */
    }
    const violations = Array.isArray(native?.violations) ? native.violations : [];
    let observedOrigin = null;
    try {
      const url = new URL(native?.url);
      if (['http:', 'https:'].includes(url.protocol)) observedOrigin = url.origin;
    } catch {
      /* No URL is inferred from the stage label. */
    }
    for (const rule of new Set(Array.isArray(entry.rules) ? entry.rules : [])) {
      if (entry.engine === 'summary' && !rule.startsWith('behavior:')) continue;
      const violation = violations.find((item) => item && (item.rule === rule || item.id === rule));
      const locations = [];
      const html = typeof violation?.html === 'string' ? violation.html : '';
      if (
        entry.engine === 'wave-like' &&
        rule === 'navigation-landmark-name' &&
        violation &&
        /^<nav\b[^>]*class="[^"]*hmcts-primary-navigation[^"]*transparent-background/.test(html) &&
        !/^<nav\b[^>]*aria-(?:label|labelledby)\s*=/.test(html) &&
        /<nav\b[^>]*aria-label="Primary navigation"/.test(html)
      ) {
        locations.push(
          ...locate(
            headerFile,
            '<nav *ngIf="showItems" class="hmcts-primary-navigation transparent-background">',
            'product-owner',
            'The recorded unnamed outer navigation wraps an already named navigation landmark. Inspect removing/replacing the redundant outer landmark rather than adding another label.'
          )
        );
      }
      if (
        entry.engine === 'wave-like' &&
        rule === 'document-title-h1' &&
        violation &&
        typeof native.pageSnapshot?.title === 'string' &&
        native.pageSnapshot.title.endsWith(' - HM Courts & Tribunals Service - GOV.UK')
      ) {
        locations.push(
          ...locate(
            titleFile,
            'this.titleService.setTitle(title);',
            'product-owner',
            'This is the shared browser-title writer. It combines the page h1 with the route title; this identifies ownership, not proof that one global edit fixes every heading mismatch.'
          )
        );
        if (entry.feature === 'access requests' && entry.pageState.startsWith('review access')) {
          locations.push(
            ...locate(
              'src/role-access/containers/specific-access/specific-access-home/specific-access-home.component.ts',
              'this.navigationCurrentState = specificAccessReviewStateData.state;',
              'product-owner',
              'The same-URL review wizard changes heading at this state subscription. Investigate a state-specific title update here.'
            )
          );
        }
        if (entry.feature === 'booking') {
          locations.push(
            ...locate(
              'src/booking/booking.routes.ts',
              "title: 'Booking',",
              'route-input',
              'This static route title is an input to the shared title writer; check it against the particular booking state.'
            )
          );
        }
      }
      if (entry.engine === 'wave-like' && rule === 'h1-count' && violation && entry.feature === 'hearing actuals') {
        const template = actualsTemplates[entry.pageState];
        const headings = Array.isArray(native.pageSnapshot?.headings)
          ? native.pageSnapshot.headings.filter((heading) => heading?.level === 1).map((heading) => heading.text)
          : [];
        if (template && JSON.stringify(headings) === JSON.stringify(template[2]))
          locations.push(
            ...locate(
              actualsRoot + template[0],
              '<h1',
              'product-owner',
              'These separate H1 declarations match the recorded hearing-actuals state. Choose the page heading and demote section headings; do not apply this fix to unrelated case/query headings.',
              template[1]
            )
          );
      }
      if (entry.engine === 'screen-reader' && rule === 'skip-link-target' && violation) {
        const noMain =
          violations.some(
            (item) => item?.rule === 'main-landmark' && item.message === 'Expected exactly one visible main landmark, found 0.'
          ) &&
          Array.isArray(native.snapshot?.landmarks) &&
          !native.snapshot.landmarks.some((item) => item?.role === 'main') &&
          /href="[^"]*#content"/.test(html);
        if (entry.feature === 'linked hearings' && noMain) {
          locations.push(
            ...locate(
              'src/hearings/containers/linked-hearings/linked-hearings.component.html',
              '<div class="govuk-width-container">',
              'product-owner',
              'This shared linked-hearings wrapper lacks the main#content target reported missing in these states. Keep templates that already provide a main landmark separate.'
            )
          );
        }
        if (
          entry.feature === 'hearing actuals' &&
          noMain &&
          ['hearing actuals details', 'hearing actuals check answers'].includes(entry.pageState)
        ) {
          const template = actualsTemplates[entry.pageState];
          locations.push(
            ...locate(
              actualsRoot + template[0],
              '<h1',
              'product-owner',
              'This particular template lacks the skip-link main target. The stage/result and other actuals templates already have main#content; do not add a main wrapper around all actuals pages.',
              template[1]
            )
          );
        }
        if (entry.pageState === 'idle sign out static/error page' && /undefined#content/.test(html)) {
          locations.push(
            ...locate(
              'src/app/containers/app-header-signed-out/app-header-signed-out.component.html',
              '<exui-header',
              'product-owner',
              'The signed-out header call omits currentUrl, producing the recorded undefined#content link. The signed-out body already provides main#content.'
            )
          );
        }
      }
      if (entry.engine === 'screen-reader' && rule === 'error-title-prefix' && violation && /govuk-error-summary/.test(html)) {
        const handlers = {
          'work access location validation': [
            'src/booking/containers/booking-location/booking-location.component.ts',
            'this.formError = !this.bookingProcess.location;',
          ],
          'work access date validation': [
            'src/booking/containers/booking-date/booking-date.component.ts',
            'public onSubmit(): void {',
          ],
          'solicitor raise query option validation': [
            'src/cases/containers/query-management-container/query-management-container.component.ts',
            'public validateQualifyingQuestion(): boolean {',
          ],
          'solicitor raise query details validation': [
            'src/cases/containers/query-management-container/query-management-container.component.ts',
            'public validateForm(): void {',
          ],
        };
        const handler = handlers[entry.pageState];
        if (handler)
          locations.push(
            ...locate(
              handler[0],
              handler[1],
              'product-owner',
              'This state-specific validation handler exposes the recorded error summary. Investigate updating and clearing the error title here, following the existing setErrorTitle pattern; do not apply it to unrelated toolkit validation.'
            )
          );
      }
      if (rule === 'behavior:320px reflow preserves usable main content') {
        const check = Array.isArray(native?.checks)
          ? native.checks.find((item) => item?.name === rule.slice('behavior:'.length) && item.status === 'failed')
          : undefined;
        const message = typeof check?.message === 'string' ? check.message : '';
        const stylesheet = 'src/app/containers/app/app.component.scss';
        const matchingHeader =
          native?.feature === entry.feature &&
          native?.pageState === entry.pageState &&
          /viewport=320px, document=1020px, main=/.test(message) &&
          /(?:overflowing elements: |, )header \[0, 1020\]/.test(message);
        const globalStyles =
          matchingHeader &&
          locate(appComponentFile, "styleUrls: ['./app.component.scss'],", 'product-owner', '').length === 1 &&
          locate(appComponentFile, 'encapsulation: ViewEncapsulation.None,', 'product-owner', '').length === 1;
        if (globalStyles) {
          const headerMinimum = locate(
            stylesheet,
            'min-width: 1020px;',
            'product-owner',
            'The recorded 320px check measures a 1020px header. This global header/footer minimum matches that width. Investigate responsive constraints here and the main-container minima below; verify computed styles before treating every reflow occurrence as one fix.'
          );
          locations.push(...headerMinimum);
          if (headerMinimum.length && /main=900\/960px/.test(message)) {
            for (const selector of ['body .govuk-width-container {', '#content {']) {
              locations.push(
                ...locate(
                  stylesheet,
                  selector,
                  'product-owner',
                  'This global main-container rule also imposes a 900px minimum, matching the recorded main width. Changing the header alone leaves these constraints; check responsive breakpoints and retest the affected states.'
                )
              );
            }
          }
        }
        locations.push(
          ...locate(
            accessibilityRoot + 'accessibilityAssertions.ts',
            'export async function expectNarrowViewportReflow(',
            'check-implementation',
            'This is the exact reflow check, not a product fix. Use the page-summary JSON viewport and overflowing-element diagnostics to verify the cause. If diagnostics are unavailable, reproduce this state and preserve the failing-width evidence before changing layout.'
          )
        );
      } else if (entry.engine === 'wave-like' || entry.engine === 'screen-reader') {
        const file = entry.engine === 'wave-like' ? 'waveLikeAccessibility.ts' : 'screenReaderLikeAccessibility.ts';
        const reason =
          'The local heuristic emits this signal here. Use it to verify the rule and its exceptions; it is not a product fix location.';
        const emission = locate(accessibilityRoot + file, `rule: '${rule}'`, 'check-implementation', reason);
        locations.push(
          ...(emission.length ? emission : locate(accessibilityRoot + file, `'${rule}',`, 'check-implementation', reason))
        );
      }
      if (!locations.some((location) => location.kind === 'check-implementation')) {
        locations.push(
          ...locate(
            accessibilityRoot + 'accessibilityAudit.ts',
            'export async function auditAccessibilityPage(',
            'check-implementation',
            'Scanner orchestration is implemented here. This is a verification entry point, not evidence that the application defect is in this file.'
          )
        );
      }
      records.push({
        observedOrigin,
        outcome: outcome(entry),
        engine: entry.engine,
        rule,
        evidenceFile: entry.jsonFileName || null,
        evidenceSha256: artifact?.sha256 || null,
        nativeEvidenceAvailable: Boolean(native),
        locations,
      });
    }
  }
  let referenceRevision = null;
  try {
    referenceRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: sourceRoot,
      timeout: 1000,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    /* Keep unknown identity explicit. */
  }
  return {
    referenceRevision,
    originalApplicationRevision: null,
    scope:
      'Current reference-checkout source ownership matched to retained evidence. This does not establish the historical deployed revision or prove one shared fix for a problem family.',
    records,
  };
}

module.exports = { analyseAccessibilitySources };
