import { test, expect, request } from '@playwright/test';
import sinon from 'sinon';
import { createPrlHearingsCase, findPrlWorkAllocationCourt } from '../../E2E/utils/test-setup/prlHearingsCaseSetup';
import { setupEnvironment, setupIdentity, transportFailure } from './prl-hearings-error.mock';

for (const operation of ['create case', 'find court']) {
  test(`PRL ${operation} reports transport failures without authentication headers`, async () => {
    const original = { ...process.env };
    Object.assign(process.env, setupEnvironment);
    const dispose = sinon.stub().resolves();
    const stub = sinon.stub(request, 'newContext').resolves({
      post: sinon.stub().rejects(new Error(transportFailure)),
      dispose,
    } as never);
    try {
      const result = await Promise.allSettled([
        operation === 'create case'
          ? createPrlHearingsCase('234946', setupIdentity)
          : findPrlWorkAllocationCourt(['234946'], setupIdentity),
      ]);
      expect(result[0].status).toBe('rejected');
      if (result[0].status !== 'rejected') throw new Error('Expected a transport failure');
      const error = result[0].reason as Error;
      expect(error.message).toContain('Timeout 20000ms');
      expect(error.stack).not.toContain('synthetic-user-token');
      expect(error.stack).not.toContain('synthetic-service-token');
      expect(error.cause).toBeUndefined();
      expect(dispose.calledOnce).toBe(true);
    } finally {
      stub.restore();
      for (const key of Object.keys(setupEnvironment)) {
        if (original[key] === undefined) delete process.env[key];
        else process.env[key] = original[key];
      }
    }
  });
}
