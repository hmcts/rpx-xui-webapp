/* global require, module */

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function inventoryRoute(rawUrl) {
  try {
    return new URL(rawUrl, 'https://inventory.invalid').pathname
      .split('/')
      .map((segment) => {
        let decoded;
        try {
          decoded = decodeURIComponent(segment);
        } catch {
          return '{id}';
        }
        return /@|\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{16,}$|^(?=.*\d)[a-z0-9_-]{6,}$/i.test(
          decoded
        ) || decoded === '{id}'
          ? '{id}'
          : segment;
      })
      .join('/');
  } catch {
    return '/unknown';
  }
}

function readNodeApiInventory(testResultsFolder) {
  const counts = new Map();
  let logFiles = 0;
  if (!testResultsFolder || !fs.existsSync(testResultsFolder)) return { endpoints: [], logFiles };

  for (const item of fs.readdirSync(testResultsFolder, { withFileTypes: true })) {
    if (!item.isDirectory()) continue;
    const file = path.join(testResultsFolder, item.name, 'node-api-calls.json');
    if (!fs.existsSync(file)) continue;
    try {
      const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(entries)) continue;
      logFiles += 1;
      for (const entry of entries) {
        if (typeof entry.method !== 'string' || typeof entry.url !== 'string') continue;
        const endpoint = `${entry.method.toUpperCase()} ${inventoryRoute(entry.url)}`;
        const calls = counts.get(endpoint) ?? [];
        calls.push({
          status: Number.isFinite(entry.status) ? entry.status : null,
          ...(Number.isFinite(entry.durationMs) ? { durationMs: entry.durationMs } : {}),
        });
        counts.set(endpoint, calls);
      }
    } catch {
      // A malformed test artifact must not suppress the rest of the report.
    }
  }

  return {
    endpoints: [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([endpoint, calls]) => ({ endpoint, calls })),
    logFiles,
  };
}

function publishNodeApiInventory(outputFolder, inventory) {
  const publishedFolder = path.join(outputFolder, 'api-calls');
  if (inventory.endpoints.length) fs.mkdirSync(publishedFolder, { recursive: true });
  const currentFiles = new Set();
  const endpoints = inventory.endpoints.map(({ endpoint, calls }) => {
    const fileName = `${createHash('sha256').update(endpoint).digest('hex').slice(0, 32)}.json`;
    currentFiles.add(fileName);
    fs.writeFileSync(path.join(publishedFolder, fileName), JSON.stringify({ endpoint, calls }), 'utf8');
    return { endpoint, hits: calls.length, href: `./api-calls/${fileName}` };
  });
  for (const fileName of fs.existsSync(publishedFolder) ? fs.readdirSync(publishedFolder) : []) {
    if (/^[0-9a-f]{32}\.json$/.test(fileName) && !currentFiles.has(fileName)) {
      fs.unlinkSync(path.join(publishedFolder, fileName));
    }
  }
  return { endpoints, logFiles: inventory.logFiles };
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function injectNodeApiInventory(root, inventory) {
  root.querySelector('#TabNodeApi')?.remove();
  root.querySelector('.main-tablinks[onclick*="TabNodeApi"]')?.remove();
  const tabBar = root.querySelector('.tab');
  const content = root.querySelector('body') ?? root.querySelector('html') ?? root;
  if (!inventory.endpoints.length || !tabBar) return;

  const total = inventory.endpoints.reduce((sum, item) => sum + item.hits, 0);
  const rows = inventory.endpoints
    .map(
      ({ endpoint, hits, href }) =>
        `<tr><td>${escapeHtml(endpoint)}</td><td>${hits}</td><td>${((hits / total) * 100).toFixed(2)}%</td><td><a href="${href}" target="_blank" rel="noopener noreferrer">View calls</a></td></tr>`
    )
    .join('');
  tabBar.insertAdjacentHTML(
    'beforeend',
    `<button class="main-tablinks" onclick="openMainTab(event, 'TabNodeApi')">Tested Node API</button>`
  );
  content.insertAdjacentHTML(
    'beforeend',
    `<div id="TabNodeApi" style="display: none" class="main-tabcontent"><div class="container-fluid text-center mt-3 mb-5"><div class="row ms-3 me-3"><div class="col-12"><div class="mt-3 mb-3 odhin-thin-border dashboard-block"><div class="info-box-header">Tested Node API endpoints</div><p class="text-secondary-emphasis small mb-3 ps-4">Calls recorded by Playwright. Open an endpoint link to read its sanitised call details. This is not server-side coverage.</p><div class="table-responsive"><table class="table table-sm mb-0"><thead><tr><th>Endpoint</th><th>Calls</th><th>Percent of calls</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table></div></div></div></div></div></div>`
  );
}

module.exports = { readNodeApiInventory, publishNodeApiInventory, injectNodeApiInventory };
