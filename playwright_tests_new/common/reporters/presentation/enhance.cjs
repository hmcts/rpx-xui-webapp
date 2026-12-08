const fs = require('node:fs');
const path = require('node:path');
const escape = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function removePresentationArtifacts(root) {
  const table = root.querySelector('#test-list-table');
  // A browser-saved report contains runtime DOM, but none of its event handlers.
  const tableWrapper = table?.closest('.dataTables_wrapper');
  if (tableWrapper) tableWrapper.replaceWith(table);
  root
    .querySelectorAll(
      '.report-density, .report-reset, .report-metrics, .report-filters, .test-detail-navigation, .panel-expand, .panel-resize, .panel-move'
    )
    .forEach((node) => node.remove());
  root
    .querySelectorAll('#test-list-table .test-detail-link')
    .reverse()
    .forEach((node) => node.replaceWith(node.innerHTML));
  root.querySelectorAll('.report-test-scroll').forEach((node) => node.replaceWith(node.innerHTML));
  root.querySelectorAll('#odhin-feature-summary .feature-tests').forEach((node) => node.remove());
  root
    .querySelectorAll('#odhin-feature-summary .feature-toggle, #odhin-feature-summary .report-drilldown')
    .forEach((node) => node.replaceWith(node.innerHTML));
}

function applyPresentation(root, metadata = []) {
  root.querySelectorAll('#webapp-report-theme, #webapp-report-ui').forEach((node) => node.remove());
  const table = root.querySelector('#test-list-table');
  if (table && metadata.length) {
    table.querySelectorAll('[data-report-metadata]').forEach((node) => node.remove());
    const byTarget = new Map(metadata.map((test) => [test.target, test]));
    table.querySelectorAll('thead tr, tfoot tr').forEach((row) => {
      row.insertAdjacentHTML(
        'beforeend',
        '<th data-report-metadata>Feature</th><th data-report-metadata>Tags</th><th data-report-metadata>Attempt</th>'
      );
    });
    table.querySelectorAll('tbody tr').forEach((row) => {
      const test = byTarget.get(row.getAttribute('data-bs-target'));
      row.setAttribute('data-duration-ms', String(test?.durationMs ?? 0));
      row.insertAdjacentHTML(
        'beforeend',
        `<td data-report-metadata>${escape(test?.feature ?? 'Uncategorised')}</td><td data-report-metadata>${escape((test?.tags ?? []).join(', '))}</td><td data-report-metadata>${escape((test?.retry ?? 0) + 1)}</td>`
      );
    });
  }
  // Accessibility issue columns are inserted before duration; keep native footer column counts aligned.
  if (table?.querySelector('thead .odhin-a11y-issues-header')) {
    table
      .querySelector('tfoot tr')
      ?.querySelectorAll('th')[1]
      ?.insertAdjacentHTML(
        'afterend',
        '<th class="odhin-a11y-issues-header">Issue groups</th><th class="odhin-a11y-issues-header">Fix hint</th>'
      );
  }
  root.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1');
  root
    .querySelector('head')
    ?.insertAdjacentHTML(
      'beforeend',
      `<style id="webapp-report-theme">${fs.readFileSync(path.join(__dirname, 'report.css'), 'utf8')}</style>`
    );
  let body = root.querySelector('body');
  if (!body) {
    const html = root.querySelector('html');
    const head = root.querySelector('head');
    if (html) {
      html.insertAdjacentHTML('beforeend', '<body id="body-content"></body>');
      body = html.querySelector('body');
      html.childNodes
        .filter((node) => node !== head && node !== body)
        .forEach((node) => {
          node.remove();
          body.appendChild(node);
        });
    }
  }
  body?.insertAdjacentHTML(
    'beforeend',
    `<script id="webapp-report-ui">${fs.readFileSync(path.join(__dirname, 'report.js'), 'utf8')}</script>`
  );
}
module.exports = { applyPresentation, removePresentationArtifacts };
