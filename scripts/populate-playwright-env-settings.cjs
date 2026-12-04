const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { parseEnv } = require('node:util');

const namedSecrets = {
  IDAM_API_URL: 'idam-api-url',
  TEST_PASSWORD: 'test-password',
  WA_TASK_ADMIN_USERNAME: 'e2e-wa-task-admin-username',
  WA_TASK_ADMIN_PASSWORD: 'e2e-wa-task-admin-password',
  WA_SOLICITOR_USERNAME: 'e2e-wa-solicitor-username',
  WA_SOLICITOR_PASSWORD: 'e2e-wa-solicitor-password',
  FPL_GLOBAL_SEARCH_USERNAME: 'e2e-fpl-global-search-username',
  FPL_GLOBAL_SEARCH_PASSWORD: 'e2e-fpl-global-search-password',
};

function azure(...args) {
  return execFileSync('az', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function dotenvAssignment(key, value) {
  for (const quote of ["'", '"', '`']) {
    if (value.includes(quote)) continue;
    const assignment = key + '=' + quote + value + quote;
    if (parseEnv(assignment)[key] === value) return assignment;
  }
  throw new Error('Could not encode the value of ' + key);
}

function populate(vault, environment, templateFile, outputFile) {
  const template = readFileSync(templateFile, 'utf8');
  const supported = parseEnv(template);
  const settings = new Map(Object.entries(supported));
  const list = JSON.parse(azure('keyvault', 'secret', 'list', '--vault-name', vault, '--output', 'json'));

  for (const secret of list) {
    const key = secret.tags?.e2e;
    if (key && Object.hasOwn(supported, key) && key !== 'TEST_ENV') {
      const value = JSON.parse(azure('keyvault', 'secret', 'show', '--id', secret.id, '--query', 'value', '--output', 'json'));
      if (value) settings.set(key, value);
    }
  }

  for (const [key, name] of Object.entries(namedSecrets)) {
    if (settings.get(key)) continue;
    try {
      const value = JSON.parse(
        azure('keyvault', 'secret', 'show', '--vault-name', vault, '--name', name, '--query', 'value', '--output', 'json')
      );
      if (value) settings.set(key, value);
    } catch {
      // Required values are reported together below without Azure output or secret values.
    }
  }

  settings.set('TEST_ENV', environment);
  const result = template.replace(/^([A-Z][A-Z0-9_]*)=.*$/gm, (line, key) =>
    settings.get(key) ? dotenvAssignment(key, settings.get(key)) : line
  );
  const parsed = parseEnv(result);
  const missing = [...Object.keys(namedSecrets), 'S2S_SECRET'].filter((key) => !parsed[key]?.trim());
  if (missing.length) throw new Error('Missing required Playwright settings: ' + missing.join(', '));
  writeFileSync(outputFile, result, { mode: 0o600 });
}

if (require.main === module) {
  try {
    populate(...process.argv.slice(2));
  } catch (error) {
    // Azure subprocess exceptions can contain captured output. Only print our own safe diagnostics.
    const message = /^(Missing required Playwright settings: |Could not encode the value of )/.test(error.message)
      ? error.message
      : 'Could not read or write the Playwright environment settings.';
    console.error(message);
    process.exitCode = 1;
  }
}
