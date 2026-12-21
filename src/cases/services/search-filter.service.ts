import { Injectable } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { AbstractAppConfig, HttpService, RequestOptionsBuilder, SearchService } from '@hmcts/ccd-case-ui-toolkit';
import { Observable } from 'rxjs';
import { Utils } from '../utils/utils';

@Injectable()
export class SearchFilterService {
  public metadataFields: string[];

  constructor(
    private readonly ccdSearchService: SearchService,
    private readonly appConfig: AbstractAppConfig,
    private readonly httpService: HttpService,
    private readonly requestOptionsBuilder: RequestOptionsBuilder
  ) {}

  public search(payload, isElasticSearchEnabled: boolean = false): Observable<any> {
    const {
      jurisdictionId,
      caseTypeId,
      metadataFilters,
      caseFilters,
      view,
      sortParameters,
      textInputFields,
    } = this.getParams(payload);

    if (isElasticSearchEnabled && view === 'WORKBASKET' && Array.isArray(textInputFields)) {
      metadataFilters.workbasket_text_input_fields = JSON.stringify(textInputFields);
    }

    return isElasticSearchEnabled
      ? (this.ccdSearchService.searchCases(caseTypeId, metadataFilters, caseFilters, view, sortParameters) as any)
      : (this.ccdSearchService.search(jurisdictionId, caseTypeId, metadataFilters, caseFilters, view) as any);
  }

  private getParams(payload: any) {
    const filter = payload.selected;
    let searchParams = {};
    this.metadataFields = filter.metadataFields;
    const caseStateIds = this.getCaseStateIds(filter.caseState);
    if (caseStateIds.length > 0) {
      searchParams = {
        ...searchParams,
        state: caseStateIds.join(','),
      };
    }
    if (filter.page) {
      searchParams = {
        ...searchParams,
        page: filter.page,
      };
    }
    const jurisdictionId = filter.jurisdiction ? filter.jurisdiction.id : null;
    const caseTypeId = filter.caseType.id;
    const filters = this.getCaseFilterFromFormGroup(filter.formGroup);
    const caseFilters = filters.caseFilter;
    const metadataFilters = Object.assign(searchParams, filters.metadataFilter);
    const view = filter.view;
    const sortParameters = payload.sortParameters;
    const textInputFields = filter.textInputFields;

    return { jurisdictionId, caseTypeId, metadataFilters, caseFilters, view, sortParameters, textInputFields };
  }

  private getCaseStateIds(caseState): string[] {
    const states = Array.isArray(caseState) ? caseState : caseState ? [caseState] : [];
    return states.map((state) => state.id).filter(Boolean);
  }

  private getCaseFilterFromFormGroup(formGroup?: FormGroup): { caseFilter; metadataFilter } {
    const result = {
      caseFilter: {},
      metadataFilter: {},
    };

    if (formGroup) {
      this.buildFormDetails('', result, formGroup.value);
    }
    return result;
  }

  private buildFormDetails(parentPrefix: string, target: object, formGroupValue: object): void {
    let prefix = parentPrefix;
    if (parentPrefix && parentPrefix.length > 0) {
      prefix = `${parentPrefix}.`;
    }
    for (const attributeName of Object.keys(formGroupValue)) {
      const value = formGroupValue[attributeName];
      if (Utils.isStringOrNumber(value)) {
        const filterType = Utils.getFilterType(attributeName, this.metadataFields);
        this.addFilterValue(target[filterType], prefix + Utils.sanitiseMetadataFieldName(filterType, attributeName), value);
      } else if (value) {
        if (Array.isArray(value) && value.length > 0) {
          if (Utils.isStringOrNumber(value[0])) {
            const filterType = Utils.getFilterType(attributeName, this.metadataFields);
            this.addFilterValue(target[filterType], prefix + Utils.sanitiseMetadataFieldName(filterType, attributeName), value);
          } else {
            value.forEach((item) => this.buildCollectionFormDetails(prefix + attributeName, target, item));
          }
        } else {
          this.buildFormDetails(prefix + attributeName, target, value);
        }
      }
    }
  }

  private buildCollectionFormDetails(parentPrefix: string, target: object, item: object): void {
    if (item && Object.prototype.hasOwnProperty.call(item, 'value')) {
      this.buildFormDetails(`${parentPrefix}.value`, target, item['value']);
    } else {
      this.buildFormDetails(parentPrefix, target, item);
    }
  }

  private addFilterValue(target: object, key: string, value): void {
    if (target[key] === undefined) {
      target[key] = value;
    } else if (Array.isArray(target[key])) {
      target[key] = target[key].concat(value);
    } else {
      target[key] = [target[key]].concat(value);
    }
  }

  public findPaginationMetadata(payload): Observable<any> {
    const { jurisdictionId, caseTypeId, metadataFilters, caseFilters } = this.getParams(payload);
    const url = `${this.appConfig.getCaseDataUrl()}/caseworkers/:uid/jurisdictions/${jurisdictionId}/case-types/${caseTypeId}/cases/pagination_metadata`;
    delete metadataFilters.page;
    const options = this.requestOptionsBuilder.buildOptions(metadataFilters, caseFilters);
    return this.httpService.get(url, options) as any;
  }
}
