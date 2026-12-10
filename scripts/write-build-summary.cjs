#!/usr/bin/env node
/* global process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
// Writes build-summary.json for the CI failure analytics harness. Always exits 0 so it can never fail a build.
process.exitCode = require('../playwright_tests_new/common/analytics/buildSummary.cjs').main();
