import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router, RouterOutlet, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Store } from '@ngrx/store';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { filter, take } from 'rxjs/operators';
import { HearingJurisdictionConfigService } from '../../app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';
import { ROUTES } from '../hearings.routes';
import * as fromHearingReducers from '../store/reducers';
import { HearingsEditGuard } from './hearings-edit-guard';
import * as fromHearingStore from '../store';

@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
class JourneyShellComponent {}

@Component({ template: '' })
class JourneyStepComponent {}

describe('Manage links routing', () => {
  const caseId = '1546518523959179';
  const journeyUrl = `/hearings/manage-links/${caseId}/group-1/hearing-1`;
  const steps = ['', 'selected-hearings', 'group-selection', 'check-your-answers', 'final-confirmation'];
  let hasHearingState: boolean;
  let hasHearingValues: boolean;
  let roles: string[];
  let enabled: boolean;
  let harness: RouterTestingHarness;
  let router: Router;
  let resolveHearingStage: jasmine.Spy;
  let currentCaseId: string;
  let storedCaseId: string;
  let store: { pipe: jasmine.Spy; select: jasmine.Spy; dispatch: jasmine.Spy };
  let hearingValues: BehaviorSubject<any>;
  let failRestore: boolean;

  beforeEach(async () => {
    hasHearingState = true;
    hasHearingValues = true;
    currentCaseId = caseId;
    storedCaseId = caseId;
    roles = ['hearing-manager'];
    enabled = true;
    store = jasmine.createSpyObj('store', ['pipe', 'select', 'dispatch']);
    failRestore = false;
    hearingValues = new BehaviorSubject({ serviceHearingValuesModel: null, lastError: null });
    store.pipe.and.callFake(() => of({ userInfo: { roles } }));
    store.select.and.callFake((selector: unknown) => {
      if (selector === fromHearingStore.getHearingValues) {
        return hearingValues;
      }
      if (!hasHearingState) {
        return of(null);
      }
      return of(
        selector === fromHearingReducers.caseInfoSelector
          ? { caseReference: currentCaseId, jurisdictionId: 'SSCS', caseType: 'Benefit' }
          : hasHearingValues
            ? { hmctsServiceID: 'ABA5', caseId: currentCaseId, publicCaseName: `Case ${currentCaseId}` }
            : null
      );
    });
    store.dispatch.and.callFake((action: any) => {
      if (action instanceof fromHearingStore.ResetHearingValues) {
        hasHearingValues = false;
        hearingValues.next({ serviceHearingValuesModel: null, lastError: null });
      } else if (action instanceof fromHearingStore.StoreJurisdictionAndCaseRef) {
        currentCaseId = action.payload.caseReference;
        hasHearingState = true;
      } else if (action instanceof fromHearingStore.LoadHearingValues) {
        queueMicrotask(() => {
          hasHearingValues = !failRestore;
          hearingValues.next(
            failRestore
              ? { serviceHearingValuesModel: null, lastError: { status: 403 } }
              : {
                  serviceHearingValuesModel: {
                    hmctsServiceID: 'ABA5',
                    caseId: action.payload.caseReference,
                    publicCaseName: `Case ${action.payload.caseReference}`,
                  },
                  lastError: null,
                }
          );
        });
      }
    });
    resolveHearingStage = jasmine.createSpy('resolveHearingStage').and.returnValue([]);
    const manageLinksRoute = ROUTES.find((route) => route.path.startsWith('manage-links/'));
    const requestRoute = ROUTES.find((route) => route.path === 'request');
    const linkRoute = ROUTES.find((route) => route.path.startsWith('link/'));
    TestBed.configureTestingModule({
      providers: [
        HearingsEditGuard,
        { provide: Store, useValue: store },
        {
          provide: SessionStorageService,
          useValue: { getItem: () => JSON.stringify({ caseId: storedCaseId, jurisdiction: 'SSCS', caseType: 'Benefit' }) },
        },
        {
          provide: HearingJurisdictionConfigService,
          useValue: {
            getHearingJurisdictionsConfig: () => of(enabled ? [{ jurisdiction: 'SSCS', includeCaseTypes: ['Benefit'] }] : []),
          },
        },
        provideRouter([
          {
            path: 'hearings',
            children: [
              {
                ...linkRoute,
                component: JourneyShellComponent,
                resolve: { hearingStageOptions: resolveHearingStage },
                children: linkRoute.children.map((route) => ({ ...route, component: JourneyStepComponent })),
              },
              {
                ...requestRoute,
                component: JourneyShellComponent,
                children: requestRoute.children
                  .filter((route) => ['hearing-attendance', 'hearing-timing', 'hearing-confirmation'].includes(route.path))
                  .map((route) => ({ ...route, component: JourneyStepComponent, resolve: {} })),
              },
              {
                ...manageLinksRoute,
                // Keep the production route structure and real guard; isolate backend
                // resolvers and page rendering to test navigation and activation order.
                component: JourneyShellComponent,
                resolve: { hearingStageOptions: resolveHearingStage },
                children: manageLinksRoute.children.map((route) => ({ ...route, component: JourneyStepComponent })),
              },
            ],
          },
          { path: 'cases/case-details/:jurisdiction/:caseType/:cid', component: JourneyStepComponent },
          { path: 'cases', component: JourneyStepComponent },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create();
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
  });

  it('allows a hearing manager to progress through all steps, go back, and return to the summary', async () => {
    for (const step of [...steps, 'selected-hearings', '']) {
      const url = step ? `${journeyUrl}/${step}` : journeyUrl;
      await harness.navigateByUrl(url);
      expect(router.url).toBe(url);
      expect((TestBed.inject(Location).getState() as { hearingCaseInfo: object }).hearingCaseInfo).toEqual({
        caseReference: caseId,
        jurisdictionId: 'SSCS',
        caseType: 'Benefit',
      });
    }
    // Changing steps reuses the parent, as it did before moving the guard.
    expect(resolveHearingStage).toHaveBeenCalledTimes(1);
  });

  steps.forEach((step) => {
    it(`redirects a refresh of '${step || 'summary'}' to the case hearings tab before resolving journey data`, async () => {
      hasHearingState = false;
      await router.navigateByUrl(step ? `${journeyUrl}/${step}` : journeyUrl);
      await harness.fixture.whenStable();
      expect(router.url).toBe(`/cases/case-details/SSCS/Benefit/${caseId}#Hearings`);
      expect(resolveHearingStage).not.toHaveBeenCalled();
    });

    it(`blocks direct entry to '${step || 'summary'}' without the hearing manager role`, async () => {
      roles = ['hearing-viewer'];
      await router.navigateByUrl(step ? `${journeyUrl}/${step}` : journeyUrl);
      await harness.fixture.whenStable();
      expect(router.url).toBe('/cases');
      expect(resolveHearingStage).not.toHaveBeenCalled();
    });
  });

  ['link', 'manage-links'].forEach((kind) => {
    [true, false].forEach((keepStore) => {
      it(`Back restores the ${kind} page for A with ${keepStore ? 'B in the store' : 'no hearing state'}`, async () => {
        const location = TestBed.inject(Location);
        const originalUrl =
          kind === 'link' ? `/hearings/link/${caseId}/hearing-1/group-selection` : `${journeyUrl}/selected-hearings`;
        await harness.navigateByUrl(originalUrl);
        storedCaseId = currentCaseId = '1111222233334444';
        await harness.navigateByUrl(`/cases/case-details/SSCS/Benefit/${storedCaseId}#Hearings`);
        hasHearingState = keepStore;
        const navigation = firstValueFrom(
          router.events.pipe(
            filter((event) => event instanceof NavigationEnd),
            take(1)
          )
        );
        location.back();
        await navigation;
        await harness.fixture.whenStable();
        expect(router.url).toBe(originalUrl);
        expect(currentCaseId).toBe(caseId);
        expect(hearingValues.value.serviceHearingValuesModel.publicCaseName).toBe(`Case ${caseId}`);
        expect(store.dispatch).toHaveBeenCalledWith(
          new fromHearingStore.LoadHearingValues({
            caseReference: caseId,
            jurisdictionId: 'SSCS',
            caseType: 'Benefit',
          })
        );
        if (kind === 'manage-links') {
          expect(store.dispatch).toHaveBeenCalledWith(
            new fromHearingStore.LoadLinkedHearingGroup({
              groupId: 'group-1',
              hearingId: 'hearing-1',
              caseId,
            })
          );
        }
        // A new application load has no journey data and must select A's Hearings tab.
        const historyState = location.getState() as Record<string, unknown>;
        await harness.navigateByUrl('/cases');
        hasHearingState = false;
        await router.navigateByUrl(originalUrl, { state: historyState });
        await harness.fixture.whenStable();
        expect(router.url).toBe(`/cases/case-details/SSCS/Benefit/${caseId}#Hearings`);
      });
    });
  });

  ['role', 'configuration'].forEach((permission) => {
    it(`does not restore a linking page after its ${permission} permission is removed`, async () => {
      const location = TestBed.inject(Location);
      await harness.navigateByUrl(journeyUrl);
      currentCaseId = storedCaseId = '1111222233334444';
      await harness.navigateByUrl(`/cases/case-details/SSCS/Benefit/${storedCaseId}#Hearings`);
      if (permission === 'role') {
        roles.splice(0, roles.length, 'hearing-viewer');
      } else {
        enabled = false;
      }
      const navigation = firstValueFrom(
        router.events.pipe(
          filter((event) => event instanceof NavigationEnd),
          take(1)
        )
      );
      location.back();
      await navigation;
      await harness.fixture.whenStable();
      expect(router.url).toBe('/cases');
      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  it('does not open the linking page when restoring hearing values fails', async () => {
    const location = TestBed.inject(Location);
    await harness.navigateByUrl(journeyUrl);
    storedCaseId = currentCaseId = '1111222233334444';
    await harness.navigateByUrl(`/cases/case-details/SSCS/Benefit/${storedCaseId}#Hearings`);
    failRestore = true;
    const navigation = firstValueFrom(
      router.events.pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1)
      )
    );
    location.back();
    await navigation;
    await harness.fixture.whenStable();
    expect(router.url).toBe(`/cases/case-details/SSCS/Benefit/${caseId}#Hearings`);
  });

  it('allows confirmation after submission clears hearing values', async () => {
    await harness.navigateByUrl('/hearings/request/hearing-attendance');
    hasHearingValues = false;
    await harness.navigateByUrl('/hearings/request/hearing-confirmation');
    expect(router.url).toBe('/hearings/request/hearing-confirmation');
    expect((TestBed.inject(Location).getState() as { hearingCaseInfo: object }).hearingCaseInfo).toEqual({
      caseReference: caseId,
      jurisdictionId: 'SSCS',
      caseType: 'Benefit',
    });
  });

  it('protects restored request steps when their parent route is reused', async () => {
    await harness.navigateByUrl('/hearings/request/hearing-attendance');
    const originalState = TestBed.inject(Location).getState() as Record<string, unknown>;
    await harness.navigateByUrl(`/cases/case-details/SSCS/Benefit/${caseId}#Hearings`);
    currentCaseId = storedCaseId = '1111222233334444';
    await harness.navigateByUrl('/hearings/request/hearing-attendance');
    await router.navigateByUrl('/hearings/request/hearing-timing', { state: originalState });
    await harness.fixture.whenStable();
    expect(router.url).toBe(`/cases/case-details/SSCS/Benefit/${caseId}#Hearings`);
  });

  it('blocks entry when the hearing configuration is disabled', async () => {
    enabled = false;
    await router.navigateByUrl(journeyUrl);
    await harness.fixture.whenStable();
    expect(router.url).toBe('/cases');
    expect(resolveHearingStage).not.toHaveBeenCalled();
  });
});
