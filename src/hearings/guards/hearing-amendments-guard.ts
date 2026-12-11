import { Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import * as fromAppStore from '../../app/store';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';
import { HearingsGuard } from './hearings-guard';

import { Observable } from 'rxjs';
import { HearingJurisdictionConfigService } from 'src/app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { Router } from '@angular/router';

@Injectable()
export class HearingAmendmentsGuard extends HearingsGuard {
  constructor(
    protected readonly appStore: Store<fromAppStore.State>,
    protected readonly hearingJurisdictionConfigService: HearingJurisdictionConfigService,
    protected readonly hearingStore: Store<fromAppStore.State>,
    protected readonly router: Router,
    protected readonly sessionStorageService: SessionStorageService
  ) {
    super(appStore, hearingJurisdictionConfigService, hearingStore, router, sessionStorageService);
  }

  canActivate(): Observable<boolean> {
    return super.hasMatchedPermissions();
  }
}
