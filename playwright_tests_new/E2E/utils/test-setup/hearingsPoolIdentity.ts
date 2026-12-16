// Playwright also loads this in its CommonJS config process. Keep the runtime user registry out of this module.
export const HEARINGS_POOL_MODE = 'prlHearingsPool';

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
