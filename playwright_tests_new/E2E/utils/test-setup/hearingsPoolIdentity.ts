import {
  type HearingManagerUserIdentifier,
  resolveHearingManagerUserIdentifier,
} from '../../../integration/helpers/hearingManagerUserPool.helper';

export const HEARINGS_POOL_MODE = 'prlHearingsPool';

type HearingSelectionContext = {
  parallelIndex?: number;
  repeatEachIndex?: number;
  config?: { metadata?: Record<string, unknown> };
};

const poolSelectionOverrides = new Set([
  '--repeat-each',
  '--grep',
  '--grep-invert',
  '--shard',
  '--test-list',
  '--test-list-invert',
  '--last-failed',
  '--only-changed',
  '--pass-with-no-tests',
]);

export function validateHearingPoolSelection(args: readonly string[]): void {
  for (const arg of args) {
    const option = arg.split('=', 1)[0];
    if (poolSelectionOverrides.has(option) || /^-[gG]/.test(arg)) {
      throw new Error(`The four-user hearing pool check does not allow selection override ${option}.`);
    }
  }
}

export function resolveHearingJourneyIdentity(
  userIdentifier: HearingManagerUserIdentifier,
  context: HearingSelectionContext,
  env: NodeJS.ProcessEnv = process.env
): HearingManagerUserIdentifier {
  if (context.config?.metadata?.[HEARINGS_POOL_MODE] !== true) {
    return resolveHearingManagerUserIdentifier(userIdentifier, context, env);
  }

  if (userIdentifier !== 'HEARING_MANAGER_CR84_ON') {
    throw new Error('The four-user hearing pool check requires the CR84 ON pool.');
  }
  const repeatIndex = context.repeatEachIndex;
  if (repeatIndex === undefined || !Number.isInteger(repeatIndex) || repeatIndex < 0 || repeatIndex > 3) {
    throw new Error('The four-user hearing pool check requires repetition indices 0 through 3.');
  }

  const repeatedUserIdentifier: HearingManagerUserIdentifier = `HEARING_MANAGER_CR84_ON-${repeatIndex + 1}`;
  return resolveHearingManagerUserIdentifier(repeatedUserIdentifier, undefined, env);
}
