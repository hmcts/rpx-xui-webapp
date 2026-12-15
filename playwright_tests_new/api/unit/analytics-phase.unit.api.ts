import { expect, test } from '@playwright/test';

import { currentPhase, setPhase, withPhase } from '../../common/analytics/phase';

type Annotations = Array<{ type: string; description?: string }>;
const holder = (annotations: Annotations = []) => ({ annotations });

test.describe('analytics phase helper', () => {
  test('adds exactly one phase annotation', () => {
    const info = holder([{ type: 'other', description: 'x' }]);
    setPhase(info, 'auth');
    expect(info.annotations.filter((annotation) => annotation.type === 'phase')).toEqual([
      { type: 'phase', description: 'auth' },
    ]);
  });

  test('replaces the value instead of appending', () => {
    const info = holder();
    setPhase(info, 'auth');
    setPhase(info, 'setup');
    setPhase(info, 'test');
    expect(info.annotations).toEqual([{ type: 'phase', description: 'test' }]);
  });

  test('collapses pre-existing duplicate phase annotations', () => {
    const info = holder([
      { type: 'phase', description: 'auth' },
      { type: 'keep', description: 'k' },
      { type: 'phase', description: 'setup' },
    ]);
    setPhase(info, 'teardown');
    expect(info.annotations).toEqual([
      { type: 'phase', description: 'teardown' },
      { type: 'keep', description: 'k' },
    ]);
  });

  test('never throws on missing test info', () => {
    expect(() => setPhase(undefined, 'runner')).not.toThrow();
    expect(() => setPhase({ annotations: undefined } as never, 'runner')).not.toThrow();
  });

  test('withPhase returns to test after success and keeps the phase on failure', async () => {
    const ok = holder();
    await expect(withPhase(ok, 'setup', async () => 42)).resolves.toBe(42);
    expect(currentPhase(ok)).toBe('test');

    const failing = holder();
    await expect(
      withPhase(failing, 'auth', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(currentPhase(failing)).toBe('auth');
    expect(failing.annotations).toHaveLength(1);
  });
});
