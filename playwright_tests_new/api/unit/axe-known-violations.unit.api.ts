import { expect, test } from '@playwright/test';

import {
  findUnexpectedAxeViolations,
  isKnownAxeViolationExpired,
  summarizeAxeViolations,
  type KnownAxeViolation,
} from '../../E2E/utils/accessibility/axeKnownViolations';

test.describe('axe known violation baseline', { tag: '@svc-internal' }, () => {
  test('summarizes axe violations by rule and affected node count', () => {
    expect(
      summarizeAxeViolations([
        {
          id: 'label',
          description: 'Ensure every form element has a label',
          nodes: [{ target: ['#reason'] }, { target: ['#other-reason'] }],
        },
      ])
    ).toEqual([
      {
        id: 'label',
        description: 'Ensure every form element has a label',
        nodeCount: 2,
        targets: ['#reason', '#other-reason'],
      },
    ]);
  });

  test('allows only the configured rule, description, and maximum node count', () => {
    const knownViolations: KnownAxeViolation[] = [
      {
        id: 'label',
        description: 'Ensure every form element has a label',
        maxNodes: 1,
        reason: 'Unit fixture',
        reviewBy: '2999-12-31',
      },
    ];

    expect(
      findUnexpectedAxeViolations(
        [
          {
            id: 'label',
            description: 'Ensure every form element has a label',
            nodeCount: 1,
          },
        ],
        knownViolations
      )
    ).toEqual([]);

    expect(
      findUnexpectedAxeViolations(
        [
          {
            id: 'label',
            description: 'Ensure every form element has a label',
            nodeCount: 2,
          },
          {
            id: 'aria-valid-attr-value',
            description: 'Ensure all ARIA attributes have valid values',
            nodeCount: 1,
          },
        ],
        knownViolations
      )
    ).toEqual([
      {
        id: 'label',
        description: 'Ensure every form element has a label',
        nodeCount: 2,
      },
      {
        id: 'aria-valid-attr-value',
        description: 'Ensure all ARIA attributes have valid values',
        nodeCount: 1,
      },
    ]);
  });

  test('rejects a replacement node when a known finding declares its targets', () => {
    const knownViolations: KnownAxeViolation[] = [
      {
        id: 'label',
        description: 'Ensure every form element has a label',
        maxNodes: 1,
        targets: ['#reason'],
        reason: 'Unit fixture',
        reviewBy: '2999-12-31',
      },
    ];

    expect(
      findUnexpectedAxeViolations(
        [{ id: 'label', description: 'Ensure every form element has a label', nodeCount: 1, targets: ['#other'] }],
        knownViolations
      )
    ).toEqual([{ id: 'label', description: 'Ensure every form element has a label', nodeCount: 1, targets: ['#other'] }]);
  });

  test('stops suppressing a finding once its review date has passed', () => {
    const finding = { id: 'label', description: 'Ensure every form element has a label', nodeCount: 1 };
    const known: KnownAxeViolation = {
      id: 'label',
      description: 'Ensure every form element has a label',
      maxNodes: 1,
      reason: 'Unit fixture',
      reviewBy: '2027-03-31',
    };

    expect(findUnexpectedAxeViolations([finding], [known], new Date('2027-03-31T12:00:00Z'))).toEqual([]);
    expect(findUnexpectedAxeViolations([finding], [known], new Date('2027-04-01T00:00:01Z'))).toEqual([finding]);
  });

  test('treats an unreadable review date as expired', () => {
    const known: KnownAxeViolation = {
      id: 'label',
      description: 'Ensure every form element has a label',
      maxNodes: 1,
      reason: 'Unit fixture',
      reviewBy: 'next quarter',
    };

    expect(isKnownAxeViolationExpired(known, new Date('2026-01-01T00:00:00Z'))).toBe(true);
  });
});
