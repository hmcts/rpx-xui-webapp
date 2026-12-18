/** @param {URL} url */
function isAatServiceUrl(url) {
  return (
    (url.protocol === 'https:' && url.hostname.endsWith('.aat.platform.hmcts.net')) ||
    (url.protocol === 'http:' && /^[a-z0-9-]+-aat\.service\.core-compute-aat\.internal$/.test(url.hostname))
  );
}

/** @param {string | undefined} value */
function parseUncredentialedUrl(value) {
  if (!value || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.username || url.password ? undefined : url;
}

/** @param {NodeJS.ProcessEnv} env @param {string} defaultUrl */
function resolveWorkAllocationTargetUrl(env, defaultUrl) {
  return env.TEST_URL || env.EXUI_BASE_URL?.trim() || defaultUrl;
}

/** @param {string | undefined} value @param {string} label */
function requireAatUrl(value, label) {
  const url = parseUncredentialedUrl(value);
  if (!url || !isAatServiceUrl(url)) throw new Error(`Owned WA fixture requires an approved AAT ${label}.`);
  return url.origin;
}

/** @param {string | undefined} value */
function resolveWorkAllocationExuiOrigin(value) {
  const url = parseUncredentialedUrl(value);
  if (!url) return undefined;
  const preview = url.protocol === 'https:' && /^xui-webapp-pr-\d+\.preview\.platform\.hmcts\.net$/.test(url.hostname);
  return isAatServiceUrl(url) || preview ? url.origin : undefined;
}

/** @param {string | undefined} value */
function requireExuiUrl(value) {
  const origin = resolveWorkAllocationExuiOrigin(value);
  if (!origin) throw new Error('Owned WA fixture requires an approved AAT or EXUI Preview URL.');
  return origin;
}

module.exports = { requireAatUrl, requireExuiUrl, resolveWorkAllocationExuiOrigin, resolveWorkAllocationTargetUrl };
