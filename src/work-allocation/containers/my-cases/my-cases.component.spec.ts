import { Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { AlertService, LoadingService } from '@hmcts/ccd-case-ui-toolkit';
import { FeatureToggleService, FilterService } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { AppUtils } from '../../../app/app-utils';
import { UserRole } from '../../../app/models';
import { SessionStorageService } from '../../../app/services';
import { InfoMessageCommService } from '../../../app/shared/services/info-message-comms.service';
import * as fromActions from '../../../app/store';
import { AllocateRoleService } from '../../../role-access/services';
import { ConfigConstants, ListConstants, SortConstants } from '../../../work-allocation/components/constants';
import { SortOrder } from '../../../work-allocation/enums';
import { LocationDataService, WASupportedJurisdictionsService, WorkAllocationCaseService } from '../../services';
import { JurisdictionsService } from '../../services/juridictions.service';
import { MyWorkFilterReadiness } from '../../services/my-work-filter-readiness.service';
import { MyCasesComponent } from './my-cases.component';

describe('MyCasesComponent', () => {
  let component: MyCasesComponent;

  const mockSessionStorageService = jasmine.createSpyObj('SessionStorageService', ['getItem', 'setItem']);
  const mockCheckReleaseVersionService = {
    isRelease4: () => {
      return {
        subscribe: () => true,
      };
    },
  };

  const initializeComponent = ({
    changeDetectorRef = {},
    workAllocationTaskService = {},
    router = {},
    infoMessageCommService = {},
    sessionStorageService = {},
    alertService = {},
    loadingService = {},
    featureToggleService = {},
    locationDataService = {},
    waSupportedJurisdictionsService = {},
    filterService = { get: () => null },
    jurisdictionsService = {},
    allocateRoleService = {},
    httpClient = {},
    store = {},
    location = {},
    filterReadiness = null as MyWorkFilterReadiness | null,

    checkReleaseVersionService = {},
  }) =>
    new MyCasesComponent(
      changeDetectorRef as ChangeDetectorRef,
      workAllocationTaskService as WorkAllocationCaseService,
      filterService as unknown as FilterService,
      router as Router,
      infoMessageCommService as InfoMessageCommService,
      sessionStorageService as SessionStorageService,
      alertService as AlertService,
      loadingService as LoadingService,
      locationDataService as LocationDataService,
      featureToggleService as FeatureToggleService,
      waSupportedJurisdictionsService as WASupportedJurisdictionsService,
      jurisdictionsService as JurisdictionsService,
      allocateRoleService as AllocateRoleService,
      httpClient as HttpClient,
      store as Store<fromActions.State>,
      location as Location,
      filterReadiness
    );

  it('should create', () => {
    component = initializeComponent({ checkReleaseVersionService: mockCheckReleaseVersionService });

    expect(component).toBeTruthy();
  });

  it('waits for the restored filter before searching, including when a column is sorted', () => {
    const readiness = new MyWorkFilterReadiness({} as Router);
    const workAllocationTaskService = jasmine.createSpyObj('WorkAllocationCaseService', ['getMyCases']);
    workAllocationTaskService.getMyCases.and.returnValue(of({ cases: [] }));
    const storage = jasmine.createSpyObj('SessionStorageService', ['getItem', 'setItem']);
    storage.getItem.withArgs('userDetails').and.returnValue(JSON.stringify({ id: 'user-a', roles: [] }));
    const filters = jasmine.createSpyObj('FilterService', ['get', 'getStream']);
    filters.get.and.returnValue({ fields: [{ name: 'services', value: ['SSCS'] }] });
    filters.getStream.and.returnValue(of(null));
    component = initializeComponent({
      changeDetectorRef: jasmine.createSpyObj('ChangeDetectorRef', ['detectChanges']),
      workAllocationTaskService,
      sessionStorageService: storage,
      filterService: filters,
      loadingService: jasmine.createSpyObj('LoadingService', ['register', 'unregister']),
      jurisdictionsService: { getJurisdictions: () => of([]) },
      location: { getState: () => ({}) },
      filterReadiness: readiness,
    });
    component.sortedBy = { fieldName: 'startDate', order: SortOrder.ASC };
    spyOn(component, 'loadSupportedJurisdictions');
    spyOn(component, 'setupCaseWorkers');

    component.ngOnInit();
    component.onSortHandler('startDate');
    expect(workAllocationTaskService.getMyCases).not.toHaveBeenCalled();

    filters.get.and.returnValue({ fields: [{ name: 'services', value: ['IA'] }] });
    readiness.finish(true);

    expect(workAllocationTaskService.getMyCases).toHaveBeenCalledOnceWith({
      view: 'MyCases',
      searchRequest: jasmine.objectContaining({
        search_parameters: jasmine.arrayContaining([{ key: 'services', operator: 'IN', values: ['IA'] }]),
        sorting_parameters: [{ sort_by: 'startDate', sort_order: SortOrder.DESC }],
      }),
    });
    component.ngOnDestroy();
  });

  describe('getSearchCaseRequestPagination', () => {
    it('should return a SearchCaseRequest', () => {
      component = initializeComponent({
        sessionStorageService: mockSessionStorageService,
        checkReleaseVersionService: mockCheckReleaseVersionService,
      });
      component.sortedBy = {
        fieldName: 'fieldName',
        order: SortOrder.ASC,
      };

      const userInfo = { roles: [UserRole.Admin], id: 'One' };
      const locations = { fields: [{ name: 'services', value: ['services_all', 'IA'] }] };

      mockSessionStorageService.getItem.withArgs('userDetails').and.returnValue(JSON.stringify(userInfo));
      const filterGetSpy = spyOn(component['filterService'], 'get').and.returnValue(locations as any);
      spyOn(AppUtils, 'getUserRoleNames').and.returnValue([UserRole.Admin]);

      const actual = component.getSearchCaseRequestPagination();

      expect(actual).toEqual(
        jasmine.objectContaining({
          search_parameters: [
            { key: 'user', operator: 'IN', values: [`${userInfo.id}`] },
            { key: 'services', operator: 'IN', values: ['IA'] },
            { key: 'locations', operator: 'IN', values: [] },
          ],
          sorting_parameters: [
            {
              sort_by: component.sortedBy.fieldName,
              sort_order: component.sortedBy.order,
            },
          ],
          search_by: UserRole.Admin,
        })
      );

      mockSessionStorageService.getItem.calls.reset();
      expect(filterGetSpy).toHaveBeenCalledWith('my-work-filter');
    });

    it('does not use stored selections rejected by the ownership check', () => {
      const filterService = jasmine.createSpyObj('FilterService', ['get']);
      filterService.get.and.returnValue(null);
      component = initializeComponent({ sessionStorageService: mockSessionStorageService, filterService });
      component.sortedBy = { fieldName: 'fieldName', order: SortOrder.ASC };
      mockSessionStorageService.getItem.withArgs('userDetails').and.returnValue(JSON.stringify({ id: 'user-b', roles: [] }));
      spyOn(AppUtils, 'getUserRoleNames').and.returnValue([]);
      const localRead = spyOn(localStorage, 'getItem');

      const request = component.getSearchCaseRequestPagination();

      expect(request.search_parameters).toEqual([
        { key: 'user', operator: 'IN', values: ['user-b'] },
        { key: 'services', operator: 'IN', values: [] },
        { key: 'locations', operator: 'IN', values: [] },
      ]);
      expect(localRead).not.toHaveBeenCalled();
    });

    it("should return a SearchCaseRequest with user 'uid'", () => {
      component = initializeComponent({
        sessionStorageService: mockSessionStorageService,
        checkReleaseVersionService: mockCheckReleaseVersionService,
      });

      component.sortedBy = {
        fieldName: 'fieldName',
        order: SortOrder.ASC,
      };

      const userInfo = { roles: [UserRole.Admin], uid: 'UID' };
      const locations = { fields: [{ name: 'locations', value: [{ epimms_id: 'locationID' }] }] };
      mockSessionStorageService.getItem.withArgs('userDetails').and.returnValue(JSON.stringify(userInfo));
      spyOn(component['filterService'], 'get').and.returnValue(locations as any);
      spyOn(AppUtils, 'getUserRoleNames').and.returnValue([UserRole.Admin]);

      const actual = component.getSearchCaseRequestPagination();

      expect(actual).toEqual(
        jasmine.objectContaining({
          search_parameters: [
            { key: 'user', operator: 'IN', values: [`${userInfo.uid}`] },
            { key: 'services', operator: 'IN', values: [] },
            { key: 'locations', operator: 'IN', values: ['locationID'] },
          ],
          sorting_parameters: [
            {
              sort_by: component.sortedBy.fieldName,
              sort_order: component.sortedBy.order,
            },
          ],
          search_by: UserRole.Admin,
        })
      );
    });

    it('should NOT return a SearchCaseRequest', () => {
      component = initializeComponent({
        sessionStorageService: mockSessionStorageService,
        checkReleaseVersionService: mockCheckReleaseVersionService,
      });

      mockSessionStorageService.getItem.withArgs('userDetails').and.returnValue(undefined);

      const actual = component.getSearchCaseRequestPagination();

      expect(actual).toEqual(undefined);
    });
  });

  describe('getters', () => {
    const getters = [
      {
        method: 'emptyMessage',
        result: ListConstants.EmptyMessage.MyCases,
      },
      {
        method: 'sortSessionKey',
        result: SortConstants.Session.MyCases,
      },
      {
        method: 'view',
        result: ListConstants.View.MyCases,
      },
      {
        method: 'fields',
        result: ConfigConstants.MyCases,
      },
    ];
    getters.forEach(({ method, result }) => {
      it(`should return '${result}'`, () => {
        component = initializeComponent({ checkReleaseVersionService: mockCheckReleaseVersionService });

        expect(component[method]).toEqual(result);
      });
    });
  });
});
