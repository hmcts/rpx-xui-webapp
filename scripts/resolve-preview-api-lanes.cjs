'use strict';

const fs = require('node:fs');

const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (!Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length > 0) {
  throw new Error('Could not determine the Preview API selection from Playwright discovery.');
}

const postcodeSpec = 'playwright_tests_new/api/postcode-lookup.api.ts';
const selectsPostcode = report.suites.some(({ file }) => file === postcodeSpec);
const selectsOtherApi = report.suites.some(({ file }) => file !== postcodeSpec);

// Let the blocking API lane report a genuinely empty selection as a failure.
process.stdout.write(selectsPostcode ? (selectsOtherApi ? 'both' : 'postcode') : 'api');
