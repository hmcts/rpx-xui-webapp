# Manage Cases

## Run Playwright against Demo from your laptop

Use a checkout containing [PR #5754](https://github.com/hmcts/rpx-xui-webapp/pull/5754).
The browser runs on your machine and opens the deployed Manage Cases application.
Run from the repository root with the Node version in `.nvmrc`, Corepack, Google Chrome,
Azure CLI, F5 VPN and permission to list and read secrets in `rpx-demo`.

```bash
corepack enable
yarn install --immutable
yarn test:setup:playwright-install-chromium
az login
yarn env:populate:playwright:demo
yarn test:playwright:env demo --project=smoke --workers=1 --retries=0
```

Expect `Done. Generated .env.demo`, then the target
`https://manage-case.demo.platform.hmcts.net` and one passing login test.
On subsequent runs, repeat just the last command. Refresh after a credential or
settings change. The launcher reads the selected profile directly.

See [Demo suites, parallel runs and troubleshooting](playwright_tests_new/README.md#run-against-demo)
or the [illustrated execution guide](https://hmcts.atlassian.net/wiki/spaces/EXUI/pages/276989958).
To run the application itself on localhost, follow the startup steps below.

## Startup the Node service locally

1. Make sure you have local-development.json within /config, if you do not you can get this from an XUI team member.
2. Start the Node service locally using:
   `export IDAM_SECRET=* && export S2S_SECRET=* && export NODE_CONFIG_DIR=../config && export NODE_CONFIG_ENV=development
&& export ALLOW_CONFIG_MUTATIONS=1 && npm run start:node`

Explanation:

NODE_CONFIG_DIR tells the machine where the configuration for the Node application is located.
NODE_CONFIG_ENV=development sets the machine so that the config that is used is local-development.json

@see https://github.com/lorenwest/node-config/wiki/Configuration-Files

## Startup the Angular service locally

Run `yarn start:ng` to start up the UI.

## Playwright integration local setup

Use Playwright integration tests for local UI coverage with mocked backend routes. The old Codecept-backed `test_codecept` mock runner has been retired from this repository, so new local test work should use the Playwright route mocks under `playwright_tests_new/integration/`.

### Prerequisites

```bash
node -v   # requires >= 24.22.2
yarn install
```

### Run Playwright integration tests against a local UI

Start the Angular and Node services in separate terminals when the scenario needs the local app shell:

```bash
yarn start:node
yarn start:ng
```

Then run the integration suite with the local URL overrides:

```bash
TEST_URL=http://localhost:3000 \
EXUI_BASE_URL=http://localhost:3000 \
MANAGE_CASES_BASE_URL=http://localhost:3000/cases \
FUNCTIONAL_TESTS_WORKERS=7 \
PLAYWRIGHT_SKIP_INSTALL=true \
yarn test:playwright:integration
```

Why these env vars are required:

- `TEST_URL` / `EXUI_BASE_URL` force Playwright target to local UI.
- The integration suite uses Playwright route mocks and session cookies for browser coverage. Only set `IDAM_WEB_URL` / `IDAM_TESTING_SUPPORT_URL` when a supported local IDAM substitute is running.

### Legacy rollback note

Do not reintroduce the retired Codecept backend mock for normal development or CI. If an emergency rollback genuinely needs the old runner, restore the `test_codecept` assets and the removed `test:backendMock` / `patch:static` scripts from git history on a dedicated rollback branch, document the reason in the PR, and remove the rollback again once the incident is resolved.

### Troubleshooting

- `EADDRINUSE: ... 3001`:
  - Another Node API process is running. Stop it, then restart `yarn start:node`.
- Browser says `ERR_TOO_MANY_REDIRECTS`:
  - Clear site cookies for `localhost`.
  - Verify the scenario is using the Playwright integration route mocks and not falling back to an AAT IDAM login.

## Local mock/auth changes implemented

The following code changes were made to support fully mocked local auth + integration flow:

Refer to `api/test/pact/pact-mocks/` for Pact-only mock service implementations.

- Added safe token normalization and null guards to avoid crashes when auth headers are absent/malformed.

4. `api/user/index.ts`
   - Hardened active role-assignment extraction to handle undefined role arrays without crashing.

## API docs (Swagger UI)

- Swagger UI is available on lower environments when the `feature.docsEnabled` flag is true and `environment` is not `production`.
- Locally: ensure `config/local-development.json` is in place (includes `docsEnabled: true`), start the Node service (`yarn start:node`), then browse to `http://localhost:3000/api/docs`.
- The raw OpenAPI document is served at `http://localhost:3000/api/docs/openapi.json`.

## Running unit tests

Run `yarn test` to execute the unit tests on both the Angular and Node layers. Note that
`yarn test` is run on the build pipelines.

Node API test commands (complementary):

- `yarn coverage:node` – full Mocha + c8 coverage run for the Node layer (uses `api` scripts and generates coverage reports). Use when you need coverage numbers.
- `yarn test:node:local` – quick Mocha run for Node with dev config (`NODE_CONFIG_DIR=../config`, `NODE_CONFIG_ENV=development`, `ALLOW_CONFIG_MUTATIONS=1`) and stubs for external calls; good for local iteration.
- `yarn test:api:pw:coverage` – Playwright API functional tests with `c8` coverage over live API flows; complements the unit coverage above by exercising end-to-end routes.

## Playwright test automation (E2E, integration, reporting)

Use this section as the quick entry point for Playwright testing in this repo.

Detailed suite documentation and architecture:

- [`playwright_tests_new/README.md`](./playwright_tests_new/README.md)
- [`playwright_tests_new/TEST_FRAMEWORK_ARCHITECTURE.md`](./playwright_tests_new/TEST_FRAMEWORK_ARCHITECTURE.md)

### Test layers and commands

- **E2E UI journeys (browser + backend):**
  - AAT: `yarn test:playwright:env aat --config=playwright.e2e.config.ts`
  - DEMO: `yarn test:playwright:env demo --config=playwright.e2e.config.ts`
  - ITHC: `TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:playwrightE2E`
  - Local app target: `yarn test:playwright:env local --config=playwright.e2e.config.ts`
- **Integration tests (UI with mocked backend routes):**
  - AAT: `yarn test:playwright:env aat --config=playwright.integration.config.ts`
  - DEMO: `yarn test:playwright:env demo --config=playwright.integration.config.ts`
  - ITHC: `TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:playwright:integration`
  - Local app target with Playwright route mocks: `yarn test:playwright:env local --config=playwright.integration.config.ts`
- **API functional tests (Playwright node-api project):**
  - `yarn test:api:pw`
  - DEMO: `yarn test:playwright:env demo --project=node-api`
  - ITHC: `TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:api:pw`
  - With coverage/report copy: `yarn test:api:pw:coverage`

Populate the environment-specific settings with `yarn env:populate:playwright:aat` or `yarn env:populate:playwright:demo`. Use `yarn test:playwright:env aat --project=node-api` or `yarn test:playwright:env demo --project=node-api` for the corresponding API run. For ITHC, export credentials using the approved local secret mechanism.

### Four-user PRL hearing verification

Populate this checkout with `yarn env:populate:playwright:demo`, then run:

```sh
yarn test:playwright:env demo --config=playwright.hearings-pool.config.ts
```

The dedicated configuration requires four distinct numbered CR84 ON users and enabled
fresh-case setup. It runs the hearing submission journey four times in four workers,
with no retries. The normal profile launcher isolates sessions and reports for each run.
Use `aat` with its separately populated profile when targeting AAT.

On the Jenkins PR job, choose **Build with Parameters**, set **TEST_ENV=demo**, leave
**TEST_URL** and **S2S_URL** empty, and select **RUN_PRL_HEARINGS_POOL**. Jenkins reads
`rpx-demo` and runs the same configuration. This mode reports only the hearing pool
check; it does not establish full-suite acceptance. Leave the checkbox clear for the
standard suite. Ordinary AAT PR checks keep their preview target; selecting Demo uses the shared Demo application. Do not select an accessibility mode with the pool check.

### How tests operate

- **Session management:** Playwright uses lazy session capture and shared `.sessions/` storage to avoid repeated logins during parallel runs.
- **Integration mocking model:** Integration specs in `playwright_tests_new/integration/test/` mock backend APIs with route interception and builders in `playwright_tests_new/integration/mocks/`.
- **Tag-based execution:** Suites support include/exclude tag filters via environment variables (`E2E_PW_INCLUDE_TAGS`, `INTEGRATION_PW_INCLUDE_TAGS`, `API_PW_INCLUDE_TAGS` and corresponding `*_EXCLUDED_TAGS_OVERRIDE`). The emergency global exclusion switch is documented in [Playwright global test exclusions](./docs/playwright-global-exclusions.md).
- **Parallelism:** worker count auto-scales unless overridden with `FUNCTIONAL_TESTS_WORKERS`.

### Reporting and diagnostics

- **Odhin HTML reports:**
  - E2E: `functional-output/tests/playwright-e2e/odhin-report/xui-playwright-e2e.html`
  - Integration: `functional-output/tests/playwright-integration/odhin-report/xui-playwright-integration.html`
  - API: `functional-output/tests/playwright-api/odhin-report/xui-playwright-api.html`
- **Playwright diagnostics:**
  - Trace/screenshot outputs for failed and timed-out browser tests: `test-results/`
  - Additional failure payloads: `functional-output/tests/playwright-diagnostics/failure-data/`
- **CI publishing:** Jenkins archives Odhin reports and Playwright diagnostics artifacts for troubleshooting.
- **Migration closure:** the Playwright parity matrix, Codecept retirement gate, closure checklist, and ticket coverage snapshot live in [Playwright parity matrix and migration closure gate](./docs/playwright-parity-matrix.md).

### Key considerations for developers

- Use Playwright route mocks for local browser coverage. Only add local IDAM or service substitutes when they are explicitly running and documented for the scenario.
- Treat the default local setup as **mixed mode**: unless Node is explicitly configured for mock service endpoints, many calls still go to test downstream services.
- If auth behavior looks incorrect or stale, clear sessions and rerun: `rm -rf .sessions`.
- Prefer running targeted subsets first (file path or tags), then full suites.
- For locator hygiene in E2E code, run `yarn lint:playwright:locators`.

## Linting

Run `yarn lint` to execute all linting across both Angular and Node layers. Note that this
is run on the build pipelines.
Run `yarn lint:node` to execute note linting.

## PACT

Run `yarn test-pact` to run the PACT tests.

Run `yarn pact-stub` to run the PACT stub server.

# Branches, Environment and Deployment methods used

# Branches, Environment and Deployment methods used

```javascript
 |---------------------------------------|
 | Branch | Environment | Deployment via |
 |---------------------------------------|
 | local  | development | -              |
 | PR     | preview     | Jenkins        |
 | Master | aat         | Jenkins        |
 | Master | aat         | Flux           |
 | Master | ithc        | Flux           |
 | Master | production  | Flux           |
 |---------------------------------------|
```

## GitHub release notes

GitHub's automatically generated release notes use [`.github/release.yml`](.github/release.yml)
to group merged pull requests into Features (`enhancement`), Bug fixes (`bug`),
Dependencies (`dependencies`), and Other changes. Pull requests without a matching
label are included under Other changes.

After the configuration is merged into `master`, open **Releases > Draft a new release**
on GitHub, select the release tag and previous tag, then click **Generate release notes**.
Review the generated notes before saving the draft or publishing the release.
This configuration customizes the generated notes; it does not create or publish releases.
See [GitHub's documentation](https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes).

## Preview testing

For PR builds deployed to `preview`, add the `enable_keep_helm` label to the pull request when you need the Helm release to stay available after Jenkins completes. This is useful when you want to continue testing against the preview environment without the release being cleaned up at the end of the pipeline run.

# Path to configuration

The application should point to the configuration folder that contains the .json configuration files. There
should only ever be three files within this folder:

`custom-environmental-variables.json` - Allows configuration values to be set by the machines environmental values.
Through the Jenkins pipelines they are overwritten by values.\*.template.yaml files for the Preview and AAT enviroments.
On AKS they are only overwritten by the values.yaml file
`default.json` - Should contain Production configuration values as per Reform standards.
`local-development.json` - Is used for local development

Adding new files into /config should be avoided, as it increases complexity.

It increases complexity if we were to add files to /config as we already have the Preview and AAT Jenkins enviromental
values contained within values.preview.template.yaml and values.aat.template.yaml.

# Setting up Secrets locally (Required)

Before you run remote Playwright flows, generate the required `.env.aat` or
`.env.demo` profile from Azure Key Vault. For a locally stood-up service, copy
the safe [`.env.local.example`](./.env.local.example) to `.env.local` and add
only approved local settings; never copy AAT or Demo credentials into it.

Prerequisites:

1. Install Azure CLI.
2. Run `az login`.
3. Make sure you can access the relevant vault:
   - `rpx-aat`
   - `rpx-demo`

Generate `.env.aat` for AAT:

```bash
yarn env:populate:aat
```

Generate `.env.demo` for demo:

```bash
yarn env:populate:demo
```

Optional custom output path:

```bash
bash ./scripts/populate-playwright-env-from-keyvault.sh aat /tmp/xui.env
```

What the script does:

- reads [`playwright_tests_new/.env.example`](./playwright_tests_new/.env.example)
- looks up secrets in Azure Key Vault using the `e2e=<ENV_VAR_NAME>` tag
- writes the resolved values into the selected profile file atomically
- fills required IDAM, Work Allocation and FPL credentials from their canonical secret names when a tag did not supply them
- leaves blank values in place when a value is intentionally local-only or no tagged secret exists

Notes:

- [`.env.aat`](./.env.aat) and [`.env.demo`](./.env.demo) are gitignored and must not be committed
- if a generated value is blank, either add or fix the Key Vault tag/secret, or set the value locally if it is intentionally not stored in Key Vault
- this section replaces the old local mount-point secret setup instructions for this branch

### Adding new usernames and passwords to Azure Key Vault

If you add a new credential to [`playwright_tests_new/.env.example`](./playwright_tests_new/.env.example), you must add it
to the relevant Key Vault with the correct `e2e` tag so the population script
can write it into the selected environment profile.

Use these vaults:

- AAT: `rpx-aat`
- DEMO: `rpx-demo`

Important rules:

- The env var name must exist in [`playwright_tests_new/.env.example`](./playwright_tests_new/.env.example).
- The secret is matched by `tags.e2e`, not by the secret name.
- If the same key is needed in both environments, create or update it in both
  `rpx-aat` and `rpx-demo`.
- Username and password should normally be stored as two separate secrets.

Example: add a new username/password pair for `NEW_CASEWORKER_USERNAME` and
`NEW_CASEWORKER_PASSWORD`.

Create or update the AAT secrets:

```bash
az keyvault secret set \
  --vault-name rpx-aat \
  --name new-caseworker-username \
  --value 'user@example.com' \
  --tags e2e=NEW_CASEWORKER_USERNAME

az keyvault secret set \
  --vault-name rpx-aat \
  --name new-caseworker-password \
  --value 'SuperSecretPassword' \
  --tags e2e=NEW_CASEWORKER_PASSWORD
```

Create or update the DEMO secrets:

```bash
az keyvault secret set \
  --vault-name rpx-demo \
  --name new-caseworker-username \
  --value 'user@example.com' \
  --tags e2e=NEW_CASEWORKER_USERNAME

az keyvault secret set \
  --vault-name rpx-demo \
  --name new-caseworker-password \
  --value 'SuperSecretPassword' \
  --tags e2e=NEW_CASEWORKER_PASSWORD
```

Then regenerate your local env file:

For the Work Allocation solicitor used by Playwright API/E2E tests, store the
long-lived dashboard-created user as:

```bash
az keyvault secret set \
  --vault-name rpx-aat \
  --name e2e-wa-solicitor-username \
  --value '<dashboard-created-wa-solicitor-email>' \
  --tags e2e=WA_SOLICITOR_USERNAME

az keyvault secret set \
  --vault-name rpx-aat \
  --name e2e-wa-solicitor-password \
  --value '<dashboard-created-wa-solicitor-password>' \
  --tags e2e=WA_SOLICITOR_PASSWORD
```

```bash
yarn env:populate:playwright:aat
yarn env:populate:playwright:demo
```

Quick checklist when adding a new credential:

- add the placeholder key to [`playwright_tests_new/.env.example`](./playwright_tests_new/.env.example) if it is missing
- create or update the secret in `rpx-aat` and/or `rpx-demo`
- set `--tags e2e=<EXACT_ENV_VAR_NAME>`
- rerun the env population command for the target environment
- if the generated value is still blank, check the tag spelling and your vault access first

# How Application Configuration (Node Config) Works

The application picks up the configuration from the /config .json files.

The references within _.json ie. production.json are set by the /charts/xui-terms-and-conditions/values.yaml file ie.
POSTGRES_SERVER_PORT is set by POSTGRES_SERVER_PORT within values.yaml. <br><br>HOWEVER if there is a
values._.template.yaml file it will override the values within the values.yaml file, BUT this only happens on the JENKINS
pipelines, where values.\*.template.yaml are available to the build pipeline.

AKS uses a .json file in /config and the values.yaml from within charts/xui-terms-and-conditions ONLY.

AKS does not use values.aat.template.yaml and values.previews.template.yaml

DO NOT create a new .json file within /config as this increases the complexity of configuration.

The 3rd party Node config package selects the file within /config based on `NODE_ENV` which is always production on all environments,
due to Reform standards, this does not change on different environments, it is always `NODE_ENV=production`

If production.json is not within /config, it's not in the case of Manage Cases, it will use the files in the order specified by
@see https://github.com/lorenwest/node-config/wiki/Configuration-Files

We DO NOT need to leverage `NODE_CONFIG_ENV` on the Manage Cases project - All application code be written so that it's
not environment specific!

Note about secrets ie.

```javascript
keyVaults: rpx: secrets: -postgresql - admin - pw - appinsights - instrumentationkey - tc;
```

are set within the values.yaml and there should be NO REFERENCE to them within any /config/\*.json file.

The application pulls out the secrets directly using `propertiesVolume.addTo()`

## Issues and Solutions

Property 'cookies' does not exist on type 'EnhancedRequest' - you will need to make
sure @types/express-session is added ie.
`yarn add @types/express-session`

### The following is the legacy readme.

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `ng build` to build the project. The build artifacts will be stored in the `dist/` directory. Use the `--prod` flag for a production build.

## Running pure playwright end-to-end tests

Run `HEAD=true TEST_URL=https://manage-case.aat.platform.hmcts.net yarn test:playwrightE2E` to execute the pure playwright end-to-end tests on aat via [Playwright](https://playwright.dev/).
Add `ENABLE_AXE_TESTS=true` to activate Axe Accessibility testing.

The `playwright_tests_new` folder contains the beginnings of the updated framework structure and test form. Tests are now structured by functionality with step containers for each stage of the test. A page object pattern has been introduced in place of using selectors in the tests themselves. Follow this pattern for any new tests, or ones you wish to migrate.
Detailed framework architecture (with diagrams): [`playwright_tests_new/TEST_FRAMEWORK_ARCHITECTURE.md`](playwright_tests_new/TEST_FRAMEWORK_ARCHITECTURE.md).

### Playwright reporting

Playwright E2E runs now emit an [Odhin report](https://playwright-odhin-reports-1f6b7a95ad42468d7d90f7962fbe172f83b229.gitlab.io/#/) under `functional-output/tests/playwright-e2e/odhin-report/xui-playwright-e2e.html`.  
Key behaviour:

- Suite-specific Odhin filenames are used: `xui-playwright-e2e.html`, `xui-playwright-api.html`, `xui-playwright-integration.html`.
- Jenkins automatically publishes the HTML artefact for preview/AAT functional and nightly cross-browser jobs.
- Run info shows project, release, environment, branch and worker count. Branch defaults to the current git branch (`git rev-parse --abbrev-ref HEAD`) and can be overridden via `PLAYWRIGHT_REPORT_BRANCH` or `GIT_BRANCH`. Other overrides: `PLAYWRIGHT_REPORT_PROJECT`, `PLAYWRIGHT_REPORT_RELEASE`, `TEST_TYPE`, `FUNCTIONAL_TESTS_WORKERS`.
- Skipped tests are included in totals; the reporter is patched locally so the dashboard reflects them even when retries are enabled.
- Browser runs retain the Playwright trace and failure screenshot when a test fails or times out; successful runs discard these artefacts to limit noise.
- A flake summary is printed at the end of Playwright runs by `playwright_tests_new/common/reporters/flake-gate.reporter.cjs` (counts flaky, retry-pass and failed tests).
- Flake gate is currently report-only in all environments; it does not fail the run.
- `PW_ENABLE_FLAKE_GATE` is currently not enforced by the reporter.

Playwright profiling can be enabled for a representative local run by adding `perfetto` to `PLAYWRIGHT_REPORTERS` (for example `PLAYWRIGHT_REPORTERS=list,odhin,perfetto`). The built-in reporter writes `test-results/perfetto.json` by default. Set `PW_TRACE_RICH=true` for retain-on-failure traces with DOM, ARIA and screen snapshots; measure artifact size before enabling it in CI.

- Optional flake thresholds `PW_MAX_FLAKY_TESTS` (default `20`) and `PW_MAX_FLAKY_RATE` (default `0.2`, meaning 20%) are used for reporting output only.

### Playwright diagnostics artifacts in Jenkins

Playwright-capable pipeline stages archive diagnostics for troubleshooting and triage:

- `functional-output/tests/playwright-diagnostics/failure-data/**/*`
- `test-results/**/trace.zip`

`failure-data.json` files attached by Playwright tests are also copied into
`functional-output/tests/playwright-diagnostics/failure-data/` with flattened filenames so they are easier to find in Jenkins artifacts.
Retained trace bundles keep their original test-results path, including the retry attempt, so a timed-out test can be opened with `npx playwright show-trace <trace.zip>`.
Odhín HTML reports and standalone system-load reports are published through Jenkins HTML Publisher links rather than archived as raw build artifacts.

### Playwright locator audit

Use `yarn lint:playwright:locators` to scan E2E page objects and tests for brittle selector patterns.

- Default mode is report-only and does not fail the run.
- To fail on findings, run with `STRICT_PLAYWRIGHT_LOCATORS=true`.
- Inline opt-out marker `locator-audit:ignore-line` is supported.
- File-level opt-out marker `locator-audit:ignore-file` is supported.

What it validates:

- `no-xpath-engine`: flags `locator('xpath=...')`.
- `no-text-engine`: flags `locator('text=...')`.
- `css-descendant-chain`: flags long descendant class chains used in `locator(...)`, for example selectors with repeated `.classA .classB .classC ...` patterns.

Scope:

- Scans TypeScript files under:
- `playwright_tests_new/E2E/page-objects`
- `playwright_tests_new/E2E/test`

What it does not validate:

- It does not parse runtime DOM.
- It does not verify selector correctness against the live app.
- It does not auto-fix selectors; it reports candidate high-risk patterns for manual review.

### Playwright stability conventions

- For CCD wizard/event flows that may require a variable number of steps, use `createCasePage.clickSubmitAndWait(...)` instead of hardcoded `clickContinueMultipleTimes(...)` + direct submit click.
- API diagnostics intentionally suppress known benign background client errors to reduce noise in failure reporting (for example `GET /api/organisation` `403` and `GET /data/internal/cases/:id` `400`).
- If branch metadata is wrong in local Odhin reports, override explicitly with `PLAYWRIGHT_REPORT_BRANCH=<your-branch> yarn test:playwrightE2E`.

### Parallelism

Playwright worker count defaults are 6 workers for E2E/API and 7 workers for integration on the XUI 8CPU agent.
Set `FUNCTIONAL_TESTS_WORKERS` to override this behaviour explicitly.
Jenkins CNP and nightly keep API, integration, and E2E/cross-browser suites parallel, but use report-gathering fan-out so a failed suite does not abort sibling Odhín and load-report publication. Default PR timing runs do not shard integration because split shard reports are harder to compare.

### Integration local progress timer

For Playwright integration runs outside CI, periodic live progress logging is enabled by default:

- `PW_LIVE_TEST_TIMER=1`
- `PW_LIVE_TEST_TIMER_INTERVAL_MS=30000`

You can override either variable explicitly in your local shell.

## Running Consumer Driven Contract tests (Pact) with a local Broker

Start the local Pact Broker from the Pact Broker Docker Compose directory:

```bash
docker compose up -d postgres pact-broker
```

From the consumer repository, run the full Pact suite and publish the generated contracts to the local Broker:

```bash
PACT_BROKER_URL=http://localhost:9292 yarn test:pact:run-and-publish
```

This script runs `yarn test-pact` followed by `yarn publish-pact`. To run them separately, use `PACT_BROKER_URL=http://localhost:9292 yarn test-pact` and then `PACT_BROKER_URL=http://localhost:9292 yarn publish-pact`.

The publisher uses the full Git commit SHA as the consumer version and records the CI branch (`CHANGE_BRANCH` or `BRANCH_NAME`) or the current local Git branch as Pact branch metadata. Do not set a Pact tag for branch selection.

When finished, stop the local Broker from its Docker Compose directory with `docker compose down`.

## Integration Documentation

https://tools.hmcts.net/confluence/display/EUI/EXUI+Low+Level+Design

## Further help

To get more help on the Angular CLI use `ng help` or go and check out the [Angular CLI README](https://github.com/angular/angular-cli/blob/master/README.md).

## Logger errors and warnings

Extended version of script below:

(https://robferguson.org/blog/2017/09/09/a-simple-logging-service-for-angular-4/)

END
Trigger2 Trigger3
