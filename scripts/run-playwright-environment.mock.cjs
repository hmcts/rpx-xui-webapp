const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Execute the real launcher with synthetic profile data and intercept its child process.
function captureLaunch(root, environment, target) {
  const source = fs.readFileSync(path.join(__dirname, 'run-playwright-environment.cjs'), 'utf8');
  const module = { exports: {} };
  let captured;
  const fakeRequire = (name) => {
    if (name === 'node:child_process')
      return {
        spawnSync: (_exe, _args, options) => {
          captured = options.env;
          return { status: 0 };
        },
      };
    if (name === 'node:fs') return { ...fs, readFileSync: () => `TEST_ENV=${environment}\n` };
    return require(name);
  };
  fakeRequire.main = module;
  fakeRequire.resolve = () => '/synthetic/playwright/cli';
  const process = { argv: ['node', 'launcher', environment], execPath: '/synthetic/node', env: { PW_TEST_TARGET_URL: target } };
  vm.runInNewContext(source, {
    module,
    require: fakeRequire,
    __dirname: path.join(root, 'scripts'),
    process,
    URL,
    console: {
      log() {},
      error(message) {
        throw new Error(message);
      },
    },
  });
  if (!captured || process.exitCode !== 0) throw new Error('Synthetic launcher did not dispatch Playwright');
  return captured;
}

module.exports = { captureLaunch };
