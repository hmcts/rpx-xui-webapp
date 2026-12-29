import { faker } from '@faker-js/faker';
import { createHash } from 'node:crypto';

/**
 * A stable faker seed for one test, from its title path (file, describe blocks and title). The same test gets the
 * same mock data in every run, so its accessibility tree only changes when the screen does; retries and repeats of a
 * test share the seed, and different tests get different data.
 */
export function accessibilityTestDataSeed(titlePath: readonly string[]): number {
  return createHash('sha256').update(titlePath.join('›')).digest().readUInt32BE(0);
}

/** Seeds faker for an accessibility test before its mocks are built. */
export function seedAccessibilityTestData(titlePath: readonly string[]): number {
  const seed = accessibilityTestDataSeed(titlePath);
  faker.seed(seed);
  return seed;
}

/** Gives faker a random seed again, so tests that run later in the same worker keep varied data. */
export function releaseAccessibilityTestDataSeed(): void {
  faker.seed();
}
