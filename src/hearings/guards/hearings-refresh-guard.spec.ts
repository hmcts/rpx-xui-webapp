import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import * as fromAppStore from '../../app/store';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';
import { HearingJurisdictionConfigService } from '../../app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import * as fromHearingReducers from '../store/reducers';
import { HearingAmendmentsGuard } from './hearing-amendments-guard';
import { HearingsEditGuard } from './hearings-edit-guard';
import { HearingsViewGuard } from './hearings-view-guard';

describe('Hearing journey refresh', () => {
  const caseInfo = { caseReference: '1546518523959179', jurisdictionId: 'SSCS', caseType: 'Benefit' };
  let store: jasmine.SpyObj<Store<fromAppStore.State>>;
  let router: jasmine.SpyObj<Router>;
  let config: jasmine.SpyObj<HearingJurisdictionConfigService>;
  let storage: jasmine.SpyObj<SessionStorageService>;
  let saved: Map<string, string>;
  let hasCaseInfo: boolean;
  let hasHearingValues: boolean;

  beforeEach(() => {
    saved = new Map();
    hasCaseInfo = true;
    hasHearingValues = true;
    storage = jasmine.createSpyObj('sessionStorage', ['getItem']);
    storage.getItem.and.callFake((key) => saved.get(key) ?? null);
    // Written by the toolkit CaseResolver when the originating case is opened.
    saved.set(
      'caseInfo',
      JSON.stringify({
        caseId: caseInfo.caseReference,
        jurisdiction: caseInfo.jurisdictionId,
        caseType: caseInfo.caseType,
      })
    );
    router = jasmine.createSpyObj('router', ['navigate']);
    config = jasmine.createSpyObj('config', ['getHearingJurisdictionsConfig']);
    config.getHearingJurisdictionsConfig.and.returnValue(of([{ jurisdiction: 'SSCS', includeCaseTypes: ['Benefit'] }]));
    store = jasmine.createSpyObj('store', ['pipe', 'select']);
    store.pipe.and.returnValue(of({ userInfo: { roles: ['hearing-manager'] } }));
    store.select.and.callFake((selector: unknown) => {
      if (selector === fromHearingReducers.caseInfoSelector) {
        return of(hasCaseInfo ? caseInfo : null);
      }
      return of(hasHearingValues ? { hmctsServiceID: 'ABA5' } : null);
    });
  });

  const guards = [
    {
      name: 'edit',
      create: (store, config, router, storage) => new HearingsEditGuard(store, store, config, router, storage),
    },
    {
      name: 'view',
      create: (store, config, router, storage) => new HearingsViewGuard(store, store, config, router, storage),
    },
    {
      name: 'amendments',
      create: (store, config, router, storage) => new HearingAmendmentsGuard(store, config, store, router, storage),
    },
  ];

  guards.forEach(({ name, create }) => {
    it(`returns to the same case hearings tab after refreshing the ${name} journey`, () => {
      create(store, config, router, storage)
        .canActivate()
        .subscribe((allowed) => expect(allowed).toBeTrue());
      expect(router.navigate).not.toHaveBeenCalled();

      // A new guard and empty store represent the application after a reload.
      hasCaseInfo = false;
      hasHearingValues = false;
      create(store, config, router, storage)
        .canActivate()
        .subscribe((allowed) => expect(allowed).toBeFalse());

      expect(router.navigate).toHaveBeenCalledOnceWith([
        '/cases/case-details',
        caseInfo.jurisdictionId,
        caseInfo.caseType,
        caseInfo.caseReference,
        'hearings',
      ]);
    });

    it(`returns to the hearings tab once when ${name} hearing values are missing`, () => {
      hasHearingValues = false;
      create(store, config, router, storage)
        .canActivate()
        .subscribe((allowed) => expect(allowed).toBeFalse());
      expect(router.navigate).toHaveBeenCalledOnceWith([`/cases/case-details/SSCS/Benefit/${caseInfo.caseReference}/hearings`]);
    });

    [
      null,
      '',
      '{invalid-json',
      '{}',
      'null',
      JSON.stringify({ caseId: '../other-route', jurisdiction: 'SSCS', caseType: 'Benefit' }),
      JSON.stringify({ caseId: caseInfo.caseReference }),
      JSON.stringify({ caseId: caseInfo.caseReference, jurisdiction: 'SSCS' }),
      JSON.stringify({ caseId: caseInfo.caseReference, caseType: 'Benefit' }),
    ].forEach((storedCaseInfo) => {
      it(`falls back to the case list for ${name} without valid stored case info: ${storedCaseInfo}`, () => {
        hasCaseInfo = false;
        saved.set('caseInfo', storedCaseInfo);
        create(store, config, router, storage)
          .canActivate()
          .subscribe((allowed) => expect(allowed).toBeFalse());
        expect(router.navigate).toHaveBeenCalledOnceWith(['cases']);
      });
    });

    it(`denies ${name} navigation when the hearing feature is disabled`, () => {
      config.getHearingJurisdictionsConfig.and.returnValue(of([]));
      create(store, config, router, storage)
        .canActivate()
        .subscribe((allowed) => expect(allowed).toBeFalse());
      expect(router.navigate).toHaveBeenCalledOnceWith(['cases']);
    });
  });
});
