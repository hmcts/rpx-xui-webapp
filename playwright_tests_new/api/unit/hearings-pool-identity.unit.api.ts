import { expect, test } from '@playwright/test';
import { HEARINGS_POOL_MODE, validateHearingPoolSelection } from '../../E2E/utils/test-setup/hearingsPoolIdentity.js';
import { resolveHearingJourneyIdentity } from '../../integration/helpers/hearingManagerUserPool.helper.js';

const configuredEnv = Object.fromEntries(
  [1, 2, 3, 4].flatMap((slot) => [
    [`HEARING_MANAGER_CR84_ON_${slot}_USERNAME`, `hearing-on-${slot}@example.test`],
    [`HEARING_MANAGER_CR84_ON_${slot}_PASSWORD`, 'synthetic-test-password'],
  ])
);
const poolContext = {
  parallelIndex: 0,
  repeatEachIndex: 0,
  config: { metadata: { [HEARINGS_POOL_MODE]: true } },
};
const expectedUsers = [1, 2, 3, 4].map((slot) => `HEARING_MANAGER_CR84_ON-${slot}`);

test.describe('Four-user hearing pool identity contract', { tag: '@svc-internal' }, () => {
  test('covers all four actors when one worker executes all repetitions', () => {
    const users = [0, 1, 2, 3].map((repeatEachIndex) =>
      resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', { ...poolContext, repeatEachIndex }, configuredEnv)
    );
    expect(users).toEqual(expectedUsers);
    expect(new Set(users).size).toBe(4);
  });

  test('keeps actor selection stable when worker scheduling changes', () => {
    const users = [3, 0, 3, 1].map((parallelIndex, repeatEachIndex) =>
      resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', { ...poolContext, parallelIndex, repeatEachIndex }, configuredEnv)
    );
    expect(users).toEqual(expectedUsers);
  });

  test('ordinary journeys retain parallel-index selection', () => {
    const users = [3, 0, 2, 1].map((parallelIndex) =>
      resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', { parallelIndex, repeatEachIndex: 0 }, configuredEnv)
    );
    expect(users).toEqual([expectedUsers[3], expectedUsers[0], expectedUsers[2], expectedUsers[1]]);
  });

  test('ordinary journeys retain the forced pool-index override', () => {
    expect(
      resolveHearingJourneyIdentity(
        'HEARING_MANAGER_CR84_ON',
        { parallelIndex: 0, repeatEachIndex: 3 },
        { ...configuredEnv, PW_HEARING_MANAGER_POOL_INDEX: '2' }
      )
    ).toBe('HEARING_MANAGER_CR84_ON-3');
  });

  test('ordinary journeys retain the explicit numbered alias', () => {
    expect(resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON-4', { parallelIndex: 0 }, configuredEnv)).toBe(
      'HEARING_MANAGER_CR84_ON-4'
    );
  });

  test('ordinary journeys retain the parallel-index environment fallback', () => {
    expect(resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', {}, { ...configuredEnv, TEST_PARALLEL_INDEX: '2' })).toBe(
      'HEARING_MANAGER_CR84_ON-3'
    );
  });

  test('a missing repeated slot fails instead of falling back to another actor', () => {
    const env = { ...configuredEnv };
    delete env.HEARING_MANAGER_CR84_ON_3_PASSWORD;
    expect(() => resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', { ...poolContext, repeatEachIndex: 2 }, env)).toThrow(
      /No configured hearing manager identity.*ON-3/
    );
  });

  for (const repeatEachIndex of [undefined, -1, 4, 0.5]) {
    test(`rejects invalid pool repetition ${String(repeatEachIndex)}`, () => {
      expect(() =>
        resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_ON', { ...poolContext, repeatEachIndex }, configuredEnv)
      ).toThrow(/repetition indices 0 through 3/);
    });
  }

  test('pool mode rejects a different base identity', () => {
    expect(() => resolveHearingJourneyIdentity('HEARING_MANAGER_CR84_OFF', poolContext, configuredEnv)).toThrow(
      /requires the CR84 ON pool/
    );
  });

  for (const option of [
    '--repeat-each',
    '--grep',
    '--grep-invert',
    '--shard',
    '--test-list',
    '--test-list-invert',
    '--last-failed',
    '--only-changed',
    '--pass-with-no-tests',
  ]) {
    test(`rejects pool selection override ${option}`, () => {
      expect(() => validateHearingPoolSelection([option, 'value'])).toThrow(/selection override/);
      expect(() => validateHearingPoolSelection([`${option}=value`])).toThrow(/selection override/);
    });
  }

  for (const option of ['-g', '-G']) {
    test(`rejects the ${option} short selection flag including attached values`, () => {
      expect(() => validateHearingPoolSelection([option, 'Happy'])).toThrow(/selection override/);
      expect(() => validateHearingPoolSelection([`${option}Happy`])).toThrow(/selection override/);
    });
  }

  test('allows worker scheduling, reports and list-only inspection', () => {
    expect(() =>
      validateHearingPoolSelection([
        'test',
        '--config=playwright.hearings-pool.config.ts',
        '--workers=1',
        '--retries=0',
        '--list',
        '--reporter=line',
      ])
    ).not.toThrow();
  });
});
