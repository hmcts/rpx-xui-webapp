import { of } from 'rxjs';
import { UserDetails } from '../../models/user-details.model';
import { CurrentUserService } from './current-user.service';

describe('CurrentUserService compatibility', () => {
  let storage: Storage;
  let details: UserDetails;

  beforeEach(() => {
    CurrentUserService.resetUserDetails();
    const values = new Map<string, string>();
    storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } as unknown as Storage;
    details = {
      userInfo: {
        id: 'user-1',
        forename: 'Test',
        surname: 'User',
        email: 'test@example.com',
        active: true,
        roles: ['caseworker'],
        token: 'secret-token',
      },
      canShareCases: true,
      sessionTimeout: { idleModalDisplayTime: 10, totalIdleTime: 20 },
      roleAssignmentInfo: [{ isCaseAllocator: true, roleName: 'case-allocator' }],
    };
  });

  afterEach(() => CurrentUserService.resetUserDetails());

  it('preserves roles, assignments, permissions and timeouts without persisting the token', () => {
    CurrentUserService.setUserDetails(storage, details);
    const sessionUser = { ...details.userInfo };
    delete sessionUser.token;
    expect(CurrentUserService.readUserDetails(storage)).toEqual({
      ...details,
      userInfo: sessionUser,
    });
    expect(storage.getItem('userDetails')).not.toContain('secret-token');
    expect(CurrentUserService.getTransientToken(storage)).toBe('secret-token');
  });

  it('uses the supplied observable for complete role assignments', () => {
    const service = new CurrentUserService(storage, of(details));
    service.getUserDetails().subscribe((actual) => expect(actual).toEqual(details));
  });

  it('clears permissions and transient credentials when the session resets', () => {
    CurrentUserService.setUserDetails(storage, details);
    CurrentUserService.resetUserDetails();
    expect(CurrentUserService.readUserDetails(storage).canShareCases).toBeFalse();
    expect(CurrentUserService.readUserDetails(storage).userInfo).toBeNull();
    expect(CurrentUserService.getTransientToken(storage)).toBeNull();
  });
});
