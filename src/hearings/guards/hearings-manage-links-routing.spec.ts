import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { HearingJurisdictionConfigService } from '../../app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';
import { ROUTES } from '../hearings.routes';
import * as fromHearingReducers from '../store/reducers';
import { HearingsEditGuard } from './hearings-edit-guard';

@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
class JourneyShellComponent {}

@Component({ template: '' })
class JourneyStepComponent {}

describe('Manage links routing', () => {
  const caseId = '1546518523959179';
  const journeyUrl = `/hearings/manage-links/${caseId}/group-1/hearing-1`;
  const steps = ['', 'selected-hearings', 'group-selection', 'check-your-answers', 'final-confirmation'];
  let hasHearingState: boolean;
  let roles: string[];
  let enabled: boolean;
  let harness: RouterTestingHarness;
  let router: Router;
  let resolveHearingStage: jasmine.Spy;
  let currentCaseId: string;
  let storedCaseId: string;

  beforeEach(async () => {
    hasHearingState = true;
    currentCaseId = caseId;
    storedCaseId = caseId;
    roles = ['hearing-manager'];
    enabled = true;
    const store = jasmine.createSpyObj('store', ['pipe', 'select']);
    store.pipe.and.callFake(() => of({ userInfo: { roles } }));
    store.select.and.callFake((selector: unknown) => {
      if (!hasHearingState) {
        return of(null);
      }
      return of(
        selector === fromHearingReducers.caseInfoSelector
          ? { caseReference: currentCaseId, jurisdictionId: 'SSCS', caseType: 'Benefit' }
          : { hmctsServiceID: 'ABA5' }
      );
    });
    resolveHearingStage = jasmine.createSpy('resolveHearingStage').and.returnValue([]);
    const manageLinksRoute = ROUTES.find((route) => route.path.startsWith('manage-links/'));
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
                ...manageLinksRoute,
                // Keep the production route structure and real guard; isolate backend
                // resolvers and page rendering to test navigation and activation order.
                component: JourneyShellComponent,
                resolve: { hearingStageOptions: resolveHearingStage },
                children: manageLinksRoute.children.map((route) => ({ ...route, component: JourneyStepComponent })),
              },
            ],
          },
          { path: 'cases/case-details/:jurisdiction/:caseType/:cid/hearings', component: JourneyStepComponent },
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
    }
    // Changing steps reuses the parent, as it did before moving the guard.
    expect(resolveHearingStage).toHaveBeenCalledTimes(1);
  });

  steps.forEach((step) => {
    it(`redirects a refresh of '${step || 'summary'}' to the case hearings tab before resolving journey data`, async () => {
      hasHearingState = false;
      await router.navigateByUrl(step ? `${journeyUrl}/${step}` : journeyUrl);
      await harness.fixture.whenStable();
      expect(router.url).toBe(`/cases/case-details/SSCS/Benefit/${caseId}/hearings`);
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

  it('blocks entry when the hearing configuration is disabled', async () => {
    enabled = false;
    await router.navigateByUrl(journeyUrl);
    await harness.fixture.whenStable();
    expect(router.url).toBe('/cases');
    expect(resolveHearingStage).not.toHaveBeenCalled();
  });
});
