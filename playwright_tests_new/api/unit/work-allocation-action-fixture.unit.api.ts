import { expect, test } from '@playwright/test';
import {
  cleanupOwnedActionTask,
  provisionOwnedActionTask,
  requireActionServiceUrl,
  requireExuiUrl,
  requireAuthenticatedUser,
  requireAssignmentTarget,
  listSharedActionCourts,
  requireOwnedActionTask,
  resolveActionWorkflowUrl,
  resolveActionActorReadiness,
} from '../utils/workAllocationActionFixture';
import type { Task } from '../utils/types';

const caseReference = '1234567890123456';
function ownedTask(name: string): Task {
  return {
    id: 'owned-task',
    case_id: caseReference,
    name,
    type: 'newCaseTransferredToCourt',
    task_state: 'unassigned',
    assignee: null,
    permissions: { values: ['Read', 'Own', 'Claim', 'Unclaim', 'CompleteOwn', 'UnclaimAssign', 'UnassignClaim'] },
  };
}

test.describe('Owned WA action fixture', { tag: '@svc-internal' }, () => {
  test.describe('profile-selected environment', () => {
    let originalEnvironment: string | undefined;
    test.beforeEach(() => {
      originalEnvironment = process.env.TEST_ENV;
      process.env.TEST_ENV = 'demo';
    });
    test.afterEach(() => {
      if (originalEnvironment === undefined) delete process.env.TEST_ENV;
      else process.env.TEST_ENV = originalEnvironment;
    });

    test('allows only same-environment public and internal service origins', () => {
      for (const environment of ['aat', 'demo'] as const) {
        const otherEnvironment = environment === 'aat' ? 'demo' : 'aat';
        for (const service of ['ccd-data-store-api', 'prl-cos-api', 'rpe-service-auth-provider', 'wa-workflow-api']) {
          for (const origin of [
            `https://${service}.${environment}.platform.hmcts.net`,
            `http://${service}-${environment}.service.core-compute-${environment}.internal`,
          ])
            expect(requireActionServiceUrl(`${origin}/path`, service, environment)).toBe(origin);
        }
        for (const origin of [
          `https://wa-workflow-api.${otherEnvironment}.platform.hmcts.net`,
          `http://wa-workflow-api-${otherEnvironment}.service.core-compute-${otherEnvironment}.internal`,
          `http://wa-workflow-api-${environment}.service.core-compute-${otherEnvironment}.internal`,
          `https://wa-workflow-api.${environment}.platform.hmcts.net.example.test`,
          `http://wa-workflow-api.${environment}.platform.hmcts.net`,
          `https://wa-workflow-api.${environment}.platform.hmcts.net:8443`,
          `http://wa-workflow-api-${environment}.service.core-compute-${environment}.internal:8080`,
          `https://user:password@wa-workflow-api.${environment}.platform.hmcts.net`,
          `http://user:password@wa-workflow-api-${environment}.service.core-compute-${environment}.internal`,
          'https://manage-case.platform.hmcts.net',
          'https://example.test',
        ])
          expect(() => requireActionServiceUrl(origin, 'service URL', environment)).toThrow(
            `approved ${environment.toUpperCase()}`
          );
      }
    });

    test('preserves default AAT and explicit AAT preview while rejecting nonstandard ports', () => {
      delete process.env.TEST_ENV;
      expect(requireExuiUrl('https://manage-case.aat.platform.hmcts.net')).toBe('https://manage-case.aat.platform.hmcts.net');
      process.env.TEST_ENV = 'aat';
      expect(requireExuiUrl('https://xui-webapp-pr-5491.preview.platform.hmcts.net')).toBe(
        'https://xui-webapp-pr-5491.preview.platform.hmcts.net'
      );
      for (const origin of [
        'https://manage-case.demo.platform.hmcts.net',
        'https://manage-case.aat.platform.hmcts.net:8443',
        'https://xui-webapp-pr-5491.preview.platform.hmcts.net:8443',
      ])
        expect(() => requireExuiUrl(origin)).toThrow('approved AAT');
    });

    test('rejects unsupported or empty environment selections', () => {
      for (const environment of ['prod', 'local', 'preview', 'demo.*', '']) {
        process.env.TEST_ENV = environment;
        expect(() => requireExuiUrl('https://manage-case.aat.platform.hmcts.net')).toThrow('requires TEST_ENV=aat');
      }
    });

    test('rejects an explicit cross-environment workflow URL', async () => {
      await expect(
        resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: 'https://wa-workflow-api.aat.platform.hmcts.net' })
      ).rejects.toThrow('approved DEMO');
    });

    test('requires private workflow configuration for Demo', async () => {
      for (const missing of [undefined, '', ' ']) {
        await expect(resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: missing })).rejects.toThrow(
          'private workflow runtime configuration'
        );
      }
    });

    test('accepts the Demo EXUI target selected by the runner profile', () => {
      expect(requireExuiUrl('https://manage-case.demo.platform.hmcts.net/cases')).toBe(
        'https://manage-case.demo.platform.hmcts.net'
      );
    });

    test('accepts explicit public and internal Demo workflow origins', async () => {
      const explicit = 'https://wa-workflow-api.demo.platform.hmcts.net';
      const internal = 'http://wa-workflow-api-demo.service.core-compute-demo.internal';
      await expect(resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: explicit })).resolves.toBe(explicit);
      await expect(resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: internal })).resolves.toBe(internal);
    });

    test('rejects AAT and preview targets for a Demo profile', async () => {
      for (const target of [
        'https://manage-case.aat.platform.hmcts.net',
        'https://xui-webapp-pr-5491.preview.platform.hmcts.net',
      ])
        expect(() => requireExuiUrl(target)).toThrow('approved DEMO');
      await expect(
        resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: 'http://wa-workflow-api-aat.service.core-compute-aat.internal' })
      ).rejects.toThrow('approved DEMO');
    });
  });
  test('accepts a modern staff actor with substantive PRL AM access without the legacy IDAM role', async () => {
    const candidateCourts: string[][] = [];
    await expect(
      resolveActionActorReadiness({
        actorIdentifier: 'WA_TASK_ADMIN',
        expectedEmail: 'modern@example.test',
        readActorDetails: async () => ({
          userInfo: {
            uid: 'modern-actor',
            email: 'modern@example.test',
            roles: ['caseworker', 'caseworker-privatelaw', 'cwd-user'],
          },
          roleAssignmentInfo: [
            { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '234946', substantive: 'Y' },
          ],
        }),
        findCourt: async (courts) => {
          candidateCourts.push(courts);
          return courts[0];
        },
      })
    ).resolves.toEqual({ actorId: 'modern-actor', assigneeId: 'modern-actor', primaryLocation: '234946' });
    expect(candidateCourts).toEqual([['234946']]);
  });

  test('rejects missing or ineligible AM court access for modern staff before court lookup', async () => {
    const validAssignment = {
      jurisdiction: 'PRIVATELAW',
      roleName: 'hearing-centre-admin',
      primaryLocation: '234946',
      substantive: 'Y',
    };
    for (const roleAssignmentInfo of [
      [],
      [{ ...validAssignment, substantive: 'N' }],
      [{ ...validAssignment, jurisdiction: 'IA' }],
      [{ ...validAssignment, roleName: 'task-supervisor' }],
      [{ ...validAssignment, primaryLocation: '   ' }],
      [{ ...validAssignment, primaryLocation: undefined }],
    ]) {
      let courtLookups = 0;
      await expect(
        resolveActionActorReadiness({
          actorIdentifier: 'WA_TASK_ADMIN',
          expectedEmail: 'modern@example.test',
          readActorDetails: async () => ({
            userInfo: {
              uid: 'modern-actor',
              email: 'modern@example.test',
              roles: ['caseworker', 'caseworker-privatelaw', 'cwd-user'],
            },
            roleAssignmentInfo,
          }),
          findCourt: async () => {
            courtLookups++;
            return '234946';
          },
        })
      ).rejects.toThrow('WA_TASK_ADMIN has no substantive PRL court-admin court');
      expect(courtLookups).toBe(0);
    }
  });

  test('preserves court access failure after modern AM eligibility', async () => {
    await expect(
      resolveActionActorReadiness({
        actorIdentifier: 'WA_TASK_ADMIN',
        expectedEmail: 'modern@example.test',
        readActorDetails: async () => ({
          userInfo: {
            uid: 'modern-actor',
            email: 'modern@example.test',
            roles: ['caseworker', 'caseworker-privatelaw', 'cwd-user'],
          },
          roleAssignmentInfo: [
            { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '234946', substantive: 'Y' },
          ],
        }),
        findCourt: async () => {
          throw new Error('Court event access failed (HTTP 403).');
        },
      })
    ).rejects.toThrow('Court event access failed (HTTP 403)');
  });

  test('accepts a distinct modern assignee only at the same substantive PRL court', () => {
    const details = {
      userInfo: { uid: 'modern-assignee', roles: ['caseworker', 'caseworker-privatelaw', 'cwd-user'] },
      roleAssignmentInfo: [
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '234946', substantive: 'Y' },
      ],
    };
    expect(requireAssignmentTarget(details, '234946', 'modern-actor')).toBe('modern-assignee');
    expect(() => requireAssignmentTarget(details, '234947', 'modern-actor')).toThrow('same PRL court');
    expect(() => requireAssignmentTarget(details, '234946', 'modern-assignee')).toThrow('different');
    expect(() => requireAssignmentTarget({ ...details, roleAssignmentInfo: [] }, '234946', 'modern-actor')).toThrow(
      'same PRL court'
    );
  });

  test('selects only courts shared by the operator and optional assignee', () => {
    const operator = {
      userInfo: { roles: ['caseworker-privatelaw-courtadmin'] },
      roleAssignmentInfo: [
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '111111', substantive: 'Y' },
        { jurisdiction: 'PRIVATELAW', roleName: 'task-supervisor', primaryLocation: '111111', substantive: 'N' },
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '222222', substantive: 'Y' },
        { jurisdiction: 'PRIVATELAW', roleName: 'task-supervisor', primaryLocation: ' 222222 ', substantive: 'N' },
      ],
    };
    const assignee = {
      userInfo: { uid: 'assignee', roles: ['caseworker-privatelaw-courtadmin'] },
      roleAssignmentInfo: [
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '222222', substantive: 'Y' },
      ],
    };

    expect(listSharedActionCourts(operator)).toEqual(['111111', '222222']);
    expect(listSharedActionCourts(operator, assignee)).toEqual(['222222']);
    expect(listSharedActionCourts(operator, { ...assignee, roleAssignmentInfo: [] })).toEqual([]);
  });

  test('assignment target is a different configured court admin at the same court', () => {
    const details = {
      userInfo: { uid: 'assignee', roles: ['caseworker-privatelaw-courtadmin'] },
      roleAssignmentInfo: [
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '234946', substantive: 'Y' },
        { jurisdiction: 'PRIVATELAW', roleName: 'hearing-centre-admin', primaryLocation: '234947', substantive: 'Y' },
      ],
    };
    expect(requireAssignmentTarget(details, '234946', 'operator')).toBe('assignee');
    expect(() => requireAssignmentTarget(details, 'different-court', 'operator')).toThrow('same PRL court');
    expect(() => requireAssignmentTarget(details, '234946', 'assignee')).toThrow('different');
    expect(() =>
      requireAssignmentTarget({ ...details, userInfo: { roles: details.userInfo.roles } }, '234946', 'operator')
    ).toThrow('identified');
  });
  test('defaults to the private workflow URL for AAT when neither override is set', async () => {
    const privateAatUrl = 'http://wa-workflow-api-aat.service.core-compute-aat.internal';
    await expect(resolveActionWorkflowUrl({}, 'aat')).resolves.toBe(privateAatUrl);
    await expect(resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: '', WA_WORKFLOW_API_URL: ' ' }, 'aat')).resolves.toBe(
      privateAatUrl
    );
  });

  test('prefers the service workflow URL and accepts the legacy alias on its own', async () => {
    const primary = 'https://wa-workflow-api.aat.platform.hmcts.net';
    const alias = 'http://wa-workflow-api-aat.service.core-compute-aat.internal';
    await expect(resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: primary }, 'aat')).resolves.toBe(primary);
    await expect(resolveActionWorkflowUrl({ WA_WORKFLOW_API_URL: alias }, 'aat')).resolves.toBe(alias);
    await expect(
      resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: primary, WA_WORKFLOW_API_URL: alias }, 'aat')
    ).resolves.toBe(primary);
    await expect(
      resolveActionWorkflowUrl({ SERVICES_WA_WORKFLOW_API_URL: ' ', WA_WORKFLOW_API_URL: alias }, 'aat')
    ).resolves.toBe(alias);
  });

  test('rejects invalid overrides even when the legacy alias is valid', async () => {
    const invalid = 'https://manage-case.platform.hmcts.net';
    await expect(
      resolveActionWorkflowUrl(
        {
          SERVICES_WA_WORKFLOW_API_URL: invalid,
          WA_WORKFLOW_API_URL: 'https://wa-workflow-api.aat.platform.hmcts.net',
        },
        'aat'
      )
    ).rejects.toThrow('approved AAT');
    await expect(resolveActionWorkflowUrl({ WA_WORKFLOW_API_URL: invalid }, 'aat')).rejects.toThrow('approved AAT');
  });
  test('cleanup completes only its verified owned task and proves the final state', async () => {
    for (const initialState of ['unassigned', 'assigned', 'completed', 'cancelled', 'terminated', 'wrong-case']) {
      const posts: string[] = [];
      const client = {
        get: async () => ({
          status: 200,
          data: {
            task: {
              ...ownedTask('owned'),
              case_id: initialState === 'wrong-case' ? '9999999999999999' : caseReference,
              task_state: posts.includes('complete') ? 'completed' : posts.includes('claim') ? 'assigned' : initialState,
            },
          },
        }),
        post: async (url: string) => {
          posts.push(url.split('/').pop() ?? '');
          return { status: 204 };
        },
      };
      const cleanup = cleanupOwnedActionTask(client as never, { taskId: 'owned-task', caseReference });
      if (initialState === 'wrong-case') await expect(cleanup).rejects.toThrow('could not verify');
      else await cleanup;
      expect(posts).toEqual(
        initialState === 'unassigned' ? ['claim', 'complete'] : initialState === 'assigned' ? ['complete'] : []
      );
    }
  });
  test('allows public HTTPS AAT and internal HTTP AAT service hosts only', () => {
    expect(requireActionServiceUrl('https://manage-case.aat.platform.hmcts.net/', 'EXUI', 'aat')).toBe(
      'https://manage-case.aat.platform.hmcts.net'
    );
    expect(requireActionServiceUrl('http://ccd-data-store-api-aat.service.core-compute-aat.internal/cases', 'CCD', 'aat')).toBe(
      'http://ccd-data-store-api-aat.service.core-compute-aat.internal'
    );
    for (const url of [
      'https://manage-case.platform.hmcts.net',
      'http://manage-case.aat.platform.hmcts.net',
      'https://evil.aat.platform.hmcts.net.example.com',
      'http://ccd-data-store-api-prod.service.core-compute-prod.internal',
      'http://ccd-data-store-api.service.core-compute-aat.internal',
      'http://ccd-data-store-api-aat.service.core-compute-aat.internal.example.com',
      'https://user:password@manage-case.aat.platform.hmcts.net',
      'http://user:password@ccd-data-store-api-aat.service.core-compute-aat.internal',
    ]) {
      expect(() => requireActionServiceUrl(url, 'EXUI', 'aat')).toThrow('approved AAT');
    }
  });

  test('allows only approved HTTPS EXUI preview targets while upstream services remain AAT', () => {
    const preview = 'https://xui-webapp-pr-5491.preview.platform.hmcts.net';
    expect(requireExuiUrl(preview, 'aat')).toBe(preview);
    expect(() => requireActionServiceUrl(preview, 'workflow', 'aat')).toThrow('approved AAT');
    for (const url of [
      'http://xui-webapp-pr-5491.preview.platform.hmcts.net',
      'https://other.preview.platform.hmcts.net',
      'https://xui-webapp-pr-5491.preview.platform.hmcts.net.example.com',
      'https://user:password@xui-webapp-pr-5491.preview.platform.hmcts.net',
    ])
      expect(() => requireExuiUrl(url, 'aat')).toThrow('approved AAT');
  });

  test('fails closed when the authenticated session is for another user', () => {
    expect(() => requireAuthenticatedUser({ userInfo: { email: 'wrong@example.test' } }, 'expected@example.test')).toThrow(
      'expected expected@example.test'
    );
    expect(() =>
      requireAuthenticatedUser({ userInfo: { email: 'EXPECTED@EXAMPLE.TEST' } }, 'expected@example.test')
    ).not.toThrow();
  });

  test('rejects wrong ownership, initial state and missing advertised permission', () => {
    expect(requireOwnedActionTask(ownedTask('owned'), caseReference, 'owned')).toBe('owned-task');
    for (const change of [
      { case_id: '9999999999999999' },
      { name: 'shared' },
      { type: 'different' },
      { task_state: 'assigned' },
      { assignee: 'another-actor' },
      { permissions: { values: ['Read'] } },
      { permissions: { values: ['Read', 'Own', 'Claim', 'Unclaim', 'UnclaimAssign', 'UnassignClaim'] } },
    ]) {
      expect(() => requireOwnedActionTask({ ...ownedTask('owned'), ...change }, caseReference, 'owned')).toThrow();
    }
  });

  test('waits only for a uniquely named task on its freshly created case', async () => {
    let taskName = '';
    let key = '';
    let reads = 0;
    const result = await provisionOwnedActionTask({
      createCase: async () => ({ caseReference }),
      sendMessage: async (body) => {
        const message = body as { messageName: string; processVariables: Record<string, { value: string }> };
        expect(message.messageName).toBe('createTaskMessage');
        expect(message.processVariables.caseId.value).toBe(caseReference);
        expect(message.processVariables.taskId?.value).toBe('newCaseTransferredToCourt');
        expect(message.processVariables.taskType).toBeUndefined();
        expect(message.processVariables.roleCategory?.value).toBe('ADMIN');
        expect(Number.isNaN(Date.parse(message.processVariables.delayUntil?.value))).toBe(false);
        taskName = message.processVariables.name.value;
        key = message.processVariables.idempotencyKey.value;
        return 204;
      },
      readTasks: async (id) => {
        expect(id).toBe(caseReference);
        return reads++ === 0 ? [ownedTask('unrelated')] : [ownedTask(taskName)];
      },
      wait: async () => {},
      now: () => 0,
    });
    expect(result).toEqual({ caseReference, taskId: 'owned-task', idempotencyKey: key });
    expect(reads).toBe(2);
  });

  test('retries transient case provisioning before creating the owned task', async () => {
    let creates = 0;
    let waits = 0;
    let taskName = '';
    const result = await provisionOwnedActionTask({
      createCase: async () => {
        creates++;
        if (creates < 9) throw new Error('PRL hearings setup testing-support admin case create failed (HTTP 504).');
        return { caseReference };
      },
      sendMessage: async (body) => {
        taskName = (body as any).processVariables.name.value;
        return 204;
      },
      readTasks: async () => [ownedTask(taskName)],
      wait: async () => {
        waits++;
      },
      now: () => 0,
    });
    expect(result.taskId).toBe('owned-task');
    expect(creates).toBe(9);
    expect(waits).toBe(8);
  });

  for (const failure of [
    'PRL hearings setup could not start the testing-support admin create event (HTTP 403).',
    'apiRequestContext.post: Timeout 60000ms exceeded.',
  ]) {
    test(`does not resubmit a case after ${failure}`, async () => {
      let creates = 0;
      await expect(
        provisionOwnedActionTask({
          createCase: async () => {
            creates++;
            throw new Error(failure);
          },
          sendMessage: async () => {
            throw new Error('Unexpected workflow call');
          },
          readTasks: async () => [],
          wait: async () => {},
          now: () => 0,
        })
      ).rejects.toThrow(failure);
      expect(creates).toBe(1);
    });
  }

  test('workflow errors fail without retrying or searching tasks', async () => {
    let sends = 0;
    await expect(
      provisionOwnedActionTask({
        createCase: async () => ({ caseReference }),
        sendMessage: async () => {
          sends++;
          return 500;
        },
        readTasks: async () => {
          throw new Error('Unexpected task lookup');
        },
        wait: async () => {},
        now: () => 0,
      })
    ).rejects.toThrow('HTTP 500');
    expect(sends).toBe(1);
  });

  test('does not retry a failed task lookup or accept duplicate owned tasks', async () => {
    for (const duplicate of [false, true]) {
      let taskName = '';
      let reads = 0;
      await expect(
        provisionOwnedActionTask({
          createCase: async () => ({ caseReference }),
          sendMessage: async (body) => {
            const message = body as { processVariables: Record<string, { value: string }> };
            taskName = message.processVariables.name.value;
            return 204;
          },
          readTasks: async () => {
            reads++;
            if (!duplicate) throw new Error('HTTP 503');
            return [ownedTask(taskName), ownedTask(taskName)];
          },
          wait: async () => {},
          now: () => 0,
        })
      ).rejects.toThrow(duplicate ? 'multiple tasks' : 'HTTP 503');
      expect(reads).toBe(1);
    }
  });

  test('missing task reaches the bounded initiation deadline', async () => {
    let now = 0;
    await expect(
      provisionOwnedActionTask({
        createCase: async () => ({ caseReference }),
        sendMessage: async () => 204,
        readTasks: async () => [],
        wait: async () => {
          now += 60_000;
        },
        now: () => now,
      })
    ).rejects.toThrow('within six minutes');
  });
});
