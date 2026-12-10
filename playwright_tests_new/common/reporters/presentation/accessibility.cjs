const fs = require('node:fs');
const path = require('node:path');
const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sources = {
  summary: ['Journey summary', 'Combined scanner outcomes, reachability and explicit interaction checks.'],
  axe: ['axe-core', 'Automated rules. Review incomplete results in the attached evidence.'],
  'wave-like': ['WAVE-like heuristics', 'Local DOM checks; not the WebAIM WAVE service.'],
  'screen-reader': ['Screen-reader heuristics', 'Local DOM checks; no NVDA, JAWS or VoiceOver session is executed.'],
  lighthouse: ['Lighthouse', 'Automated audit and configured threshold; not a conformance score.'],
};
const contextKey = (entry) =>
  JSON.stringify([
    entry.testTitle,
    entry.feature,
    entry.pageState,
    Object.entries(entry.context ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ]);
function outcome(entry) {
  if (entry.rules.includes('lighthouse-report-missing')) return 'unavailable';
  if (['blocked', 'unreachable'].includes(entry.status)) return 'blocked';
  if (entry.status === 'error' || entry.rules.some((rule) => rule.endsWith(':engine-execution'))) return 'error';
  if (entry.status === 'known-findings') return 'known-findings';
  if (entry.violationCount > 0 || entry.status === 'issues-found') return 'issues-found';
  if (entry.reviewCount > 0 || entry.reviewRules?.length) return 'needs-review';
  return entry.status || 'unavailable';
}
const outcomes = {
  'issues-found': 'Findings reported',
  'known-findings': 'Known findings',
  blocked: 'Blocked check',
  error: 'Scanner error',
  passed: 'Passed recorded checks',
  'needs-review': 'Needs investigation',
  unavailable: 'Outcome unavailable',
};
function injectAccessibilityWorkspace(root, entries, _issueSummary, developerHints) {
  root.querySelectorAll('#TabAccessibility, #a11y-workspace-tab, #a11y-workspace-script').forEach((node) => node.remove());
  if (!entries.length) return;
  const label = (entry) => sources[entry.engine]?.[0] ?? entry.engine;
  const safeLink = (file, title) =>
    file && !/[\\/]/.test(file) && file !== '.' && file !== '..'
      ? `<a href="./accessibility-evidence/${encodeURIComponent(file)}" target="_blank" rel="noopener noreferrer">${escape(title)} ↗</a>`
      : '';
  const statusLabel = (entry) => outcomes[outcome(entry)] || outcome(entry);
  const details = (entry) => {
    const finding =
      entry.rules.length === 1 && !entry.reviewCount && !entry.reviewRules?.length
        ? entry.findings?.find((item) => item.rule === entry.rules[0])
        : undefined;
    const targets = finding?.targets?.length ? finding.targets : entry.targets;
    const evidenceLink = safeLink(entry.htmlFileName, 'Read evidence');
    const linkedEvidence = finding?.anchor
      ? evidenceLink.replace('" target=', `#${escape(finding.anchor)}" target=`)
      : evidenceLink;
    return `<details class="a11y-evidence-card" data-source="${escape(entry.engine)}" data-status="${escape(outcome(entry))}" data-needs-review="${Boolean(entry.reviewRules?.length || entry.reviewCount > 0)}">
    <summary><strong>${escape(entry.pageState || entry.testTitle)}</strong> <span class="a11y-status">${escape(statusLabel(entry))}</span></summary>
    <p>${escape(entry.testTitle)} · ${escape(entry.feature)}</p>
    <p class="a11y-context">${escape(
      Object.entries(entry.context ?? {})
        .map(([key, value]) => `${key}: ${value}`)
        .join(' · ')
    )}</p>
    <p>${escape(entry.summary || `${entry.violationCount} reported findings`)}</p>
    ${entry.reviewCount > 0 ? `<p><strong>${entry.reviewCount} node result(s) need investigation.</strong> These are not confirmed violations. Rules: ${(entry.reviewRules || []).map(escape).join(', ')}. Open the evidence for the scanner's uncertainty and verification steps.</p>` : ''}
    <p><strong>Source:</strong> ${escape(label(entry))} · ${entry.rules.map(escape).join(' · ') || 'No rule identifiers recorded'}</p>
    ${developerHints([{ ...entry, targets: finding?.targets ?? entry.targets }], { sourceHintsOnly: true })
      .filter((hint) => /^(Source starting point|Start near):/.test(hint))
      .map(
        (hint) =>
          `<p class="a11y-occurrence-guidance"><strong>Suggested starting point:</strong> ${escape(hint.replace(/^(Source starting point|Start near):\s*/, ''))}</p>`
      )
      .join('')}
    ${targets.length ? `<p><strong>${finding ? 'DOM targets for this rule:' : 'DOM targets (for this evidence record):'}</strong></p><ul>${targets.map((target) => `<li><code>${escape(target)}</code></li>`).join('')}</ul>` : ''}
    <div class="a11y-links">${linkedEvidence}${safeLink(entry.screenshotFileName, 'Screenshot')}</div>
    <details><summary>Technical evidence</summary><div class="a11y-links">${safeLink(entry.jsonFileName, 'JSON')}${safeLink(entry.reportFileName, 'Native report')}</div></details>
  </details>`;
  };
  const groups = new Map();
  const groupedEntries = entries.flatMap((entry) => [
    ...(outcome(entry) === 'needs-review' ? [] : [entry]),
    ...(entry.reviewRules?.length || outcome(entry) === 'needs-review'
      ? [{ ...entry, status: 'needs-review', violationCount: 0, rules: entry.reviewRules || [] }]
      : []),
  ]);
  for (const entry of groupedEntries) {
    if (!['issues-found', 'known-findings', 'blocked', 'error', 'needs-review'].includes(outcome(entry))) continue;
    let rules = entry.rules;
    if (entry.engine === 'summary')
      rules = rules.filter(
        (rule) =>
          !groupedEntries.some(
            (detail) =>
              detail.engine !== 'summary' &&
              contextKey(detail) === contextKey(entry) &&
              (outcome(detail) === 'needs-review') === (outcome(entry) === 'needs-review') &&
              detail.rules.some((detailRule) => rule === `${detail.engine}:${detailRule}` || rule === detailRule)
          )
      );
    if (!rules.length && entry.rules.length) continue;
    for (const rule of new Set(rules.length ? rules : ['Unclassified finding'])) {
      const finding = entry.findings?.find((item) => item.rule === rule);
      const targets = finding?.targets?.length
        ? finding.targets
        : entry.rules.length === 1 && !entry.reviewCount && !entry.reviewRules?.length
          ? entry.targets
          : [];
      // Matching selectors are candidates for a shared fix, not proof of a common source owner.
      const identity = targets?.length ? [...new Set(targets)].sort() : ['unmapped', contextKey(entry)];
      const key = JSON.stringify([entry.engine, rule, outcome(entry), entry.feature, identity]);
      if (!groups.has(key)) groups.set(key, { rule, entries: [], status: outcome(entry) });
      groups.get(key).entries.push(entry);
    }
  }
  const families = new Map();
  [...groups.values()]
    .sort(
      (a, b) => new Set(b.entries.map(contextKey)).size - new Set(a.entries.map(contextKey)).size || a.rule.localeCompare(b.rule)
    )
    .forEach((group) => {
      const count = new Set(group.entries.map(contextKey)).size;
      // Targets belong to the full record, not necessarily this individual rule.
      const hints = developerHints(
        group.entries.map((entry) => ({ ...entry, rules: [group.rule], targets: [] })),
        { includeSourceHints: false }
      );
      const sourceHints = [...new Set(developerHints(group.entries, { sourceHintsOnly: true }))].filter((hint) =>
        hint.startsWith('Source starting point:')
      );
      const fixLocation = sourceHints.length
        ? `<p>Candidate source locations — verify ownership before changing a shared component:</p><ul>${sourceHints.map((hint) => `<li>${escape(hint)}</li>`).join('')}</ul>`
        : '<p>Source location not established. Inspect the linked DOM evidence and trace the owning component or configuration before choosing a fix.</p>';
      const familyKey = JSON.stringify([group.entries[0].engine, group.rule, group.status]);
      if (!families.has(familyKey))
        families.set(familyKey, {
          rule: group.rule,
          engine: group.entries[0].engine,
          status: group.status,
          contexts: new Set(),
          rows: [],
        });
      const family = families.get(familyKey);
      group.entries.forEach((entry) => family.contexts.add(contextKey(entry)));
      const row = `<details class="a11y-issue-group" data-source="${escape(group.entries[0].engine)}" data-count="${count}" data-status="${escape(group.status)}">
      <summary><strong>${escape(group.rule)}</strong><span>${count} affected context${count === 1 ? '' : 's'}</span><span>${escape(label(group.entries[0]))}</span><span class="a11y-status">${escape(outcomes[group.status])}</span></summary>
      <div class="a11y-group-body"><div class="a11y-fix-guidance"><h3>What to investigate</h3><ul>${hints.map((hint) => `<li>${escape(hint)}</li>`).join('')}</ul></div>
      <div class="a11y-unmapped-location"><h3>Where to fix</h3>${fixLocation}<p>These occurrences are a candidate shared problem. Matching rules and DOM targets do not prove a single root cause. Confirm ownership and split different causes before fixing.</p></div><h3>Affected pages and states</h3>${group.entries.map((entry) => details({ ...entry, rules: [group.rule] })).join('')}</div></details>`;
      family.rows.push(row);
    });
  const familyRows = [...families.values()]
    .sort((a, b) => b.contexts.size - a.contexts.size || a.rule.localeCompare(b.rule))
    .map(
      (family) =>
        `<details class="a11y-problem-family"><summary><strong>${escape(family.rule.replace(/^behavior:/, '').replace(/-/g, ' '))}</strong> · ${family.contexts.size} affected contexts · ${escape(sources[family.engine]?.[0] ?? family.engine)} · ${escape(outcomes[family.status])}</summary><p>${family.rows.length} separate target group(s). This is a problem family, not a verified shared root cause. Inspect each target and ownership before combining fixes.</p>${family.rows.join('')}</details>`
    )
    .join('');
  const options = (values) => values.map(([value, text]) => `<option value="${escape(value)}">${escape(text)}</option>`).join('');
  const sourceRows = Object.entries(sources)
    .map(
      ([engine, [name, description]]) =>
        `<li><strong>${escape(name)}</strong><span>${entries.filter((entry) => entry.engine === engine).length} evidence records</span><p>${escape(description)}</p></li>`
    )
    .join('');
  const blocked = entries.filter((entry) => ['blocked', 'error', 'unavailable'].includes(outcome(entry))).length;
  root
    .querySelector('.tab')
    ?.insertAdjacentHTML(
      'beforeend',
      '<button id="a11y-workspace-tab" class="main-tablinks" onclick="openMainTab(event, \'TabAccessibility\')">Accessibility</button>'
    );
  root.querySelector('body')?.insertAdjacentHTML(
    'beforeend',
    `<div id="TabAccessibility" class="main-tabcontent" style="display:none"><main class="a11y-workspace">
    <header class="a11y-intro"><p class="a11y-eyebrow">ACCESSIBILITY · DEVELOPER WORKSPACE</p><h1>Accessibility problems and fix locations</h1><p>Start with a candidate problem and where to investigate its fix. Expand it to see every affected screen and its evidence.</p>
    <nav aria-label="Accessibility sections"><a href="#a11y-patterns">Issues</a><a href="#a11y-evidence">All evidence</a><a href="#a11y-sources">Tools and guidance</a></nav></header>
    <div class="a11y-metrics"><div><strong>${families.size}</strong>Problem families</div><div><strong>${new Set(entries.map(contextKey)).size}</strong>Recorded journey contexts</div><div><strong>${blocked}</strong>Blocked, error or unavailable records</div></div>
    <p class="a11y-note">Failed tests count executions, not distinct accessibility defects. Problems repeat across screens. Candidate groups keep different tools, rules, outcomes, features and DOM targets separate; unmapped occurrences remain separate. Cross-tool duplicates require source verification. Blocked checks and scanner errors are evidence gaps, not product defects. Missing evidence is not a pass. Test execution results remain in Dashboard and Tests.</p>
    <div class="a11y-controls"><label>Search journeys, rules or personas<input id="a11y-search" type="search" placeholder="Try: heading, cy, solicitor"></label><label>Source<select aria-label="Source" id="a11y-source"><option value="">All sources</option>${options([...new Set(entries.map((e) => e.engine))].map((engine) => [engine, sources[engine]?.[0] ?? engine]))}</select></label><label>Outcome<select aria-label="Outcome" id="a11y-status"><option value="">All outcomes</option>${options([...new Set([...entries, ...groupedEntries].map(outcome))].map((status) => [status, outcomes[status] || status]))}</select></label><button type="button" id="a11y-clear">Clear filters</button></div>
    <p id="a11y-results" role="status"></p>
    <section id="a11y-patterns"><h2>Issues to investigate</h2><p>Most affected contexts first. Expand a rule for guidance and page evidence. Matching summary rules are omitted here only when detailed findings exist for the same context.</p>${familyRows}<p id="a11y-empty" hidden>No matching issue groups. Check all evidence for passed checks, unavailable outcomes and missing coverage.</p></section>
    <section id="a11y-evidence"><h2>All evidence</h2><details id="a11y-all-records"><summary>Browse all ${entries.length} records, including summaries and coverage gaps</summary><p>Summary records can repeat scanner findings. Counts cover recorded contexts only, not every webapp route.</p>${entries.map(details).join('')}</details></section>
    <section id="a11y-sources"><h2>Tools and guidance</h2><details><summary>Tool coverage and limitations</summary><ul class="a11y-source-grid">${sourceRows}</ul><p>Automated and heuristic checks cannot establish full accessibility or replace assistive-technology testing.</p>
    <p>The automated rule selection includes WCAG 2.0, 2.1 and 2.2 levels A and AA. GOV.UK's current minimum is WCAG 2.2 AA. Rule selection is not proof that every criterion or journey has been tested.</p>
    <p>Heading conventions and DOM inventories are investigation aids. WCAG 2.2 removed Parsing (4.1.1); investigate duplicate IDs when they break labels, descriptions or navigation, rather than treating them as a standalone Parsing failure.</p>
    <p><a href="https://www.gov.uk/service-manual/helping-people-to-use-your-service/testing-for-accessibility" target="_blank" rel="noopener noreferrer">GOV.UK accessibility testing</a> · <a href="https://www.w3.org/WAI/standards-guidelines/wcag/faq/#parsing411" target="_blank" rel="noopener noreferrer">W3C guidance on Parsing</a></p></details>
    <details><summary>What still needs checking in this journey?</summary><p>Check the page summary for the interaction checks actually executed. The following are verification prompts, not recorded passes or a manual-review tracking form.</p><ul>
    <li><strong>Keyboard and focus:</strong> complete the journey with Tab, Shift+Tab, Enter and Space; check error links, dialog entry/exit, and focus after navigation. Confirm sticky content does not hide the focused control.</li>
    <li><strong>Layout:</strong> check text at 200% resizing, reflow at a 320 CSS-pixel viewport, and text-spacing overrides. Inspect content loss and overlapping controls; a narrow viewport alone does not prove zoom behaviour.</li>
    <li><strong>Authentication and input:</strong> check password-manager/paste support, whether repeated information must be entered again, and a single-pointer alternative to dragging where those interactions exist.</li>
    <li><strong>Meaning and announcements:</strong> use assistive technology to check labels, errors, status updates, image descriptions and table context in English and Welsh. DOM presence alone does not prove an announcement is useful or spoken.</li>
    </ul><p>Use the criterion-specific exceptions and requirements in the <a href="https://www.w3.org/WAI/WCAG22/quickref/" target="_blank" rel="noopener noreferrer">WCAG reference</a>. Missing evidence remains untested; no conformity percentage is calculated.</p></details>
    <details><summary>How to verify a fix</summary><ol><li>Open the exact affected state with the same persona, language and data mode.</li><li>Confirm the target and user impact in the linked evidence. Suggested source locations are starting points, not verified source mappings.</li><li>Rerun the named check and add a focused interaction regression test. Exercise keyboard and assistive technology where applicable.</li></ol><p><a href="https://www.w3.org/WAI/test-evaluate/" target="_blank" rel="noopener noreferrer">W3C evaluation guidance</a> · <a href="https://www.w3.org/WAI/WCAG22/quickref/" target="_blank" rel="noopener noreferrer">WCAG 2.2 reference</a></p></details></section>
    </main></div><script id="a11y-workspace-script">${fs.readFileSync(path.join(__dirname, 'accessibility.js'), 'utf8')}</script>`
  );
}
function applyAccessibilitySourceLocations(root, analysis) {
  if (!analysis) return;
  const kinds = {
    'product-owner': 'Product source owner',
    'route-input': 'Route title input',
    'check-implementation': 'Check implementation — not a product fix',
  };
  for (const family of root.querySelectorAll('.a11y-problem-family')) {
    const group = family.querySelector('.a11y-issue-group');
    const rule = group?.querySelector('summary strong')?.textContent;
    const records = analysis.records.filter(
      (record) =>
        record.rule === rule &&
        record.engine === group?.getAttribute('data-source') &&
        record.outcome === group?.getAttribute('data-status')
    );
    const locations = new Map();
    for (const record of records)
      for (const location of record.locations) locations.set(`${location.file}:${location.line}:${location.kind}`, location);
    const mapped = records.filter((record) =>
      record.locations.some((location) => location.kind === 'product-owner' || location.kind === 'route-input')
    ).length;
    const available = records.filter((record) => record.nativeEvidenceAvailable).length;
    const coverage = records.length
      ? `${mapped} of ${records.length} evidence records have a matched product source owner; ${records.length - available} lack readable native evidence.`
      : 'No rule-correlated source evidence was retained for this family.';
    const rows = [...locations.values()]
      .map(
        (location) =>
          `<li><strong>${escape(kinds[location.kind] || location.kind)}</strong><p><code>${escape(location.file)}:${location.line}</code></p><pre><code>${escape(location.excerpt)}</code></pre><p>${escape(location.reason)}</p></li>`
      )
      .join('');
    family.querySelectorAll('.a11y-unmapped-location, .a11y-group-body > .a11y-fix-guidance').forEach((node) => node.remove());
    family
      .querySelector('summary')
      ?.insertAdjacentHTML(
        'afterend',
        `<section class="a11y-source-locations a11y-fix-guidance"><h3>Where to fix or verify the check</h3><p>${escape(coverage)}</p>${rows ? `<ul class="a11y-source-list">${rows}</ul>` : '<p>No product file or line is verified for these records. The agent download retains the evidence gaps; a generic selector is not source ownership.</p>'}<p class="a11y-note">Line references are verified in the reference checkout and file-hashed in the agent download. The historical deployed application revision remains unverified.</p></section>`
      );
  }
}
module.exports = { injectAccessibilityWorkspace, applyAccessibilitySourceLocations, outcome };
