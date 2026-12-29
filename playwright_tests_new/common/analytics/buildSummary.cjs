/* global module, process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
// build-summary.json (producer contract section 1, schema xui-ci-build-summary/v1). Allow-listed fields only: job,
// build number, commit, lane, stage names and results, expected suites with their evidence paths, preview readiness.
// No secrets, users, URLs with credentials or case data are ever read from the environment.
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 'xui-ci-build-summary/v1';
const NAME = /^[\w .:/()+-]{1,120}$/;
const MAX_SUITES = 32;
const MAX_STAGES = 64;

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

function resolveLane(env, explicit) {
  const lane = String(explicit ?? env.BUILD_SUMMARY_LANE ?? '').toLowerCase();
  if (['pr', 'master', 'nightly'].includes(lane)) return lane;
  if (/nightly/i.test(env.JOB_NAME ?? '')) return 'nightly';
  return String(env.BRANCH_NAME ?? '').startsWith('PR-') || env.CHANGE_ID ? 'pr' : 'master';
}

function sanitizeStages(stages) {
  return (Array.isArray(stages) ? stages : []).slice(0, MAX_STAGES).flatMap((stage) => {
    const name = String(stage?.name ?? '').trim();
    const result = String(stage?.result ?? '')
      .toUpperCase()
      .replace(/[^A-Z_]/g, '_');
    return NAME.test(name) && /^[A-Z_]{3,20}$/.test(result) ? [{ name, result }] : [];
  });
}

function sanitizeSuites(suites, { cwd, checkEvidence }) {
  const seen = new Set();
  return (Array.isArray(suites) ? suites : []).slice(0, MAX_SUITES).flatMap((entry) => {
    const suite = String(entry?.suite ?? '').trim();
    const evidence = String(entry?.evidence ?? '').trim();
    if (!NAME.test(suite) || seen.has(suite) || !evidence || evidence.includes('..') || path.isAbsolute(evidence)) return [];
    seen.add(suite);
    return [{ suite, evidence, ...(checkEvidence ? { evidence_present: fs.existsSync(path.resolve(cwd, evidence)) } : {}) }];
  });
}

function nonNegativeInt(value, max) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && number < max ? number : undefined;
}

function buildSummary(input = {}) {
  const env = input.env ?? process.env;
  const cwd = input.cwd ?? process.cwd();
  const commit = String(input.commit ?? env.GIT_COMMIT ?? '').toLowerCase();
  const previewInput = input.preview ?? parseJson(env.BUILD_SUMMARY_PREVIEW, {});
  const seconds = nonNegativeInt(previewInput?.ready_after_seconds ?? env.PREVIEW_READY_AFTER_SECONDS, 86_400);
  const attempts = nonNegativeInt(previewInput?.readiness_attempts ?? env.PREVIEW_READINESS_ATTEMPTS, 10_000);
  const previewUrl = String(previewInput?.url ?? env.PREVIEW_URL ?? '');
  const safePreviewUrl = /^https:\/\/[A-Za-z0-9.-]+(?:\/[\w./-]*)?$/.test(previewUrl) ? previewUrl : undefined;
  const preview = {
    ...(safePreviewUrl ? { url: safePreviewUrl } : {}),
    ...(seconds === undefined ? {} : { ready_after_seconds: seconds }),
    ...(attempts === undefined ? {} : { readiness_attempts: attempts }),
  };
  const buildNumber = nonNegativeInt(input.buildNumber ?? env.BUILD_NUMBER, 100_000_000);
  return {
    schema: SCHEMA,
    ...(env.JOB_NAME && /^[\w ./-]{1,200}$/.test(env.JOB_NAME) ? { job: env.JOB_NAME } : {}),
    ...(buildNumber === undefined ? {} : { build_number: buildNumber }),
    ...(/^[0-9a-f]{40}$/.test(commit) ? { commit_sha: commit } : {}),
    lane: resolveLane(env, input.lane),
    stages: sanitizeStages(input.stages ?? parseJson(env.BUILD_SUMMARY_STAGES, [])),
    expected_suites: sanitizeSuites(input.suites ?? parseJson(env.BUILD_SUMMARY_SUITES, []), {
      cwd,
      checkEvidence: input.checkEvidence !== false,
    }),
    ...(Object.keys(preview).length ? { preview } : {}),
  };
}

function writeBuildSummary(input = {}) {
  const file = path.resolve(input.cwd ?? process.cwd(), input.output ?? 'build-summary.json');
  const summary = buildSummary(input);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return { file, summary };
}

/** CLI: node scripts/write-build-summary.cjs [--output f] [--lane l] [--suites json] [--stages json] [--preview json]. Fail-open. */
function main(argv = process.argv.slice(2), env = process.env) {
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (argv[index]?.startsWith('--')) args[argv[index].slice(2)] = argv[index + 1];
  }
  try {
    const { file, summary } = writeBuildSummary({
      env,
      output: args.output,
      lane: args.lane,
      suites: args.suites ? parseJson(args.suites, undefined) : undefined,
      stages: args.stages ? parseJson(args.stages, undefined) : undefined,
      preview: args.preview ? parseJson(args.preview, undefined) : undefined,
    });
    process.stdout.write(
      `[build-summary] wrote ${file} (${summary.expected_suites.length} suites, ${summary.stages.length} stages)\n`
    );
    return 0;
  } catch (error) {
    process.stderr.write(`[build-summary] non-blocking: ${error instanceof Error ? error.message : String(error)}\n`);
    return 0;
  }
}

module.exports = { SCHEMA, buildSummary, main, resolveLane, sanitizeStages, sanitizeSuites, writeBuildSummary };
