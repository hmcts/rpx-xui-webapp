# Playwright Test Suite

This directory contains **node-api API tests**, **Playwright support unit tests**, **integration tests**, and **E2E UI tests** for the EXUI application.

## Table of Contents

- [Run against Demo](#run-against-demo)
- [Functional Test Overview](#functional-test-overview)
- [Quick Command Reference (AAT, DEMO, ITHC and LOCAL)](#quick-command-reference-aat-demo-ithc-and-local)
- [Secrets and Env Population (Key Vault)](#secrets-and-env-population-key-vault)
- [Request Headers and Auth Helpers](#request-headers-and-auth-helpers)
- [Pipeline Execution and Reporting](#pipeline-execution-and-reporting)
- [Functional Test Structure and Ways of Working](#functional-test-structure-and-ways-of-working)
- [Dynamic User and API Case Setup Flows](#dynamic-user-and-api-case-setup-flows)
- [Playwright Support Unit Tests](#playwright-support-unit-tests)
- [API Tests](#api-tests)
- [E2E Tests](#e2e-tests)
- [Integration Tests](#integration-tests)
- [Session Management](#session-management)

---

## Functional Test Overview

Functional testing in this repo is the Playwright-based test set under `playwright_tests_new/`, plus the root Playwright configs and Jenkins stages that run them. The main suites are:

| Suite              | Config / project                                | Test location                                                                | Purpose                                                                                                | Main local command                                                                                   | Main CI command                                                                         |
| ------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| API functional     | `playwright.config.ts` / `node-api`             | `playwright_tests_new/api/**/*.api.ts`                                       | Node app and downstream API contracts, auth, service smoke coverage, and Playwright support unit tests | `yarn test:api:pw`                                                                                   | CNP: `yarn test:api:pw:raw`; nightly: `yarn test:api:pw:coverage:raw`                   |
| Integration UI     | `playwright.integration.config.ts` / `chromium` | `playwright_tests_new/integration/test/**/*.spec.ts`                         | Angular UI flows with mocked backend routes                                                            | `yarn test:playwright:integration`                                                                   | `yarn test:playwright:integration:raw -- --workers=<n>`                                 |
| E2E UI             | `playwright.e2e.config.ts` / `chromium`         | `playwright_tests_new/E2E/test/**/*.spec.ts`                                 | Browser journeys against live EXUI and live downstream services                                        | `yarn test:playwrightE2E`                                                                            | CNP: `yarn test:playwrightE2E:raw`; nightly cross-browser: `yarn test:crossbrowser:raw` |
| Accessibility      | `playwright.e2e.config.ts` via wrapper scripts  | `playwright_tests_new/E2E/test/**/*.a11y.spec.ts` and `@accessibility` tests | Axe/WAVE-like/Lighthouse/screen-reader-style checks                                                    | `yarn test:accessibility:playwright`                                                                 | Manual on CNP; nightly runs by default                                                  |
| Support unit tests | `playwright.config.ts` / `node-api`             | `playwright_tests_new/api/unit/**/*.unit.api.ts`                             | Fast fake-driven coverage for Playwright support code                                                  | `PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit` | Included in the API functional project unless a path/tag filter excludes them           |

Default target environment is AAT (`https://manage-case.aat.platform.hmcts.net`). Set `TEST_URL=http://localhost:3000` for local EXUI runs.

The accessibility pack skips reflow checks by default, including the 320 CSS px horizontal-scroll check and the 640 CSS px checks run by the reflow engine. To include reflow in the full pack, run `A11Y_ENGINES=all,reflow yarn test:accessibility:playwright`.

### Coverage and capacity evidence

Run `mkdir -p functional-output/tests && yarn test:playwright:inventory > functional-output/tests/playwright-inventory.json` after loading the approved local test environment. The inventory uses Playwright discovery against the repository-default configs and reports separate counts for API service/contract tests, support unit tests, integration journeys, live E2E journeys, and advisory accessibility checks. It also lists integration scenarios omitted by the default blocked-tag filter and records the base Git revision plus a dirty-worktree marker. If API discovery needs credentials, supply them through the normal Key Vault-backed environment; the command fails instead of substituting a partial count. The JSON contains source file paths and test titles, never credentials.

These are **discovered test counts**, not a requirement-to-test ledger, product coverage percentages or passing test results. The accessibility count is advisory and does not make accessibility a pipeline gate. Compare the inventory with the actual run's selected tags, final outcomes and retries before making a coverage claim. A twelve-worker setting is a requested process limit, not evidence of twelve active journeys or twelve compatible accounts; use `yarn test:playwright:preflight` for configured identity counts and the System Load profile for host pressure. Compare 4, 8 and 12 workers only on the same test selection and environment, recording first-attempt outcomes, identity wait, wall time and report finalization separately.

Run `yarn typecheck:playwright:all` to compile every tracked Playwright TypeScript file and the root Playwright configs. The gate fails if a file is omitted from compilation, a new diagnostic appears or a resolved diagnostic remains in the baseline. The 65 existing Playwright diagnostics are recorded in `scripts/playwright-type-errors.baseline.json`; the command reports their count rather than presenting the suite as type clean. Remove a baseline entry in the same change that fixes its error. Do not add new entries to make CI green. Root application diagnostics are outside this Playwright gate.

The [capability and exclusion ledger](COVERAGE_LEDGER.md) links representative requirements to mocked and live tests, records the owner and recheck criterion for every default integration exclusion, and identifies where a mocked response cannot prove backend persistence. Accessibility remains advisory.

Do not use `yarn test:functional` for this Playwright suite; it is currently a compatibility placeholder that prints `Skipping functional tests`. Use the suite commands in this README instead.

All Playwright configs reject `test.only`, including local runs. CNP and nightly run `yarn typecheck:playwright:critical` after dependency install; this checks the Playwright configs, shared support sources, and E2E utilities including the identity and dynamic organisation locks. The wider `playwright_tests_new/tsconfig.json` includes the webapp and API source and currently has existing errors, so this focused gate does not certify every Playwright spec.

The System Load report labels the command's `--workers` override or `FUNCTIONAL_TESTS_WORKERS` value as **Requested workers**. Playwright may run fewer workers when the selected test set is smaller or a project cap applies.

### Local Prerequisites

1. Install project dependencies with `yarn install --immutable`.
2. Install browsers once, or let the wrapper scripts install them: `yarn test:setup:playwright-install-chromium` for Chromium-only runs or `yarn test:setup:playwright-install-all` for cross-browser.
3. Populate `.env.aat` or `.env.demo` when you need real users or dynamic setup: `yarn env:populate:playwright:aat` or `yarn env:populate:playwright:demo`.
4. Launch Playwright with `yarn test:playwright:env <aat|demo|local>` followed by the Playwright test arguments. AAT and demo use their separate populated files; local uses `.env.local` copied from [`.env.local.example`](../.env.local.example), or an explicit `PW_ENV_FILE`, and does not regenerate either remote file.
5. For LOCAL UI runs, start the Node service as described in the root `README.md`, then run `yarn start:ng`, and use `yarn test:playwright:env local` (with `PW_TEST_TARGET_URL=http://localhost:3000` when the local file does not provide `TEST_URL`).
6. Use the F5 VPN when a run talks to private AAT/DEMO services such as RD Professional, S2S testing support, or dynamic user/organisation APIs.

For AAT and demo, the environment launcher supplies the selected settings to Playwright and its helpers. Local mode accepts only loopback targets and reuses the selected local settings file without changing AAT or demo files. Existing CI commands retain their original environment handling.

For a Jenkins CNP or nightly verification run, choose `aat` (default, `rpx-aat`) or `demo` (`rpx-demo`) from the `TEST_ENV` dropdown and keep `TEST_URL` aligned with it. Leave `S2S_URL` empty to derive the matching lease endpoint, including for PRL hearings. Ordinary AAT PR checks retain their Preview URL. Demo checks use the shared Demo site. The pipeline rejects unsupported environments and mixed AAT/demo URL or S2S values before starting Playwright. Demo runs still require approved demo identities, permissions, test data, and the required private network access.

---

## Run against Demo

Start with the [laptop setup and login check](../README.md#run-playwright-against-demo-from-your-laptop).
Use the repository root for every command. Choose one suite at a time when tests share users or cases.

| Goal                                               | Command                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Verify the court administrator can sign in         | `yarn test:playwright:env demo --project=smoke --workers=1 --retries=0`                     |
| Check API contracts and support code               | `yarn test:playwright:env demo --project=node-api --retries=0`                              |
| Test browser behaviour with selected routes mocked | `yarn test:playwright:env demo -c playwright.integration.config.ts --workers=2 --retries=0` |
| Exercise live journeys with synthetic data         | `yarn test:playwright:env demo -c playwright.e2e.config.ts --retries=0`                     |
| Run four fresh PRL hearing submissions             | `yarn test:playwright:env demo -c playwright.hearings-pool.config.ts`                       |

To inspect the selection first, append `--list` to a standard suite command. For a focused browser run:

```bash
yarn test:playwright:env demo -c playwright.integration.config.ts \
  playwright_tests_new/integration/test/caseList/caseList.positive.spec.ts --workers=1 --headed
```

The hearing pool requires four distinct numbered `HEARING_MANAGER_CR84_ON` pairs,
`PRL_HEARINGS_CASE_SETUP=true` and effective hearing permissions at the case court.
It sets four workers, four repetitions and zero retries. Live journeys can create test data.

### Reuse profiles and diagnose failures

Populate each profile once per checkout. Run the Demo command in one terminal and
`yarn test:playwright:env aat --project=smoke` in another with its own populated `.env.aat`.
For a local application, use `.env.local` and the `local` selector. Each run prints
its target and a unique directory under `test-results/environment-runs/`.

- **Profile generation fails** — Check F5, the active Azure subscription and secret list/get permissions. A failed refresh preserves the previous file.
- **Unexpected host or test selection** — Check `PW_TEST_TARGET_URL` and inherited suite include tags. The launcher validates the profile and rejects mixed remote endpoints.
- **Login fails** — Check the Demo `COURT_ADMIN` binding for smoke. After a successful login, check the failing journey’s own user, active roles, location and case definition.
- **Inspect a failure** — Open the printed run directory. Look for `junit.xml`, `odhin-report/` and traces under `results/` when produced. Keep profiles, sessions and raw traces private.

Jenkins reads Vault directly. Select `TEST_ENV=demo` and leave `TEST_URL` and `S2S_URL` blank.
The agent needs its own Demo Vault access. A SecretGet 403 before Playwright starts requires the Jenkins owner to check the worker identity.

## Quick Command Reference (AAT, DEMO, ITHC and LOCAL)

### Playwright upgrade and order-dependency checks

The runner is pinned to Playwright **1.66.0**. Run `yarn test:setup:playwright-version`
after an immutable install to check that `@playwright/test`, `playwright` and
`playwright-core` match the manifest. Jenkins and the Docker dependency build use
the same check; the application image does not install browser binaries.

The opt-in support-suite stability command uses Playwright 1.64's seeded shuffle
with retries disabled. It does not alter normal CI ordering or retry defaults:

```bash
# Generate a seed (printed by Playwright), then replay a reported seed.
yarn test:playwright:stability
yarn test:playwright:stability 271828182 --workers=4
```

This runs `api/unit` support tests, including browser-backed checks, not live AAT
journeys. Install Chromium first and load the environment as described above:
some support modules validate solicitor credentials at import time even when
their tests stub transport. The command does not inject dummy credentials or
bypass those checks. Reports default to
`functional-output/tests/playwright-stability/` and are replaced on the next run.
For retained comparisons, set unique `PLAYWRIGHT_OUTPUT_DIR`,
`PLAYWRIGHT_REPORT_FOLDER` and `PLAYWRIGHT_JUNIT_OUTPUT` paths per run and retain
the console log with its seed. A seed reproduces shuffled order, not OS scheduling.
For an affected E2E/integration journey, pass `--shuffle <seed> --retries=0`
through its existing runner instead of adding it to this support-suite command.

Existing DOM/ARIA/screen traces and Perfetto timelines remain enabled; video
remains off. Use `--add-reporter=html` to add native step subtitles/parameters and
the duration waterfall without replacing Odhín/JUnit/Perfetto reporters. Use
`--add-reporter=failures` to also print failures and successful retries as they occur;
keep the complete JUnit and Odhín reports for counts and assurance. Only use
non-sensitive step metadata; native reports and traces remain restricted artefacts.

For a controlled worker comparison, use a new output directory and the same selected
suite, project, environment and account pool for every run:

```bash
yarn test:playwright:capacity --config playwright.config.ts --project node-api --suite playwright_tests_new/api/unit --output functional-output/tests/capacity-local-1
```

The command runs two sequential repeats each at 4, 8 and 12 workers with retries
disabled. It preserves separate Odhín, load, Perfetto, JUnit and test-result
artifacts per run, plus a `comparison.json` with exit status, wall time, observed
worker processes, peak active tests, hook time, test-body time, identity wait and
post-test/reporting time. It retains failures as failures and refuses to overwrite
an existing comparison directory. The capacity reporter adds to the configured
reporters; it does not replace them or capture test titles, URLs or credentials.
When a live E2E journey uses an identity lease, the capacity run records every
lease acquisition duration; otherwise `identityWaitSamples: 0` means no identity
wait was observed, not that account capacity is unlimited. Hook and test-body
durations are aggregate worker time, while wall and execution-window values are
elapsed time. Test-body duration includes waits and cannot by itself prove useful
business throughput. Compare first-attempt failures, identity waits, host pressure,
and active concurrency before proposing a worker-limit change. Accessibility
remains advisory and is not a failing capacity gate.
Named test locks coordinate one Playwright run, not independent Jenkins jobs:
keep the existing physical-identity and session leases for cross-process isolation.

### Framework limits and diagnostics

Run `yarn tsc --project playwright_tests_new/tsconfig.scoped.json` to check the
maintained Playwright support, configs and affected journeys with strict types.
The broad `tsconfig.json` also includes application sources and is a separate check.

Action and navigation defaults are 20 seconds and 30 seconds respectively;
cross-browser nightly uses 60 seconds for both. Override with positive
`PW_ACTION_TIMEOUT_MS` and `PW_NAVIGATION_TIMEOUT_MS` values. Explicit action
budgets still apply. Task-list navigation shares its existing 30-second allowance
across navigation, bootstrap and row readiness. Header search shares a single
budget comprising its existing click and response allowances; it requires the
requested case with readable tabs, or a matching missing-case response followed
by the no-results view.

Retries remain two by default. `PW_API_RETRIES`, `PW_E2E_RETRIES` and
`PW_INTEGRATION_RETRIES` configure their respective runners; zero disables retries.
Cross-browser nightly retains its existing CI/local retry policy.

The flake reporter stays report-only unless `PW_FLAKE_GATE=enforce`. It fails the
run when flaky tests exceed either `PW_MAX_FLAKY_TESTS` (default 20) or
`PW_MAX_FLAKY_RATE` (default 0.2). Enabling enforcement is a deliberate CI policy
choice; it does not fix the underlying flake.

Tag-filter files also accept owned exclusions alongside legacy `excludedTags`:

```json
{
  "exclusions": [{ "tag": "@existing-feature-tag", "ticket": "EXUI-1234", "owner": "owning-team", "expires": "2026-12-31" }]
}
```

Use a tag from the file's available tags. Expiry uses UTC calendar dates, includes
the expiry day and warns afterwards while retaining the exclusion. Set
`PW_TAG_FILTER_ENFORCE_EXPIRY=true` to fail configuration loading for expired
exclusions. Explicit exclusion overrides retain their existing precedence.

Failure annotations distinguish authentication, setup, test, teardown and runner
phases. Authentication uses the current Playwright test context automatically.
Document setup errors retain operation and HTTP status without raw upstream
response bodies. Compare CI JSON attempt durations, Odhín results and the existing
`stage-events.jsonl`/load-profile evidence before changing worker or retry budgets.

For Demo, AAT and localhost, select the profile with `yarn test:playwright:env`. The table shows the usual targets.

| Environment | `TEST_URL`                                     |
| ----------- | ---------------------------------------------- |
| AAT         | `https://manage-case.aat.platform.hmcts.net/`  |
| DEMO        | `https://manage-case.demo.platform.hmcts.net/` |
| ITHC        | `https://manage-case.ithc.platform.hmcts.net/` |
| LOCAL       | `http://localhost:3000`                        |

Populate each environment file once and refresh it when its settings or secrets change:

```bash
yarn env:populate:playwright:aat   # .env.aat
yarn env:populate:playwright:demo  # .env.demo

yarn test:playwright:env aat -c playwright.integration.config.ts
yarn test:playwright:env demo -c playwright.e2e.config.ts
```

The launcher loads only the selected file. AAT and demo have separate session and lease directories, and each run gets its own reports under `test-results/environment-runs`. Use authorised test accounts assigned to the matching environment.

To test an existing demo deployment instead of the default demo host, set `PW_TEST_TARGET_URL` for that run:

```bash
PW_TEST_TARGET_URL=https://manage-case-int2.demo.platform.hmcts.net/ \
  INTEGRATION_PW_INCLUDE_TAGS=@integration-case-list \
  yarn test:playwright:env demo -c playwright.integration.config.ts playwright_tests_new/integration/test/caseList --workers=1
```

For ITHC, export the required user credentials and service values through your approved local secret mechanism. Do not commit credentials or paste passwords into test commands.

### Start EXUI locally (for LOCAL runs)

Follow **Startup the Node service locally** in the project root `README.md`, then run:

```bash
yarn start:ng
```

### GOV.UK Frontend migration checks

The standard Playwright integration job discovers `@integration-govuk-migration` specs. They serve the
Angular browser build from the CI checkout on a loopback port and supply synthetic service responses.
The migration fixture records and fails unmocked requests. These checks run at the declared widths
without a strict-mode switch.

To run the same pack locally:

```bash
yarn build:ng:dev
INTEGRATION_PW_INCLUDE_TAGS=@integration-govuk-migration \
  yarn test:playwright:integration:raw -- --reporter=list,html
```

To compare builds, set `MIGRATION_BUILD_DIRECTORY` to the other checkout's compiled
`dist/rpx-exui/browser` directory and run the same command from the test checkout. Build both
revisions with the same Angular configuration. Save each report under a separate directory and record
both build SHAs. Known regressions fail normally so the reports retain their evidence.

The existing pixel comparisons for navigation, Case List and the conditional form use the approved
macOS reference images. Run them separately:

```bash
VISUAL_CANDIDATE_SHA="$(git rev-parse HEAD)" yarn playwright test --config=playwright_tests_new/integration/visual.config.ts
```

Review changed screenshots alongside the geometry and axe attachments. Use live AAT checks for real
case definitions and service integration. Test zoom, keyboard focus visibility and screen-reader
announcements for representative critical journeys before SRT.

### E2E commands

```bash
# AAT: run all E2E. Produces Odhín plus a separate System Load profile by default.
yarn test:playwrightE2E

# DEMO: run all E2E
yarn test:playwright:env demo -c playwright.e2e.config.ts

# ITHC: run all E2E
TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:playwrightE2E

# LOCAL: run all E2E. Produces Odhín plus a separate System Load profile by default.
TEST_URL=http://localhost:3000 yarn test:playwrightE2E

# LOCAL: single spec file
TEST_URL=http://localhost:3000 yarn test:playwrightE2E -- playwright_tests_new/E2E/test/documentUpload/documentUpload.positive.spec.ts

# LOCAL: single test title inside spec
TEST_URL=http://localhost:3000 yarn test:playwrightE2E -- playwright_tests_new/E2E/test/documentUpload/documentUpload.positive.spec.ts -g "upload"

# LOCAL: headed mode
TEST_URL=http://localhost:3000 yarn test:playwrightE2E -- playwright_tests_new/E2E/test/searchCase/findCase.spec.ts --headed --workers=1

# LOCAL: debug mode
TEST_URL=http://localhost:3000 PWDEBUG=1 yarn test:playwrightE2E -- playwright_tests_new/E2E/test/myWork/myTasks.spec.ts -g "My tasks"

# LOCAL: single spec in UI mode
TEST_URL=http://localhost:3000 yarn test:playwrightE2E --ui playwright_tests_new/E2E/test/documentUpload/documentUpload.positive.spec.ts

# LOCAL: single test title in UI mode
TEST_URL=http://localhost:3000 yarn test:playwrightE2E --ui playwright_tests_new/E2E/test/searchCase/findCase.spec.ts -g "find case"

# LOCAL: single E2E by title/substring
TEST_URL=http://localhost:3000 yarn test:playwrightE2E --project=chromium --workers=1 --grep "My tasks"

# Direct E2E run without the load-profile wrapper
yarn test:playwrightE2E:raw

# Dedicated accessibility suite. Produces functional-output/tests/playwright-a11y/odhin-report/xui-playwright-a11y.html.
yarn test:a11y:playwright
```

### API commands

```bash
# AAT/LOCAL: run the Playwright support unit tests only
PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit

# AAT: include work-allocation tests only, disable excludes.
# Produces Odhín plus a separate System Load profile by default.
API_PW_INCLUDE_TAGS=@svc-work-allocation API_PW_EXCLUDED_TAGS_OVERRIDE=@none yarn test:api:pw

# LOCAL - produces Odhín plus a separate System Load profile by default
TEST_URL=http://localhost:3000 yarn test:api:pw

# DEMO
yarn test:playwright:env demo --project=node-api

# ITHC
TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:api:pw

# LOCAL with coverage - produces Odhín plus a separate System Load profile by default
TEST_URL=http://localhost:3000 yarn test:api:pw:coverage

# Direct Playwright API runs without the load-profile wrapper
yarn test:api:pw:raw
yarn test:api:pw:coverage:raw
```

### Integration commands

```bash
# LOCAL - produces Odhín plus a separate System Load profile by default
TEST_URL=http://localhost:3000 yarn test:playwright:integration

# AAT - produces Odhín plus a separate System Load profile by default
yarn test:playwright:integration

# DEMO
yarn test:playwright:env demo -c playwright.integration.config.ts

# ITHC
TEST_URL=https://manage-case.ithc.platform.hmcts.net/ yarn test:playwright:integration

# Direct Playwright run without the load-profile wrapper
yarn test:playwright:integration:raw
```

### Odhin report locations

- API: `functional-output/tests/api_functional/odhin-report/xui-playwright-api.html`
- Integration: `functional-output/tests/playwright-integration/odhin-report/xui-playwright-integration.html`
- E2E: `functional-output/tests/playwright-e2e/odhin-report/xui-playwright-e2e.html`

Odhin dashboard notes:

- The dashboard now groups the former file summary by Playwright feature folder, for example `caseFileView`, `caseLinking`, `accessRequests`, and `hearings`.
- API, integration, and E2E reports now share the adaptive Odhin wrapper, so grouped feature summaries and inline grouped status are applied consistently across suites.
- The report stays single-page: grouped feature status is rendered directly under `Run info` instead of generating a separate drilldown page.

### Notes

- Replace `"My tasks"` with the exact test name, unique substring, or regex.
- For LOCAL runs, set `TEST_URL=http://localhost:3000`.
- For AAT or demo, use the environment launcher so the config and helpers receive the same settings.

---

## Secrets and Env Population (Key Vault)

Use Key Vault tagged secrets to generate `.env.aat` and `.env.demo` for local Playwright runs. Both files are ignored by Git. If a required setting is unavailable, refresh fails and preserves the existing file.

- Template file: `playwright_tests_new/.env.example`
- Script wrapper: `scripts/populate-playwright-env-from-keyvault.sh`
- Underlying helper: `@hmcts/playwright-common/dist/scripts/get-secrets.js`

Tagging rule in Azure Key Vault:

- Set `tags.e2e=<ENV_VAR_NAME>` on each secret you want written into the selected environment file.

Supported commands:

```bash
# AAT
yarn env:populate:playwright:aat

# DEMO
yarn env:populate:playwright:demo

# Generic form (env + custom profile output file)
yarn env:populate:playwright aat .env.aat
```

Run `yarn test:playwright:env aat`, `yarn test:playwright:env demo`, or `yarn test:playwright:env local` with suite arguments to load the corresponding profile. Local mode requires `.env.local` or an explicit `PW_ENV_FILE` whose `TEST_ENV=local`; it rejects AAT/demo files.

CI does not read checked-out environment files. Jenkins loads Azure Key Vault secrets directly in `Jenkinsfile_CNP` and `Jenkinsfile_nightly`; `Jenkinsfile_parameterized` is a legacy deployment/report pipeline and is outside the AAT/demo launcher contract.

Dynamic-user keys now available in Key Vault (`rpx-aat`, `rpx-demo`) and populated via tags:

- `ORG_USER_ASSIGNMENT_USERNAME`
- `ORG_USER_ASSIGNMENT_PASSWORD`
- `IDAM_SOLICITOR_USER_PASSWORD`
- `IDAM_CASEWORKER_DIVORCE_PASSWORD`
- `ORG_USER_ASSIGNMENT_CLIENT_ID`
- `ORG_USER_ASSIGNMENT_CLIENT_SECRET`
- `ORG_USER_ASSIGNMENT_OAUTH2_SCOPE`
- `ORG_USER_ASSIGNMENT_EXPECTED_EMAIL`
- `ORG_USER_ASSIGNMENT_REDIRECT_URI`
- `ORG_USER_ASSIGNMENT_UI_USER`
- `ORG_USER_ASSIGNMENT_USER_ROLES`
- `PW_DYNAMIC_ORGANISATION_MODE`
- `PW_DYNAMIC_ORGANISATION_RUN_ID`
- `PW_DYNAMIC_ORGANISATION_NAME_PREFIX`
- `PW_DYNAMIC_ORGANISATION_CACHE_DIR`
- `PW_DYNAMIC_ORGANISATION_ACTIVE_TIMEOUT_MS`
- `PW_DYNAMIC_ORGANISATION_ACTIVE_POLL_INTERVAL_MS`
- `MANAGE_ORG_API_PATH`
- `RD_PROFESSIONAL_API_PATH`
- `WA_SOLICITOR_USERNAME`
- `WA_SOLICITOR_PASSWORD`
- `PW_IAC_CASEOFFICER_R1_EMAIL`
- `PW_IAC_CASEOFFICER_R1_PASSWORD`
- `PW_IAC_JUDGE_WA_R1_EMAIL`
- `PW_IAC_JUDGE_WA_R1_PASSWORD`
- `PW_E2E_MANAGE_TASKS_USER`
- `PW_E2E_MANAGE_TASKS_EMAIL`
- `PW_E2E_MANAGE_TASKS_PASSWORD`
- `FPL_GLOBAL_SEARCH_USERNAME`
- `FPL_GLOBAL_SEARCH_PASSWORD`

These are populated from Key Vault using the same `e2e=<ENV_VAR_NAME>` tag convention.

Notes:

- Local dynamic-user creation requires F5 VPN (AAT/DEMO private services).
- Value added: dynamic solicitor-style setup now provisions an approved organisation for the framework run, creates solicitor users inside that organisation, validates the role/readiness contract, and records setup timings. This removes the shared static-organisation capacity risk while keeping one approved organisation reused across parallel workers in the same run.
- This framework does not create live Work Allocation tasks. A previous experimental `@e2e-live-wa` lane was removed because local validation failed before the browser journey when Manage Org invite returned `403` with `{"message":"Internal Server Error"}`. Reintroduce live WA task materialisation only in a separate PR with direct AAT proof.
- `@e2e-manage-tasks` uses live seeded Work Allocation data and is included in the default E2E run. Override the user with `PW_E2E_MANAGE_TASKS_USER` or with `PW_E2E_MANAGE_TASKS_EMAIL` and `PW_E2E_MANAGE_TASKS_PASSWORD` when validating a different WA identity.
- Dynamic solicitor-style users create or reuse one run-scoped approved organisation. The static `TEST_SOLICITOR_ORGANISATION_ID` fallback has been retired.
- `PW_DYNAMIC_ORGANISATION_MODE` is optional and only supports `dynamic`. Deprecated `static` and `auto` values fail fast so CI cannot silently fall back to a shared organisation.
- Set `PW_DYNAMIC_ORGANISATION_RUN_ID` in CI to keep parallel workers in the same framework run on one approved organisation. If it is unset, the resolver falls back to standard CI run identifiers in this order: `GITHUB_RUN_ID`, Jenkins `BUILD_TAG`, Jenkins `JOB_NAME` + `BUILD_NUMBER`, Jenkins `JOB_BASE_NAME` + `BUILD_NUMBER`, `BUILD_ID`, `BUILD_NUMBER`, Azure `BUILD_BUILDID`/`BUILD_BUILDNUMBER`, `CI_PIPELINE_ID`, then `PW_TEST_RUN_ID`. Local runs without CI markers use a process-run `local-<parent-pid>` identifier instead of the shared literal `local`; CI runs with no recognised unique identifier fail fast instead of sharing a local organisation.
- Approval uses the existing RD Professional internal approval endpoint. If RD Professional approval is unavailable, setup fails before dynamic users are created.
- Dynamic organisation resolution only reuses a cached entry when its cache key matches the current run. The cache records `approvalStrategy`, per-stage timings, `totalElapsedMs`, create/approve statuses, and poll attempts, so a run that enables this feature records the setup-time impact alongside the existing dynamic user provisioning attempts.
- The organisation lock wait is finite: by default it allows the active-poll timeout plus 60 seconds for earlier provisioning. A valid owner can still be working when a waiter times out; the waiter fails without replacing the lock. Set `PW_DYNAMIC_ORGANISATION_LOCK_TIMEOUT_MS` for runs whose preliminary provisioning needs longer.
- Do not commit `.env`.

### AM roles for top navigation

Some EXUI top-navigation entries are now controlled by Access Management (AM) roles instead of the older IDAM-only role names. In practice, a user needs two pieces of data before the app will show entries such as **My work** or **Search**:

- `userInfo.roles` must include the configured menu role, for example `hmcts-legal-operations`, `hmcts-admin`, `hmcts-ctsc`, or `hmcts-judiciary`.
- `roleAssignmentInfo` must include a matching AM assignment with a supported `jurisdiction`, `roleCategory`, and `roleType`.

The Playwright dynamic-user flow does not create those AM assignments. It creates or updates the IDAM/SIDAM account, then assigns the user into a professional organisation through PRD/manage-org APIs. That is enough for solicitor-style journeys, but it does not write `/am/role-assignments`, so it cannot by itself make an EXUI staff or judicial user eligible for the new AM-backed menu entries.

For integration tests, keep the AM role contract inside the mocked `/api/user/details` response. Use `playwright_tests_new/integration/helpers/amRoleAssignmentMock.helper.ts` when a route helper needs a staff or judicial AM menu role. The helper keeps the important parts together:

```ts
{
  roleName: 'hmcts-legal-operations',
  roleCategory: 'LEGAL_OPERATIONS',
  roleType: 'ORGANISATION',
  jurisdiction: 'IA',
  substantive: 'Y'
}
```

For work-filter tests, prefer `ensureSupportedAMRoleAssignment(...)` instead of adding a new service row by hand. It enriches an existing organisation assignment where possible, so the navigation guard is satisfied without changing the service list the filter scenario is trying to prove.

For live preview or E2E evidence, use a pre-seeded static user with known AM organisation assignments. Adding live AM assignment writes to dynamic provisioning would need privileged AM credentials, cleanup, idempotency, and parallel-worker controls, so it should be handled as a separate governed task rather than hidden in the normal dynamic-user path.

---

## Request Headers and Auth Helpers

Most tests should use the shared fixtures and helpers rather than building auth headers by hand.

### API Functional Headers

The `node-api` fixture in `api/fixtures.ts` creates `ApiClient` instances backed by Playwright request contexts.

- `apiClient` authenticates as the default `solicitor` role.
- `anonymousClient` sends no storage state and is used for unauthenticated checks.
- `apiClientFor(role)` creates authenticated clients for supported API roles such as `solicitor`, `waSolicitor`, `caseOfficer_r1`, and `caseOfficer_r2`.
- Every API client sets `Content-Type: application/json`.
- Every API client sets `X-Correlation-Id` to a UUID for traceability.
- Set `API_AUTO_XSRF=true` or `API_AUTH_AUTO_XSRF=true` to automatically add `X-XSRF-TOKEN` from the stored `XSRF-TOKEN` cookie for authenticated API clients.
- For action endpoints that require XSRF, prefer `withXsrf(role, async (headers) => ...)` from `api/utils/apiTestUtils.ts`; this ensures storage state exists, reads the cookie, and passes `{ 'X-XSRF-TOKEN': token }` only when present.

### API Authentication Flow

`api/utils/auth.ts` creates storage state under `.sessions/` and refreshes it when stale.

- Token bootstrap is attempted when `IDAM_SECRET`, `IDAM_WEB_URL`, `IDAM_TESTING_SUPPORT_URL`, and `S2S_URL` are available.
- Token bootstrap sends `Authorization: Bearer <idam-token>` and `ServiceAuthorization: Bearer <s2s-token>`, then touches `auth/login` and `auth/isAuthenticated` so the EXUI gateway establishes cookies.
- If token bootstrap is unavailable or fails, the helper falls back to the `/auth/login` form flow.
- Set `API_AUTH_MODE=form` or `API_USE_TOKEN_LOGIN=false` to force form login.
- Storage state files use `api-<env>-<role>.storage.json` and lock files use `api-<env>-<role>.lock`.

### Dynamic Organisation and User Setup Headers

Dynamic solicitor-style setup uses `E2E/utils/professional-user/runtime.ts`.

- `buildHeaders()` sends `Authorization: Bearer <assignment-token>`.
- It sends `ServiceAuthorization: Bearer <s2s-token>` when a service token is available.
- It sends `x-user-roles` when assignment roles are resolved.
- The headers also include `accept: application/json` and `content-type: application/json`.

---

## Pipeline Execution and Reporting

The AAT/demo functional pipeline behavior is defined in `Jenkinsfile_CNP` and `Jenkinsfile_nightly`. `Jenkinsfile_parameterized` remains a legacy deployment/report pipeline and does not provide the AAT/demo profile selector.

### Selecting accessibility engines in Jenkins

On **Build with Parameters**, use these fields for the Playwright accessibility pack:

- `ACCESSIBILITY_PW_INCLUDE_ENGINES` accepts engine names separated by commas. Leave it blank for the default selection, or enter `all,reflow` to add reflow to the default scans. Reflow includes horizontal scrolling and the text-resize findings for shrunken text and missing controls.
- `ACCESSIBILITY_PW_EXCLUDE_ENGINES` skips named engines, for example `keyboard,visual-states`. Exclusions win when an engine appears in both fields. Some scenarios add required engines to the include list. Name a required engine in the exclude field to skip it for that build.

Supported engines are `axe`, `wave-like`, `screen-reader`, `lighthouse`, `keyboard`, `visual-states`, and `reflow`. Each page runs the selected engines it supports. Scenario-level assertions, such as the case-list checkbox assertions, still run independently of the engine selection.

### Selecting accessibility engines in Jenkins

On **Build with Parameters**, use these fields for the Playwright accessibility pack:

- `ACCESSIBILITY_PW_INCLUDE_ENGINES` accepts engine names separated by commas. Leave it blank for the default selection, or enter `all,reflow` to add reflow to the default scans. Reflow includes horizontal scrolling and the text-resize findings for shrunken text and missing controls.
- `ACCESSIBILITY_PW_EXCLUDE_ENGINES` skips named engines, for example `keyboard,visual-states`. Exclusions win when an engine appears in both fields. Some scenarios add required engines to the include list. Name a required engine in the exclude field to skip it for that build.

Supported engines are `axe`, `wave-like`, `screen-reader`, `lighthouse`, `keyboard`, `visual-states`, and `reflow`. Each page runs the selected engines it supports. Scenario-level assertions, such as the case-list checkbox assertions, still run independently of the engine selection.

### CNP Pipeline

- Runs after Preview and AAT smoke stages.
- Executes API, integration, and E2E functional suites in parallel with `failFast: false` so sibling suite reports still publish if one suite fails.
- API runs `yarn test:api:pw:raw` with `FUNCTIONAL_TESTS_WORKERS=6`.
- Integration runs `yarn test:playwright:integration:raw -- --workers=<n>` through `INTEGRATION_PW_PROFILE_RUNS`; default is `workers=7`.
- E2E runs `yarn test:playwrightE2E:raw` with `FUNCTIONAL_TESTS_WORKERS=7`.
- In a PR job, use **Build with Parameters** to choose the Playwright suites:
  - Leave both accessibility checkboxes clear for **Standard** (Smoke, API, Integration and E2E).
  - Check `RUN_PLAYWRIGHT_ACCESSIBILITY_ONLY` for **Accessibility only**. This skips all four standard Playwright suites and takes precedence if both boxes are checked.
  - Check only `INCLUDE_PLAYWRIGHT_ACCESSIBILITY` to run the accessibility pack after the standard suites. The accessibility pack remains report-only.
- The `RUN_PLAYWRIGHT_ACCESSIBILITY_ONLY` checkbox also applies to AAT and continues to select accessibility-only functional suites for AAT.
- CNP exposes tag include/exclude parameters for API, E2E, and integration, plus `PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES`.

### Nightly Pipeline

- Scheduled on `master` on weekdays by `Jenkinsfile_nightly`.
- Installs and verifies all Playwright browsers.
- Runs API, integration, cross-browser E2E, and accessibility in parallel with `failFast: false`.
- API runs `yarn test:api:pw:coverage:raw`.
- Integration uses the same profile matrix as CNP; default is `workers=7`.
- Cross-browser E2E runs `yarn test:crossbrowser:raw` with `E2E_PW_INCLUDE_TAGS=@nightly` and `E2E_PW_EXCLUDED_TAGS_OVERRIDE=@none`.
- Accessibility runs by default and is report-only unless strict mode is enabled.

### Parameterized Pipeline

- `Jenkinsfile_parameterized` mostly publishes legacy functional reports.
- The Playwright accessibility pack can be run manually with `RUN_PLAYWRIGHT_ACCESSIBILITY=true`.
- When enabled, it writes JUnit to `functional-output/tests/playwright-accessibility/playwright-accessibility-junit.xml` and publishes `functional-output/tests/playwright-accessibility/odhin-report/xui-playwright-accessibility.html`.

### Published Reports and Artifacts

| Suite               | Local/CI report file                                                                                                                                                                                                                            | Jenkins publish name examples                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| API                 | `functional-output/tests/api_functional/odhin-report/xui-playwright-api.html`                                                                                                                                                                   | `PREVIEW API Functional Test`, `AAT API Functional Test`, `Nightly API Functional Test`                    |
| Integration         | `functional-output/tests/playwright-integration/odhin-report/<profile>/xui-playwright-integration.html` in CI profile runs; default local path is `functional-output/tests/playwright-integration/odhin-report/xui-playwright-integration.html` | `PREVIEW Playwright Integration Tests`, `AAT Playwright Integration Tests`, `Playwright Integration Tests` |
| E2E                 | `functional-output/tests/playwright-e2e/odhin-report/xui-playwright-e2e.html`                                                                                                                                                                   | `PREVIEW Playwright E2E`, `AAT Playwright E2E`, `Nightly Playwright E2E Cross Browser`                     |
| Accessibility       | `functional-output/tests/playwright-accessibility/odhin-report/xui-playwright-accessibility.html`                                                                                                                                               | `PREVIEW Playwright Accessibility`, `Nightly Playwright Accessibility Test Report`                         |
| Load profile        | `functional-output/tests/playwright-integration/load-profile/ci/load-profile.html` in CNP/nightly parent monitoring                                                                                                                             | `PREVIEW CI System Load`, `AAT CI System Load`, `Nightly CI System Load`                                   |
| Failure diagnostics | `functional-output/tests/playwright-diagnostics/failure-data/**/*` copied from `test-results/**/failure-data.json` and `failure-context.json`; `test-results/**/trace.zip` and screenshots for failed or timed-out browser tests                | Archived as Jenkins artifacts                                                                              |

### Accessibility remediation pack

Accessibility report finalization also writes `ACCESSIBILITY_FIX_INSTRUCTIONS.md` and
`accessibility-findings.json` beside the Odhín HTML, with download links at the top
of the report. This applies to nightly and on-demand runs using the existing
reporter/wrapper; other reports without accessibility evidence are unchanged.

Download both files and the relevant evidence, then explicitly ask Codex to follow
the instructions in the owning repository. The JSON groups candidate findings by
feature, persona/language/setup, rule family and selector while retaining page
states and detector evidence. Groups are investigation candidates, not confirmed
root causes or a count of PRs. Reported violations, known findings, incomplete
results, scanner failures and unreachable pages remain distinct.

The controlled instructions require reproduction against current source, ownership
checks, regression proof, repository checks and human review before merge. They
generate no fixes or PRs automatically and make no model/API calls. Captured report
content is untrusted evidence. Raw DOM and messages are omitted; sensitive selector
values are redacted and only existing regular local evidence files are linked.
Build provenance is explicitly unknown where the manifest does not record it; bind
the pack to the original build and tested commit before changing code. Automated
and heuristic results do not establish WCAG conformance or replace assistive
technology testing.

Run the generator's browser-free checks with:

```bash
node --test playwright_tests_new/common/reporters/accessibility-remediation.test.cjs
```

The wrapper commands `test:api:pw`, `test:playwrightE2E`, `test:crossbrowser`, and `test:playwright:integration` also create local System Load reports through `scripts/playwright-load-monitor.js`. Raw CI commands rely on the parent Jenkins load monitor instead.

---

## Functional Test Structure and Ways of Working

- Keep API functional specs in `playwright_tests_new/api/` and name them `*.api.ts`.
- A skipped test makes a successful `node-api` run fail. Required setup should surface an actionable error.
- Keep fake-driven support tests in `playwright_tests_new/api/unit/` and name them `*.unit.api.ts`.
- Keep integration specs in `playwright_tests_new/integration/test/<feature>/` with `.positive.spec.ts` and `.negative.spec.ts` naming where the feature has both success and error-path coverage.
- Keep integration mock builders and route helpers under `integration/mocks/` and `integration/helpers/`.
- Keep E2E specs in `playwright_tests_new/E2E/test/<feature>/`.
- Keep E2E page objects under `E2E/page-objects/pages/exui/`; avoid hiding test data creation inside page objects.
- Prefer role/session helpers (`ensureSession`, `apiClient`, `apiClientFor`, `withXsrf`, dynamic-user fixtures) over inline login or inline request-auth setup.
- Tag tests with the suite tag plus a feature tag, for example `@e2e @e2e-search-case`, `@integration @integration-search-case`, or `@svc-work-allocation`.
- Use the `*_PW_INCLUDE_TAGS` and `*_PW_EXCLUDED_TAGS_OVERRIDE` env vars for repeatable filtering; use `@none` to clear repo defaults for one run.
- Prefer `data-testid` selectors and Playwright CSS classes.
- Use `@hmcts/playwright-common` table utilities for table assertions.
- Do not commit `.env`, `.sessions/`, `test-results/`, or generated `functional-output/` reports.
- When triaging failures, open the failed test's details and expand its **Failed test triage** block. It shows the observed classification, retry, source location, project, actionable signal, hypothesis label, and next checks alongside the raw Playwright error, trace, and screenshots.
- Then inspect the bounded `failure-context.json` attachment for facts versus hypotheses. It is redacted by default and must not be treated as a substitute for approved restricted trace/screenshot handling.
- Use `failure-data.json`, attached API logs, and session/dynamic-user provisioning evidence for supporting detail before changing retries or worker counts.

---

## Dynamic User and API Case Setup Flows

These diagrams show the two main setup paths that confuse new testers most often:

- dynamic user creation for solicitor-style E2E journeys
- API-driven case generation before an E2E or integration flow starts

### Dynamic User Creation

```mermaid
sequenceDiagram
    autonumber
    actor Spec as E2E Spec / Fixture
    participant Session as dynamicSolicitorSession
    participant Roles as provisionRoleResolution
    participant Org as dynamicOrganisationResolver
    participant Retry as dynamicProvisioningFlow
    participant Users as ProfessionalUserUtils
    participant IDAM as IDAM / SIDAM
    participant PRDOrg as RD Professional organisation APIs
    participant PRD as Org Assignment APIs
    participant Probe as propagationProbe
    participant Runtime as runtimeUserCredentials
    participant EXUI as EXUI readiness check

    Spec->>Session: provisionDynamicSolicitorForAlias(alias, roleContext)
    Session->>Org: resolve run-scoped dynamic organisation id
    Org->>PRDOrg: create, approve, and poll ACTIVE
    Org-->>Session: dynamic organisation id
    Session->>Roles: resolveProvisionRoleNamesForAlias(...)
    Roles-->>Session: resolved role names
    Session->>Retry: provisionUserWithRetries(...)
    Retry->>Users: createSolicitorUserForOrganisation(...)
    Users->>IDAM: create/update account + ensure active
    IDAM-->>Users: user id + credentials
    Users->>Probe: waitForUserPropagationFlow(user)
    Probe-->>Users: verified / degraded outcome
    Users->>PRD: assignUserToOrganisationFlow(...)
    PRD-->>Users: organisation assignment result
    Users-->>Retry: created user + cleanup handles
    Retry-->>Session: provisioned user
    Session->>Runtime: publish runtime credentials for alias
    Session->>EXUI: waitForExuiUserPropagation(...)
    EXUI-->>Session: user can reach target journey
    Session-->>Spec: provisioned session handle + cleanup
```

### API Case Generation

```mermaid
sequenceDiagram
    autonumber
    actor Spec as E2E Spec / Fixture
    participant Setup as caseSetup
    participant Registry as payload registry
    participant Template as payload template
    participant Auth as API auth / caseworker access
    participant CCD as CCD APIs
    participant UI as UI fallback journey

    Spec->>Setup: setupCaseForJourney(journey, options)
    Setup->>Registry: buildCasePayloadFromTemplate(...)
    Registry->>Template: apply journey template + overrides
    Template-->>Registry: final CCD payload
    Registry-->>Setup: payload + metadata
    Setup->>Auth: resolve tokens / jurisdiction ids / case type ids
    Auth-->>Setup: authenticated request context
    Setup->>CCD: createCaseViaApi(...) or createCaseViaDirectCcdApi(...)
    CCD->>CCD: validate event + submit create event
    CCD-->>Setup: case id / case number
    alt API path succeeds
        Setup-->>Spec: SetupCaseResult(caseNumber, caseId, setupMode=api)
    else API path unavailable or unsuitable
        Setup->>UI: run journey-specific UI setup
        UI-->>Setup: created case number
        Setup-->>Spec: SetupCaseResult(caseNumber, setupMode=ui)
    end
```

### Reading the Diagrams

- Dynamic-user provisioning starts in `dynamicSolicitorSession.ts` and delegates most heavy lifting into `dynamicProvisioningFlow.ts`, `professional-user.utils.ts`, and the extracted `professional-user/` collaborators.
- API case setup starts in `caseSetup.ts` and uses `payloads/registry.ts` plus the journey templates under `E2E/utils/test-setup/payloads/templates/`.
- The returned case number or runtime user credentials are then consumed by the spec or fixture layer, not hidden inside the page objects.
- Provisioning failures should be triaged from the recorded attempt diagnostics before changing retry policy. The terminal `DynamicProvisioningError` includes every attempt, duration, retryability decision, and last error, and the fixture attaches the same attempt history to the test evidence.

---

## Playwright Support Unit Tests

Unit-style tests for Playwright support code live under `playwright_tests_new/api/unit/` and run on the existing `node-api` project. Use this layer for pure helpers, policy resolution, and fake-driven orchestration that does not need a real browser journey.

Examples include:

- `playwright_tests_new/api/unit/create-case.flow.unit.api.ts`
- `playwright_tests_new/api/unit/data-loss-scenarios.unit.api.ts`
- `playwright_tests_new/api/unit/dynamic-solicitor-session.unit.api.ts`
- `playwright_tests_new/api/unit/dynamic-user.pure.unit.api.ts`
- `playwright_tests_new/api/unit/dynamic-user.orchestration.unit.api.ts`
- `playwright_tests_new/api/unit/dynamic-user.runtime.unit.api.ts`

### Running Unit Tests

```bash
# Run all Playwright support unit tests
PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit

# Run one unit-test file
PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit/dynamic-user.pure.unit.api.ts

# Run one unit test by title
PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit -g "resolveSolicitorRoleStrategy"
```

### Data Loss Scenario Coverage

The historical data-loss coverage map for `EXUI-848`, `EXUI-811`, `EXUI-433`, `EXUI-942`, and `EXUI-702` lives in `E2E/utils/test-setup/dataLossScenarioMatrix.ts`.

- `EXUI-848`, `EXUI-811`, `EXUI-433`, and `EXUI-942` are covered by the tagged create-case E2E journey `@e2e-data-loss`, which creates a fresh Divorce PoC case and asserts the Data and History tab values after submit.
- `EXUI-702` is deliberately marked as follow-up until the NoC owning mock contract is agreed, because closing that path needs an API-required NoC route-backed scenario rather than a looser UI-only assertion.
- `playwright_tests_new/api/unit/data-loss-scenarios.unit.api.ts` fails if any historical ticket loses its case type, setup route, protected tabs, protected fields, or assertion layer mapping.

### Placement Rules

- Keep unit tests for `playwright_tests_new` support code inside `playwright_tests_new/`.
- Prefer `playwright_tests_new/api/unit/` for fake-driven tests that exercise Playwright support modules without a browser journey.
- Do not add separate runners or support harnesses under `api/test/` for this layer unless there is an exceptional documented reason.

---

## API Tests

API tests are located in `playwright_tests_new/api/` and run on the Playwright `node-api` project. The root `yarn test:api` script is a compatibility command that also runs this project.

The standard API suite includes the owned Work Allocation task lifecycle on AAT and EXUI Preview. Other API targets exclude only this spec during test selection. The lifecycle uses the private AAT workflow service. Connect to the F5 VPN, populate the checkout's AAT `.env`, then run:

```bash
yarn env:populate:playwright:aat
TEST_URL=https://manage-case.aat.platform.hmcts.net \
  node --env-file=.env node_modules/@playwright/test/cli.js test \
  --project=node-api playwright_tests_new/api/action-work-allocation.api.ts --workers=1
```

The fixture accepts an approved AAT workflow endpoint via `SERVICES_WA_WORKFLOW_API_URL` or its legacy alias `WA_WORKFLOW_API_URL`. It uses the private AAT service when both settings are empty.

### Prerequisites

- Node 20+, Yarn installed
- Environment variables:
  - `TEST_URL` (e.g. `https://manage-case.aat.platform.hmcts.net/`)
  - `TEST_ENV` (`aat`/`demo`)
  - IDAM/S2S endpoints used by `@hmcts/playwright-common`: `IDAM_WEB_URL`, `IDAM_TESTING_SUPPORT_URL`, `S2S_URL`, optional `S2S_SECRET`
- User credentials are resolved from `api/utils/apiTestRuntimeConfig.ts` for the selected `TEST_ENV`
- From your laptop, use `yarn test:playwright:env <aat|demo> --project=node-api` to run against the selected remote environment.
- For a locally running application, use `yarn test:playwright:env local --project=node-api --grep-invert @wa-action`. The owned WA task lifecycle requires AAT or Demo services and is excluded from this local command. Configure the local profile for the other downstream services required by the selected tests.
- The selected profile file must match the requested mode.

### Running API Tests

```bash
# Run only Playwright support unit tests
PLAYWRIGHT_SKIP_INSTALL=true yarn playwright test --project=node-api playwright_tests_new/api/unit

# Smoke the API suite
yarn test:api:pw

# Capture raw V8 coverage + Playwright attachments
yarn test:api:pw:coverage
```

### API Service Tag Filtering

- API suites are tagged per downstream service using Playwright tags (for example `@svc-ccd`, `@svc-work-allocation`).
- Default excluded tags are read from `playwright_tests_new/api/service-tag-filter.json` (`excludedTags` array).
- Override excludes at runtime with `API_PW_EXCLUDED_TAGS_OVERRIDE`.
- Optionally run only selected service tags with `API_PW_INCLUDE_TAGS`.
- Tag inputs accept comma or space separated values, with or without `@`.
- Set `API_PW_EXCLUDED_TAGS_OVERRIDE=@none` to clear repo defaults for one run.
- Jenkins exposes these as string parameters with the same names.
- Key Vault-backed global exclusions are additive through `PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS`; see [`docs/playwright-global-exclusions.md`](../docs/playwright-global-exclusions.md).

```bash
# Exclude one service for this run (overrides file excludes)
API_PW_EXCLUDED_TAGS_OVERRIDE=@svc-ccd yarn test:api:pw

# Run only work allocation API tests
API_PW_INCLUDE_TAGS=@svc-work-allocation yarn test:api:pw:coverage

# Ignore file-level excludes for this run
API_PW_EXCLUDED_TAGS_OVERRIDE=@none yarn test:api:pw
```

### API Test Parallelism

- API, E2E, and local integration defaults are controlled by each Playwright config unless `FUNCTIONAL_TESTS_WORKERS` is set
- Jenkins pins `FUNCTIONAL_TESTS_WORKERS=6` for API and `FUNCTIONAL_TESTS_WORKERS=7` for E2E/cross-browser E2E; CNP/nightly integration profiles default to 7 workers, subject to the active session-pool safety cap
- The worker defaults keep the XUI 8CPU Jenkins agent below full per-suite saturation while leaving integration as the longest lane; monitor preview/AAT backend behaviour through the published Odhín and CI System Load reports
- Jenkins runs API, integration, and E2E in parallel report-gathering mode: a failed suite fails its branch, but sibling suites continue so their Odhín and load reports are still published
- Locally, the same suite defaults apply; override with `FUNCTIONAL_TESTS_WORKERS` or the Playwright `--workers` flag

### Playwright Load Profiling

The standard API, E2E, cross-browser E2E, and integration commands run through the load-profile wrapper by default. The wrapper samples the local/Jenkins host while the run is executing and writes a standalone **System Load** profile. Jenkins publishes that profile as a separate HTML report instead of adding it to Odhín.

```bash
# Run integration with a host-load profile and explicit workers
yarn test:playwright:integration -- --workers=7

# Backwards-compatible alias
yarn test:playwright:integration:profile -- --workers=7
```

Artifacts:

- API Odhín report: `functional-output/tests/api_functional/odhin-report/xui-playwright-api.html`
- E2E Odhín report: `functional-output/tests/playwright-e2e/odhin-report/xui-playwright-e2e.html`
- Integration Odhín report: `functional-output/tests/playwright-integration/odhin-report/xui-playwright-integration.html`
- API standalone chart: `functional-output/tests/api_functional/odhin-report/load-profile/load-profile.html`
- E2E standalone chart: `functional-output/tests/playwright-e2e/odhin-report/load-profile/load-profile.html`
- Integration standalone chart when using the default local wrapper: `functional-output/tests/playwright-load-profile/load-profile.html`
- Integration raw samples when using the default local wrapper: `functional-output/tests/playwright-load-profile/samples.json`
- Integration summary when using the default local wrapper: `functional-output/tests/playwright-load-profile/summary.json`
- Jenkins parent CI load profile: `functional-output/tests/playwright-integration/load-profile/ci/load-profile.html`

Useful controls:

- `PW_LOAD_PROFILE_INTERVAL_MS=1000` changes the sample interval
- `PW_LOAD_PROFILE_OUTPUT=<path>` changes the artifact folder
- `PW_LOAD_PROFILE_EVENTS_FILE=<jsonl-or-json>` overlays external start/finish markers on the load chart

Jenkins CNP and nightly integration stages use `INTEGRATION_PW_PROFILE_RUNS` to control the integration worker profile. The default is:

```text
workers=7
```

Use `INTEGRATION_PW_WORKERS=<n>` on Jenkins to run a targeted integration profile instead of the default `INTEGRATION_PW_PROFILE_RUNS` value. CNP and nightly publish one **CI System Load** HTML report for the Jenkins run after checkout. They write checkout, install, build, browser install, report publishing, API, E2E, and integration stage markers to the profile event file so the report can show which stage was running when CPU, load, or memory changed. Functional suite fan-out is parallel with `failFast=false` so one failed suite does not prevent the remaining suite reports from being collected. Jenkins defaults do not shard integration because split shard reports make diagnosis harder.

The wrapper always marks the wrapped command start and finish on the chart. To show API, E2E, and integration boundaries on one timeline, run a monitor across the parent pipeline window or write shared JSONL events into `PW_LOAD_PROFILE_EVENTS_FILE`:

```json
{"label":"API","type":"start","timestamp":"2026-04-30T09:00:00.000Z"}
{"label":"API","type":"finish","timestamp":"2026-04-30T09:06:30.000Z"}
{"label":"E2E","type":"start","timestamp":"2026-04-30T09:00:20.000Z"}
{"label":"E2E","type":"finish","timestamp":"2026-04-30T09:18:10.000Z"}
{"label":"Integration","type":"start","timestamp":"2026-04-30T09:01:00.000Z"}
{"label":"Integration","type":"finish","timestamp":"2026-04-30T09:13:45.000Z"}
```

Treat the profile as capacity evidence. If failures appear while CPU, load/core, or memory are saturated, reduce workers or shard. If load is healthy, investigate the test/app contract instead of masking the failure with more retries.

### API Authentication Model

- **Default behavior**: `utils/auth.ts` attempts token/S2S login using `IdamUtils.generateIdamToken` (password grant) plus `ServiceAuthUtils.retrieveToken`
- **Fallback**: If token bootstrap fails or env vars are absent, falls back to `/auth/login` form flow and caches storage state under `.sessions/api-<env>-<role>.storage.json`
- **Required for token bootstrap**: `IDAM_WEB_URL`, `IDAM_TESTING_SUPPORT_URL`, `IDAM_SECRET`, and `S2S_URL`; `IDAM_CLIENT_ID`/`SERVICES_IDAM_CLIENT_ID` defaults to `xuiwebapp`, and `S2S_MICROSERVICE_NAME`/`MICROSERVICE` defaults to `xui_webapp`
- **XSRF handling**: Set `API_AUTO_XSRF=true` to auto-inject the `X-XSRF-TOKEN` header from stored cookies
- **Correlation IDs**: Every API client request context sets `X-Correlation-Id` to a UUID for traceability

### API Reports

- Primary Odhín report generated by the raw API command: `functional-output/tests/playwright-api/odhin-report/xui-playwright-api.html`
- Copied to `functional-output/tests/api_functional/odhin-report/xui-playwright-api.html` for Jenkins publishing and local wrapper consistency
- API call logs attached automatically per test as `node-api-calls.json`

### API Coverage

- `test:api:pw:coverage` wraps Playwright run in `c8` to collect V8 coverage for test code (not the Node API service)
- Server-side Node coverage stays in Mocha + c8 (`yarn coverage:node`)
- Coverage output: `./reports/tests/coverage/api-playwright`

### What API Tests Cover

- **Playwright support unit tests**: Fake-driven coverage for support modules under `playwright_tests_new/api/unit/`
- **Unauthenticated routes**: Assert 401 + `{ message: 'Unauthorized' }` body
- **Node shell**: Verify auth status, user details payload, feature flags
- **CCD/case-share**: Check jurisdictions, work-basket inputs, profiles, organizations
- **Postcode lookup**: Assert result/header structure and DPA fields
- **Work Allocation**: Locations, catalogues, task search, dashboards, negative actions, caseworker endpoints
- **Global search/ref-data**: Services, results, proxy smoke, WA/staff supported jurisdictions, role-access/AM checks

---

## E2E Tests

E2E UI tests are located in `playwright_tests_new/E2E/` and test the full user interface workflows.

### Running E2E Tests

```bash
# Run all E2E tests
yarn test:playwrightE2E

# Run specific test file
npx playwright test --config=playwright.e2e.config.ts playwright_tests_new/E2E/test/documentUpload/documentUpload.positive.spec.ts --project chromium

# Run with single worker (local development)
npx playwright test --config=playwright.e2e.config.ts --project chromium --workers=1

# Clean sessions and re-run
rm -rf .sessions && npx playwright test --config=playwright.e2e.config.ts
```

### E2E Tag Filtering

- E2E suites are tagged with `@e2e` plus feature tags such as `@e2e-search-case` and `@e2e-manage-tasks`.
- `@e2e-manage-tasks` is included by default and requires a configured WA-capable user plus seeded task data.
- Accessibility specs use `@a11y` and are excluded from default E2E unless `PLAYWRIGHT_INCLUDE_A11Y=true` or `yarn test:a11y:playwright` is used.
- Accessibility runs default to 6 workers; override with `PW_A11Y_WORKERS` when a lower local worker count is needed.
- Default excluded tags are read from `playwright_tests_new/E2E/tag-filter.json` (`excludedTags` array).
- The default exclusion list is empty: all retained functional E2E scenarios run in normal PR/master E2E, with login smoke in its separate project. `@nightly` independently selects the cross-browser subset for nightly Jenkins; it does not remove tests from normal runs.
- Override excludes at runtime with `E2E_PW_EXCLUDED_TAGS_OVERRIDE`.
- Optionally run only selected E2E tags with `E2E_PW_INCLUDE_TAGS`.
- Tag inputs accept comma or space separated values, with or without `@`.
- Set `E2E_PW_EXCLUDED_TAGS_OVERRIDE=@none` to clear repo defaults for one run.
- Jenkins exposes these as string parameters with the same names.
- Key Vault-backed global exclusions are additive through `PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS`; see [`docs/playwright-global-exclusions.md`](../docs/playwright-global-exclusions.md).
- The Civil data-loss regression is included in normal PR/master E2E. Run it alone when validating the Civil Create Case Flag data-loss path:

```bash
E2E_PW_INCLUDE_TAGS=@e2e-civil-data-loss \
E2E_PW_EXCLUDED_TAGS_OVERRIDE=@none \
yarn test:playwrightE2E:raw
```

```bash
# Run only search-case E2E tests
E2E_PW_INCLUDE_TAGS=@e2e-search-case yarn test:playwrightE2E

# Run only the V1 document-upload test
E2E_PW_INCLUDE_TAGS=@e2e-document-upload-v1 yarn test:playwrightE2E

# Ignore file-level excludes for this run
E2E_PW_EXCLUDED_TAGS_OVERRIDE=@none yarn test:playwrightE2E
```

---

## Integration Tests

Integration tests are located in `playwright_tests_new/integration/` and test Angular application integration with mocked backend APIs.

File naming convention:

- Use `<feature>.positive.spec.ts` for happy-path and expected-success coverage.
- Use `<feature>.negative.spec.ts` for validation, access-control, backend-failure, and resilience/error-path coverage.
- If a feature needs both, split the scenarios across two files rather than mixing them in one spec.

### Running Integration Tests

```bash
# Run all integration tests
yarn test:playwright:integration

# Run specific integration test file
npx playwright test --config=playwright.integration.config.ts playwright_tests_new/integration/test/caseList/caseList.positive.spec.ts

# Run the main integration project
npx playwright test --config=playwright.integration.config.ts --project=chromium

# Run only search-case integration tests via tags
INTEGRATION_PW_INCLUDE_TAGS=@integration-search-case npx playwright test --config=playwright.integration.config.ts --project=chromium

# Disable Odhin locally when you want the fastest possible run
PW_INTEGRATION_ODHIN=0 INTEGRATION_PW_INCLUDE_TAGS=@integration-search-case npx playwright test --config=playwright.integration.config.ts --project=chromium
```

### Integration Tag Filtering

- Integration suites are tagged with `@integration` plus feature tags such as `@integration-search-case` and `@integration-manage-tasks`.
- Default excluded tags are read from `playwright_tests_new/integration/tag-filter.json` (`excludedTags` array).
- Override excludes at runtime with `INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE`.
- Optionally run only selected integration tags with `INTEGRATION_PW_INCLUDE_TAGS`.
- Tag inputs accept comma or space separated values, with or without `@`.
- Set `INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE=@none` to clear repo defaults for one run.
- Jenkins exposes these as string parameters with the same names.
- Key Vault-backed global exclusions are additive through `PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS`; see [`docs/playwright-global-exclusions.md`](../docs/playwright-global-exclusions.md).

```bash
# Run only search-case integration tests
INTEGRATION_PW_INCLUDE_TAGS=@integration-search-case yarn test:playwright:integration

# Temporarily switch off manage-tasks integration tests
INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE=@integration-manage-tasks yarn test:playwright:integration

# Ignore file-level excludes for this run
INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE=@none yarn test:playwright:integration
```

Notes:

- Search-case integration specs now run in the main `chromium` project and can be isolated with `INTEGRATION_PW_INCLUDE_TAGS=@integration-search-case`
- Integration global setup validates that every selected feature tag declares its authenticated identities and that their configured credentials can be resolved. It does not log users in or create session files
- Integration workers capture sessions lazily. Concurrent non-forced requests for the same resolved identity share the filesystem lock and reuse the first successful capture. Public `sessionCapture(..., { force: true })` calls are excluded from that single-flight claim and may recapture serially; forced refresh after server-side rejection coalesces only when the internal `expectedStaleSession` fingerprint shows that another worker already replaced the rejected state. Ordered pools keep their primary identity unless IDAM explicitly rejects it. An unexplained pre-journey IDAM return receives the single same-identity retry and, if still unauthenticated, may probe one additional identity before stopping. This recovery only occurs while session capture is preparing the journey; no login recovery is performed after a test begins mutating data. Service, navigation, configuration, storage, lock, and other unknown failures do not rotate accounts.
- Integration specs continue to run on the default 7-worker `chromium` project unless `FUNCTIONAL_TESTS_WORKERS` is pinned explicitly
- Odhin remains enabled by default for integration runs, including local runs
- Local integration Odhin uses a lightweight profile by default and emits explicit finalization timing so post-test report generation is visible and bounded
- Odhin bounds runtime reporter hooks by default in every lane; override with `PW_ODHIN_RUNTIME_HOOK_TIMEOUT_MS=<ms>` or set `0` to disable the safeguard explicitly
- Local integration Odhin disables browser console capture by default; opt in with `PW_ODHIN_CONSOLE_LOG=1 PW_ODHIN_CONSOLE_ERROR=1`
- Odhin finalization progress is suppressed for quick completions and only starts printing after the grace window set by `PW_ODHIN_PROGRESS_GRACE_MS`

### Integration Test Structure

- **Tests**: `integration/test/` - Test specifications organized by feature
- **Mocks**: `integration/mocks/` - Mock response builders for API routes
- **Configuration**: Frontend mocking uses Playwright's route interception to mock backend API responses

### Mock Management

Integration tests use route interception with mock builders:

```ts
import { buildCaseListMock } from '../../mocks/caseList.mock';

// Mock API response
await page.route('**/api/cases**', async (route) => {
  await route.fulfill({
    status: 200,
    body: JSON.stringify(buildCaseListMock(124)),
  });
});
```

---

### E2E Test Structure

- **Page Objects**: `E2E/page-objects/pages/exui/` - Reusable page interaction methods
- **Utilities**: `E2E/utils/` - Table parsing, user management, configuration
- **Tests**: `E2E/test/` - Test specifications organized by feature
- **Fixtures**: `E2E/fixtures.ts` - Custom Playwright fixtures
- **Welsh Language**: Welsh language coverage now lives in `playwright_tests_new/integration/test/welshLanguage/` (removed from E2E)

### Table Parsing (Playwright Common)

Use the table parser from `@hmcts/playwright-common` for **all** tables. This avoids brittle locators and standardizes table handling across tests.

Rules:

- Prefer `tableUtils.parseDataTable()` for normal tables with headers.
- Use `tableUtils.parseWorkAllocationTable()` for WA task tables.
- Do not assert `table.length === 0` for empty tables. Empty state rows are returned as a single row.

Example:

```ts
// Case flags table
await caseDetailsPage.selectCaseDetailsTab('Flags');
const table = await tableUtils.parseDataTable(await caseDetailsPage.getTableByName('Case level flags'));
const visibleRows = table.filter((row) => Object.values(row).join(' ').trim() !== '');
expect(visibleRows.length).toBeGreaterThan(0);
```

---

## Session Management

### Overview

Browser sessions managed by `common/sessionCapture.ts` are captured lazily under `.sessions/`. E2E and integration callers of that helper deliberately share browser-session keys, while API state remains separately namespaced. Some E2E journeys use the separate UI storage helper under `test-results/storage-states/ui`.

Cached browser and API sessions are checked through `auth/isAuthenticated` before reuse. `PW_SESSION_REUSE_VALIDATION_MODE=best-effort` is the default: an unavailable validation route is logged and the unexpired cache is reused. Set `strict` when a lane must reject an unverified cached session.

Integration journeys use the configured worker count, including hearings. The hearing suite mocks user details, case data, and hearing APIs per page, so its existing authenticated sessions can be shared safely without requiring one permanent hearing-manager account per worker.

Configured `STAFF_ADMIN_1` to `STAFF_ADMIN_8` credentials are discovered automatically and distributed by Playwright `parallelIndex`. Set `STAFF_ADMIN_POOL_ENABLED=false` only when a diagnostic run must use the legacy `STAFF_ADMIN` identity exclusively.

Before a live browser lane, run `yarn test:playwright:preflight -- --require=STAFF_ADMIN,HEARING_MANAGER_CR84_ON`. It reports distinct configured identities, never secret values, and warns about inherited Node inspector settings. Add `--tag=e2e,solicitor` to report only the compatibility pools selected by those tags. Pool capacity is advisory: a configured identity can be reused across workers. Add `--strict` only when a selected lane has no configured identity at all.

State-changing live E2E journeys can opt into `identityLease` from `E2E/fixtures`. Call `await identityLease.acquire({ pool: 'PRL_SOLICITOR' })` before authentication, then use `lease.identity.userIdentifier` for session setup. Within one executor the fixture uses filesystem leases under `.sessions/identity-leases`; configure the approved cross-executor coordinator in `PW_IDENTITY_LEASE_ENDPOINT` when multiple executors share an identity pool. The fixture waits for a compatible exclusive account, always releases it in teardown, and never sends email addresses or passwords to the coordinator. Do not use this fixture for mocked integration tests or read-only journeys.

Local identity leases use an exclusive file at `<opaque-key>.lease.lock`. They never expire by file age: a live owner remains protected even if a worker pauses longer than another worker's lease TTL. The file contains only PID, host, creation time, and a random owner token; it contains no account name or credential. After a worker crashes, verify that the recorded process has stopped on the recorded host and that no active run still owns the identity before removing that exact orphan lock file. A waiting worker reports `IDENTITY_POOL_EXHAUSTED` after its configured wait limit until the orphan is removed. Drain older workers that use `proper-lockfile` before rolling out this lock format; those workers can encounter the new file but cannot safely use it as their lock directory. Coordinator leases retain their TTL and are unaffected by local orphan cleanup.

### Session Capture Storage

The shared session-capture helper and API authentication store state under `.sessions/`; the [file naming convention](#file-naming-convention) keeps browser and API state separate. E2E flows using `E2E/utils/storage-state.utils.ts` store their UI state under `test-results/storage-states/ui` instead.

**Why shared storage matters:**

- API and E2E tests often use the same underlying user credentials, but they need different storage-state files.
- With one directory and clear prefixes, stale files and lock files are easy to inspect during triage:
  - E2E/integration sessions: `{sanitised-email}-{sha256-12}.storage.json`, or `{normalised-session-key}-{sha256-12}.storage.json` when an explicit session key is provided
  - API sessions: `api-{env}-{role}.storage.json`
- Lock files coordinate workers that request the same E2E session key or the same API role.
- API and E2E do not share a single lock file and do not reuse one another's storage-state file.
- Email-derived browser-session keys canonicalise email case. Legacy files created from uppercase email variants are intentionally not migrated and are recaptured once under the canonical key.
- Explicit browser-session keys retain their exact trimmed case in the hash input. Legacy unhashed explicit-key files are not migrated because their original key cannot be proven; they are ignored and recaptured once.

### How It Works

#### 1. Lazy Loading

- Normal E2E and integration sessions are not pre-captured during global setup. Accessibility E2E runs only prewarm their configured session when `PW_A11Y_PREWARM_SESSION=true`.
- Each test specifies which user it needs via `ensureSession()` (E2E) or fixtures (API)
- Sessions are captured only when first requested
- Cached sessions are reused across tests and workers

#### 2. Session Freshness

- E2E `sessionCapture` storage defaults to **60 minutes** and can be overridden with `PW_SESSION_MAX_AGE_MS`.
- E2E UI storage helpers under `E2E/utils/session-storage.utils.ts` default to **15 minutes** and can be overridden with `PW_UI_STORAGE_TTL_MIN`.
- API storage defaults to **15 minutes** in `api/utils/auth.ts`.
- Stale storage is automatically refreshed; fresh storage is reused by later tests and workers in the same namespace.

#### 3. CI Parallel Execution (Configurable Workers per Test Suite)

- Multiple workers can safely request the same user session
- **Filesystem-based lock mechanism** prevents concurrent logins for the same user
- Locks are implemented with `proper-lockfile`
- Jenkins currently runs API and E2E with **6 workers** and integration with **7 workers** on both Preview and AAT
- When one worker logs in user X for the same E2E session key, the remaining E2E/integration workers wait for lock release and reuse that E2E storage state
- When one API worker creates `api-<env>-<role>.storage.json`, other API workers for that role wait for lock release and reuse that API storage state
- After acquiring lock, workers recheck freshness to ensure session is still valid
- `ensureSession()` intentionally avoids forced recapture so lock waiters can reuse the newly refreshed session instead of logging in again
- For `STAFF_ADMIN`, a legacy `ensureSession()` then `loadSessionCookies()` sequence uses an atomic, non-secret selection receipt scoped to the worker slot and its primary pooled account. It preserves the concrete ordered fallback identity for that sequence.
- Integration features can be targeted independently with `INTEGRATION_PW_INCLUDE_TAGS`

### Usage in E2E Tests

```typescript
import { ensureSession, loadSessionCookies } from '../../../common/sessionCapture';

test.describe('My Test Suite', () => {
  test.beforeAll(async () => {
    // Lazy capture: only log in when this test suite runs
    await ensureSession('SOLICITOR');
  });

  test.beforeEach(async ({ page }) => {
    // Load cached session cookies
    const { cookies } = loadSessionCookies('SOLICITOR');
    if (cookies.length) {
      await page.context().addCookies(cookies);
    }
    await page.goto('/');
  });

  test('should do something', async ({ page }) => {
    // Test implementation
  });
});
```

### Available User Identifiers

- `SOLICITOR` - Standard solicitor user for Private Law / civil cases
- `DIVORCE_SOLICITOR` - Divorce-entitled solicitor user for divorce create/update journeys
- `WA_SOLICITOR` - Legacy solicitor-style user. Do not use it for live Work Allocation task-list E2E; local AAT evidence showed it authenticates without `roleAssignmentInfo` and lands on Case list.
- `IAC_CASEOFFICER_R1` - Internal Work Allocation-capable user for live Available Tasks E2E when `PW_IAC_CASEOFFICER_R1_EMAIL` and `PW_IAC_CASEOFFICER_R1_PASSWORD` are populated.
- `SEARCH_EMPLOYMENT_CASE` - Employment tribunal case user
- `STAFF_ADMIN` - Administrative staff user
- `USER_WITH_FLAGS` - User with case flags enabled

### File Naming Convention

| Test Type      | User Role      | File Pattern                                        | Example                                                                |
| -------------- | -------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| **E2E**        | Any            | `{sanitised-email}-{sha256-12}.storage.json`        | `xui_auto_test_user_solicitor-mailinator.com-<sha256-12>.storage.json` |
| **E2E**        | Explicit key   | `{normalised-session-key}-{sha256-12}.storage.json` | `dynamic-solicitor-user-123-<sha256-12>.storage.json`                  |
| **API**        | solicitor      | `api-{env}-{role}.storage.json`                     | `api-aat-solicitor.storage.json`                                       |
| **API**        | caseOfficer_r1 | `api-{env}-{role}.storage.json`                     | `api-aat-caseOfficer_r1.storage.json`                                  |
| **Lock files** | Any            | `{matching-storage-key}.lock`                       | `xui_auto_test_user_solicitor-mailinator.com-<sha256-12>.lock`         |

### Parallel Suite Storage in CI

When API, E2E, and integration suites run in parallel, they write into the same `.sessions/` directory but use different filenames:

```
.sessions/
  xui_auto_test_user_solicitor-mailinator.com-<sha256-12>.storage.json
  xui_auto_test_user_solicitor-mailinator.com-<sha256-12>.lock
  api-aat-solicitor.storage.json
  api-aat-solicitor.lock
```

This gives two useful properties:

- Workers inside the same suite/role avoid duplicate logins by waiting on the matching lock.
- API and E2E storage states stay separate, so an API request context cannot accidentally consume a browser session file and vice versa.

Do not assume that an API run will reuse an E2E login. It creates or refreshes its own `api-<env>-<role>.storage.json`.

### Example Scenarios

#### Single Worker (Local Development)

```bash
npx playwright test --config=playwright.e2e.config.ts playwright_tests_new/E2E/test/documentUpload/documentUpload.positive.spec.ts --project=chromium --workers=1
```

- Logs in SOLICITOR once (~30s)
- Logs in SEARCH_EMPLOYMENT_CASE once (~30s)
- Total login time: ~60s

#### 6 Workers (Parallel Jenkins API/E2E Suites)

```bash
npx playwright test --config=playwright.e2e.config.ts --project=chromium --workers=6
```

- Worker 1 logs in SOLICITOR → stores session
- Workers 2-6 wait for lock → reuse SOLICITOR session
- Total login time per user: ~30-45s (shared across all workers)

#### 7 Workers (Integration Jenkins Suite)

```bash
npx playwright test --config=playwright.integration.config.ts --project=chromium --workers=7
```

- Worker 1 logs in SOLICITOR → stores session
- Workers 2-7 wait for lock → reuse SOLICITOR session
- Total login time per user: ~30-45s (shared across all workers)

#### Auto-Sized Workers (Local or Unpinned CI)

```bash
npx playwright test --config=playwright.e2e.config.ts --project=chromium
```

- One worker logs in SOLICITOR and stores the session
- Other workers wait for lock release and reuse the fresh session
- Total login time per user remains shared across all workers

#### Parallel Test Suites (CI Pipeline)

```bash
# Running simultaneously:
npx playwright test --config=playwright.e2e.config.ts --project=chromium --workers=6  # Preview E2E tests
npx playwright test --project=node-api --workers=6  # Preview API tests
npx playwright test --config=playwright.integration.config.ts --project=chromium --workers=7  # Preview integration tests

# AAT:
npx playwright test --config=playwright.e2e.config.ts --project=chromium --workers=6  # AAT E2E tests
npx playwright test --project=node-api --workers=6  # AAT API tests
npx playwright test --config=playwright.integration.config.ts --project=chromium --workers=7  # AAT integration tests

# Local or unpinned CI:
npx playwright test --config=playwright.e2e.config.ts --project=chromium  # E2E tests
npx playwright test --project=node-api  # API tests
```

- E2E workers share the E2E storage state for the same session key.
- API workers share the API storage state for the same role.
- Integration workers share E2E-style storage state when they use the same session helper and session key.
- API storage remains separate from the browser-session state shared by E2E and integration.

### Session Storage

Sessions are stored in `.sessions/` with filesystem-based locking. See the [file naming convention](#file-naming-convention) for the authoritative storage and lock patterns.

**Lock file behavior:**

- Created when a worker/test suite attempts to log in
- Held for the bounded browser launch, login/retry, persistence, and cleanup lifecycle
- Released after every capture outcome; release failures fail a successful capture or are attached to the original capture error
- Other E2E/integration workers poll once per second for up to 145 seconds while checking whether another worker has refreshed the target session
- After lock released, waiting workers recheck session freshness
- Waiting workers can skip lock acquisition entirely if the target session becomes fresh while they are polling
- Waiting workers skip login if session became fresh while waiting (prevents duplicate recapture storms)
- Each E2E/integration acquisition attempt uses `retries: 0`; the outer polling loop owns the 145-second wait budget
- `proper-lockfile` refreshes the lock heartbeat while an owner is healthy. Its stale threshold is longer than the maximum supported test-run lifetime, so a suspended or abruptly interrupted owner is never displaced by another worker in the same run
- If an owner is killed without running normal exit cleanup, waiting workers fail closed without another login or cooldown marker. A clean CI workspace removes the orphan for the next build; reused CI or local workspaces may require removing the orphaned `.lock` directory after confirming no test process is running
- Session publication checks for compromise reported by `proper-lockfile` immediately before atomic rename. A detected ownership loss aborts publication and does not create a session-capture cooldown marker
- API storage capture keeps its separate lock configuration in `api/utils/auth.ts`

### Implementation Details

#### E2E Session Capture ([common/sessionCapture.ts](common/sessionCapture.ts))

`common/sessionCapture.ts` is the source of truth for browser-session naming, freshness, locking, retry, cooldown, and persistence behavior.

#### API Session Capture ([api/utils/auth.ts](api/utils/auth.ts))

```typescript
// Same approach: filesystem lock + freshness check
const lockFilePath = path.join(storageRoot, `api-${cacheKey}.lock`);
const release = await lockfile.lock(lockFilePath, {/* API-specific lock configuration; see api/utils/auth.ts. */});

try {
  // Double-check freshness (another API worker or test suite may have refreshed this role)
  if (isStorageStateFresh(storagePath)) {
    return storagePath; // Reuse existing session
  }

  // Create new session via token bootstrap or form login
  await createStorageState(role);
} finally {
  await release();
}
```

### Troubleshooting

#### Dynamic Provisioning Failures

When a run fails before the browser journey starts, check the setup evidence first:

1. Open the Playwright failure attachment named `<alias>-dynamic-user-provision-attempts.json`.
2. In the Playwright HTML/Odhín artifacts, open the `failure-data.json` attachment for the failed test.
3. Read the terminal `DynamicProvisioningError` attempt diagnostics. It should show each provisioning attempt, whether it was retryable, and the final downstream error.
4. Keep the default retry policy unless the failure evidence proves that the retry budget itself is the problem.

#### Session Expired During Test

If tests fail with authentication errors:

1. Delete the `.sessions/` directory
2. Re-run tests to capture fresh sessions

```bash
rm -rf .sessions && npx playwright test --config=playwright.e2e.config.ts
```

#### Concurrent Login Issues

If multiple workers attempt to login simultaneously:

- The lock mechanism should handle this automatically
- Check logs for "Waiting for concurrent login to complete" messages
- If issues persist, reduce worker count temporarily

#### Session Not Refreshing

If a session appears stale but isn't refreshing:

1. Check session file timestamp: `ls -la .sessions/`
2. Verify the relevant freshness window has been exceeded (`PW_SESSION_MAX_AGE_MS`, `PW_UI_STORAGE_TTL_MIN`, or the API 15-minute default)
3. Manually delete specific session file to force refresh

### Best Practices

1. **Always use `ensureSession()` in `beforeAll`** - Not in `beforeEach` to avoid redundant checks.
2. **Load cookies in `beforeEach`** - Ensures each test starts with valid session
3. **Specify only required users** - Don't capture sessions you won't use
4. **Let sessions expire naturally** - Don't manually refresh unless necessary
5. **Use descriptive test names** - Helps identify which user a test requires

### Implementation Details

#### Lock Mechanism

```typescript
const LOGIN_LOCKS = new Map<string, Promise<void>>();

// Worker 1
LOGIN_LOCKS.set('login-SOLICITOR', loginPromise);
await loginPromise;

// Worker 2 (waits)
if (LOGIN_LOCKS.has('login-SOLICITOR')) {
  await LOGIN_LOCKS.get('login-SOLICITOR'); // Wait for Worker 1
  // Recheck if session is fresh after wait
}
```

#### Freshness Check

```typescript
export function isSessionFresh(
  sessionPath: string,
  maxAgeMs = 15 * 60 * 1000 // 15 minutes
): boolean {
  const stat = fs.statSync(sessionPath);
  const ageMs = Date.now() - stat.mtimeMs;
  return ageMs < maxAgeMs;
}
```

### Monitoring & Logging

Session operations are logged with structured metadata:

```json
{
  "service": "session-capture",
  "userIdentifier": "SOLICITOR",
  "operation": "ensure-session",
  "sessionPath": "/path/to/.sessions/user@example.com.storage.json"
}
```

Key operations logged:

- `session-capture` - New session being captured
- `ensure-session` - Session freshness check
- `load-session` - Loading existing session
- `persist-session` - Saving session to disk

### Configuration

Session TTL can be adjusted in `common/sessionCapture.ts`:

```typescript
// Default: 15 minutes
export function isSessionFresh(
  sessionPath: string,
  maxAgeMs = 15 * 60 * 1000 // Adjust here
);
```

---

## Key Files

### E2E Tests

- `common/sessionCapture.ts` - Session management with filesystem-based locking
- `E2E/fixtures.ts` - Test fixtures setup
- `E2E/utils/table.utils.ts` - Table parsing utilities
- `playwright.config.ts` - Playwright configuration

### API Tests

- `api/utils/auth.ts` - API authentication helper
- `api/data/testIds.ts` - Environment-driven test IDs
- `api/utils/apiTestRuntimeConfig.ts` - Runtime user credential and environment configuration

### Interactive Odhín reports

API, integration and E2E reports retain their native run metadata, steps, external attachments and failure context, with a full-width responsive dashboard. Drag a panel’s resize handle (or use its arrow keys) to resize it; adjacent panels adapt. Expand and Reset layout controls are available, together with compact view and light/dark themes.

Feature Overview expands into compact test rows with status, duration and View steps. Tests defaults to 100 rows, with search and combinable status, project, file, feature, tag, attempt and duration filters. Back to tests and previous/next navigation stay within the filtered, sorted results.

Webapp accessibility evidence, issue summaries, issue filters and fix hints remain available. API coverage and load-profile publication continue through the existing scripts.

Perfetto Results offers **Download JSON** and **Open in Perfetto** for each retained timeline. Timelines are copied unchanged into the report’s `perfetto/` folder and linked relatively, so Jenkins resource-domain reports can fetch them from the same origin; original test-result files remain available. The latter opens the hosted viewer and transfers the selected timeline after its supported handshake; allow the popup or use the download if it cannot open.

Each retained test trace keeps **Download Trace** and adds **Open in Playwright Trace Viewer**. HTTP(S) reports pass the trace URL to the hosted viewer. If authentication or CORS prevents loading, download the ZIP and select it in the viewer. Reports opened from disk and embedded traces use the same download/select fallback. Lightweight reporting still omits successful-test traces according to its existing settings; viewer links do not generate missing artifacts.

### Slack failure summaries

The CNP PREVIEW/AAT and nightly pipelines send one companion summary after the API, E2E and integration suites finish. It follows the shared Jenkins library's build-failure routing: PR authors receive a DM through the existing GitHub-to-Slack mapping; master, runs without an author and unmapped authors use the configured team channel. Bot-author notifications are skipped. The Jenkins Slack app must be a member of that team channel; Slack rejects channel delivery with `not_in_channel` otherwise. The shared library still sends its normal build notification. Accessibility-only CNP runs do not send this companion summary.

The summary reads each run's existing `odhin-report/ci-evidence/playwright.json`. It groups final failures, separates retries and expected failures, and labels interrupted or unavailable results explicitly. Integration matrix profiles remain separate runs. Successful runs with only retry recoveries are quiet. Expected JSON files are cleared before the suites start so old results cannot be reused.

Only fixed diagnostic wording is sent: no test titles, raw errors, request URLs, bodies or credentials. Recognised direct E2E service hosts can be named when a failed-request attachment supplies evidence; proxy requests remain unattributed. API and integration request errors may be mocked and are labelled accordingly. An observed HTTP error or timeout is evidence, not a confirmed root cause. Unsupported or missing diagnostics retain a generic failure statement and the Jenkins report link.

Summary generation or Slack delivery failure does not change the test outcome. Validate this reporting path locally without sending Slack messages:

```bash
node --test scripts/playwright-failure-summary.test.cjs scripts/write-integration-report-index.test.cjs
groovy scripts/notify-playwright-failures.test.groovy
```

## CI analytics evidence

`common/analytics/` publishes the `phase` annotation, `service-failure` attachments, `ci-evidence/test-ledger.ndjson` (every test attempt, passes included) and `build-summary.json` for the CI failure analytics harness. It is additive and fail-open; see [common/analytics/README.md](common/analytics/README.md).

### Run events and trace correlation (P1/P2)

`ci-evidence/events.ndjson` sits beside `playwright.json` and `test-ledger.ndjson` (the ledger is unchanged). It is written by `common/reporters/events.reporter.cjs`, registered in all four Playwright configs, and holds `run.start`/`run.end`, `test.attempt` (every attempt: `trace_id`, `attempt_id`, phase timings, `error_code`, `phase_at_failure`), `http.call`, `browser.signal`, `env.probe`, `identity.use`, `server.slice` and `retry.decision` events. Every line carries `v`, `ts`, `event`, `build`, `suite` and `seq`. The file is capped at 5 MB (`PW_TEST_EVENTS_MAX_BYTES`) with a `truncated` marker, per-attempt detail is capped, and no bodies, tokens, case ids or user names are recorded. Disable with `PW_TEST_EVENTS=false`.

Each attempt gets `trace_id = sha256(build, test_key, retry)` (32 hex) and a W3C `traceparent` header (`00-<trace>-<span>-01`). The shared E2E and API fixtures send it to the target environment host only (`TEST_URL`, plus hosts listed in `PW_TRACEPARENT_HOSTS`), never to IDAM, S2S or other third-party hosts. Disable with `PW_TRACEPARENT=false`. Tests can read the id from the `analyticsAttempt` fixture. Suites that do not use the shared fixtures (the mocked integration suite) still get `test.attempt` events with the same computed trace id.

`PW_TEST_TELEMETRY=true` (off by default) additionally fetches `GET /api/_test/log-slice?trace_id=` and drains `window.__xuiTelemetry` at the end of each failed attempt, when the application exposes them. Absent endpoints are ignored. See [common/analytics/README.md](common/analytics/README.md).
