import { Component, OnDestroy, OnInit, Optional, ChangeDetectionStrategy } from '@angular/core';
import { FormArray, FormBuilder, FormGroup } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store, select } from '@ngrx/store';
import { HearingsService } from '../../../services/hearings.service';
import { Subscription } from 'rxjs';
import { HearingLinkedSelectionEnum, HearingSummaryEnum, Mode } from '../../../models/hearings.enum';
import {
  HearingDetailModel,
  LinkedHearingGroupMainModel,
  ServiceLinkedCasesModel,
  ServiceLinkedCasesWithHearingsModel,
} from '../../../models/linkHearings.model';
import { LovRefDataModel } from '../../../models/lovRefData.model';
import * as fromHearingStore from '../../../store';
import { HearingsUtils } from '../../../utils/hearings.utils';
import { ValidatorsUtils } from '../../../utils/validators.utils';

@Component({
  standalone: false,
  selector: 'exui-linked-hearings-with-case',
  templateUrl: './linked-hearings-with-case.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./linked-hearings-with-case.component.scss'],
})
export class LinkedHearingsWithCaseComponent implements OnInit, OnDestroy {
  public isManageLink: boolean;
  public isHearingsPreSelected: boolean;
  public caseId: string;
  public hearingGroupRequestId: string;
  public hearingId: string;
  public caseName: string;
  public linkedHearingSelectionError: string;
  public errors: { id: string; message: string }[] = [];
  public linkedCases: ServiceLinkedCasesWithHearingsModel[] = [];
  public linkedCasesWithNoAccessToLoggedInUser: ServiceLinkedCasesModel[];
  public linkedHearingGroup: LinkedHearingGroupMainModel;
  public sub: Subscription;
  public linkHearingForm: FormGroup;
  public caseTitle: string;
  public caseReference: string;
  public isHearingsAvailable: boolean;
  public showIncorrectLinkReasonMessage: boolean = false;
  public linkedHearingEnum = HearingLinkedSelectionEnum;
  public mode: Mode;
  public showSpinner: boolean = true;
  public hearingStageOptions: LovRefDataModel[];
  public jurisdiction: string;
  public caseType: string;

  public message: string =
    'Hearings may be unavailable due to their status, or if they are already linked to another hearing.\nOnly hearings from cases linked to this case will appear in this list.';

  constructor(
    private readonly hearingStore: Store<fromHearingStore.State>,
    private readonly validators: ValidatorsUtils,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly fb: FormBuilder,
    @Optional() private readonly hearingsService?: HearingsService
  ) {
    this.isManageLink = this.route.snapshot.data.mode === Mode.MANAGE_HEARINGS;
    this.mode = this.route.snapshot.data.mode;
    this.caseId = this.route.snapshot.params.caseId;
    this.hearingGroupRequestId = this.route.snapshot.params.hearingGroupRequestId;
    this.hearingId = this.route.snapshot.params.hearingId;
    this.hearingStageOptions = this.route.snapshot.data.hearingStageOptions;
  }

  public ngOnInit(): void {
    this.sub = this.hearingStore.pipe(select(fromHearingStore.getHearingsFeatureState)).subscribe((state) => {
      this.caseName = state.hearingValues.serviceHearingValuesModel
        ? state.hearingValues.serviceHearingValuesModel.publicCaseName
        : '';
      if (state.hearingLinks && state.hearingLinks.serviceLinkedCasesWithHearings) {
        const serviceLinkedCasesWithHearings = state.hearingLinks.serviceLinkedCasesWithHearings;
        this.isHearingsSelected(serviceLinkedCasesWithHearings);
        this.linkedCases = serviceLinkedCasesWithHearings.filter((caseInfo) => this.shouldIncludeCase(caseInfo));
        const otherLinkedCaseReasons = state.hearingLinks.serviceLinkedCases
          ? state.hearingLinks.serviceLinkedCases
              .filter((linkedCase) => String(linkedCase.caseReference) !== String(this.caseId))
              .map((linkedCase) => linkedCase.reasonsForLink)
          : serviceLinkedCasesWithHearings
              .filter((linkedCase) => String(linkedCase.caseRef) !== String(this.caseId))
              .map((linkedCase) => linkedCase.reasonsForLink);
        this.showIncorrectLinkReasonMessage =
          !this.linkedCases.some((caseInfo) => String(caseInfo.caseRef) !== String(this.caseId)) &&
          otherLinkedCaseReasons.length > 0 &&
          otherLinkedCaseReasons.every((reasons) => !reasons?.includes(HearingsUtils.HEARING_LINK_REASON_CODE));
        this.linkedCasesWithNoAccessToLoggedInUser =
          this.linkedCases &&
          state.hearingLinks.serviceLinkedCases?.filter(
            (linkedCase) => !serviceLinkedCasesWithHearings.map((x) => x.caseRef).includes(linkedCase.caseReference)
          );
        this.linkedHearingGroup = state.hearingLinks.linkedHearingGroup;
        if (state.hearingLinks.lastError) {
          this.errors.push({ id: 'httpError', message: HearingSummaryEnum.BackendError });
        }
        this.jurisdiction = state?.hearingValues?.caseInfo?.jurisdictionId;
        this.caseType = state?.hearingValues?.caseInfo?.caseType;
        this.initForm();
        this.getHearingsAvailable();
        this.showSpinner = false;
      }
    });
  }

  public get pageMode(): typeof Mode {
    return Mode;
  }

  public get getCasesFormValue(): FormArray {
    return this.linkHearingForm.get('linkedCasesWithHearings') as FormArray;
  }

  public isHearingsSelected(linkedCases: ServiceLinkedCasesWithHearingsModel[]) {
    linkedCases.forEach((caseInfo) => {
      if (caseInfo.caseHearings && caseInfo.caseHearings.find((hearingInfo) => hearingInfo.isSelected === true)) {
        this.isHearingsPreSelected = true;
      }
    });
  }

  public get getCasesFormArray(): FormArray | null {
    if (this.linkedCases) {
      return this.fb.array(
        this.linkedCases
          .filter((caseInfo: ServiceLinkedCasesWithHearingsModel) => this.shouldIncludeCase(caseInfo))
          .map((caseInfo: ServiceLinkedCasesWithHearingsModel) =>
            this.fb.group({
              caseRef: caseInfo.caseRef,
              caseName: caseInfo.caseName,
              reasonsForLink: this.fb.array(caseInfo.reasonsForLink),
              caseHearings: this.getHearingsFormArray(caseInfo.caseHearings, caseInfo.caseRef),
            })
          )
      );
    }
    return null;
  }

  public hasHearingLinkReason(caseInfo: ServiceLinkedCasesWithHearingsModel): boolean {
    return caseInfo.reasonsForLink?.includes(HearingsUtils.HEARING_LINK_REASON_CODE);
  }

  // check if is the current hearing
  public hasCurrentHearing(caseInfo: ServiceLinkedCasesWithHearingsModel): boolean {
    return (
      String(caseInfo.caseRef) === String(this.caseId) &&
      !!caseInfo.caseHearings?.map((hearingInfo) => String(hearingInfo.hearingID)).includes(String(this.hearingId))
    );
  }

  // should be included if hearing reason is linked for hearing or if it is the current hearing
  public shouldIncludeCase(caseInfo: ServiceLinkedCasesWithHearingsModel): boolean {
    return this.hasHearingLinkReason(caseInfo) || this.hasCurrentHearing(caseInfo);
  }

  public getHearingsFormArray(hearings: HearingDetailModel[] = [], caseRef?: string): FormArray {
    return this.fb.array(
      hearings.map((hearingInfo: HearingDetailModel) =>
        this.fb.group({
          hearingID: hearingInfo.hearingID,
          hearingRequestDateTime: hearingInfo.hearingRequestDateTime,
          hearingType: hearingInfo.hearingType,
          hmcStatus: hearingInfo.hmcStatus,
          lastResponseReceivedDateTime: hearingInfo.lastResponseReceivedDateTime,
          responseVersion: hearingInfo.responseVersion,
          hearingListingStatus: hearingInfo.hearingListingStatus,
          listAssistCaseStatus: hearingInfo.listAssistCaseStatus,
          hearingIsLinkedFlag: hearingInfo.hearingIsLinkedFlag,
          hearingGroupRequestId: hearingInfo.hearingGroupRequestId,
          hearingDaySchedule: hearingInfo.hearingDaySchedule,
          exuiSectionStatus: hearingInfo.exuiSectionStatus,
          exuiDisplayStatus: hearingInfo.exuiDisplayStatus,
          isSelected: this.shouldSelected(hearingInfo, caseRef),
        })
      )
    );
  }

  public shouldSelected(hearingInfo: HearingDetailModel, caseRef?: string): boolean {
    if (caseRef && this.isCurrentHearing(caseRef, hearingInfo.hearingID)) {
      // ensure current case hearing selected by default
      return true;
    }
    return this.isManageLink
      ? !!this.linkedHearingGroup.hearingsInGroup &&
          this.linkedHearingGroup.hearingsInGroup
            .map((groupHearing) => String(groupHearing.hearingId))
            .includes(String(hearingInfo.hearingID))
      : hearingInfo.isSelected;
  }

  // Note: String checks because data can sometimes be numbers
  public isCurrentHearing(caseRef: string, hearingId: string): boolean {
    return String(caseRef) === String(this.caseId) && String(hearingId) === String(this.hearingId);
  }

  public initForm(): void {
    this.linkHearingForm = this.fb.group(
      {
        linkedCasesWithHearings: this.getCasesFormArray,
      },
      { validator: this.validators.validateLinkedHearings() }
    );
  }

  public getHearingsAvailable() {
    this.isHearingsAvailable = false;
    this.linkedCases.forEach((caseInfo) => {
      if (caseInfo.caseRef !== this.caseId && caseInfo.caseHearings?.length > 0) {
        this.isHearingsAvailable = true;
      }
    });
  }

  public getHearingsFormValue(casePos: number, hearingPos?: number): FormArray {
    const formArray: FormArray = this.getCasesFormValue.controls[casePos].get('caseHearings') as FormArray;
    if (String(hearingPos && formArray.controls[hearingPos].get('hearingID').value) === this.hearingId) {
      this.updateLinkedCase(casePos, hearingPos);
    }
    return formArray;
  }

  public updateLinkedCase(casePos: number, hearingPos: number) {
    this.clearHearings(casePos);
    this.getHearingsFormValue(casePos).controls[hearingPos].get('isSelected').setValue(true);
  }

  public saveLinkedHearingInfo(): void {
    this.hearingStore.dispatch(
      new fromHearingStore.LoadServiceLinkedCasesWithHearingsSuccess(this.linkHearingForm.value.linkedCasesWithHearings)
    );
    this.navigate();
  }

  // Note: Current case hearing will be unlinked when this action is performed
  public onUnlinkHearings(): void {
    this.hearingStore.dispatch(
      new fromHearingStore.ManageLinkedHearingGroup({
        linkedHearingGroup: null,
        caseId: this.caseId,
        hearingGroupRequestId: this.hearingGroupRequestId,
        hearingId: this.hearingId,
      })
    );
  }

  public isGetHearingsSelected(): boolean {
    let isHearingsSelected = false;
    this.linkHearingForm.value.linkedCasesWithHearings.forEach((caseInfo) => {
      if (
        caseInfo.caseHearings?.some(
          // is selected and not current hearing
          (hearingInfo: HearingDetailModel) =>
            hearingInfo.isSelected === true && !this.isCurrentHearing(caseInfo.caseRef, hearingInfo.hearingID)
        )
      ) {
        isHearingsSelected = true;
      }
    });
    return isHearingsSelected;
  }

  public onSubmit() {
    this.hearingsService?.recordAction('continue');
    if (this.isManageLink) {
      if (this.isGetHearingsSelected()) {
        this.saveLinkedHearingInfo();
      } else {
        this.onUnlinkHearings();
      }
    } else {
      this.errors = [];
      this.linkedHearingSelectionError = null;
      if (this.linkHearingForm.valid && this.isGetHearingsSelected()) {
        this.saveLinkedHearingInfo();
      } else {
        this.linkedHearingSelectionError = this.linkedHearingEnum.ValidSelectionError;
        this.hearingsService?.recordValidationFailure('form');
        this.errors.push({ id: 'linked-form', message: this.linkedHearingEnum.ValidSelectionError });
      }
    }
  }

  public clearHearings(casePos: number): void {
    this.linkedCases[casePos].caseHearings.forEach((hearingInfo, pos) => {
      this.getHearingsFormValue(casePos).controls[pos].get('isSelected').setValue(false);
    });
  }

  public isSelectable(hearing: HearingDetailModel): boolean {
    const isLinkable = hearing.hearingIsLinkedFlag && !hearing.hearingGroupRequestId;
    if (this.isManageLink) {
      return this.hearingGroupRequestId === hearing.hearingGroupRequestId || isLinkable;
    }
    return isLinkable;
  }

  public navigate(): void {
    if (this.mode === this.pageMode.MANAGE_HEARINGS) {
      if (this.linkHearingForm.valid) {
        this.router.navigate([
          '/',
          'hearings',
          'manage-links',
          this.caseId,
          this.hearingGroupRequestId,
          this.hearingId,
          'group-selection',
        ]);
      } else {
        this.router.navigate([
          '/',
          'hearings',
          'manage-links',
          this.caseId,
          this.hearingGroupRequestId,
          this.hearingId,
          'check-your-answers',
        ]);
      }
    } else {
      this.router.navigate(['/', 'hearings', 'link', this.caseId, this.hearingId, 'group-selection']);
    }
  }

  public navigateToCaseHearing(caseId: string): void {
    this.router.navigate(['/', 'cases', 'case-details', this.jurisdiction, this.caseType, caseId, 'hearings']);
  }

  public onBack(): void {
    this.hearingsService?.recordAction('back');
    if (this.isManageLink) {
      this.router.navigate(['/', 'hearings', 'manage-links', this.caseId, this.hearingGroupRequestId, this.hearingId]);
    } else {
      this.router.navigate(['/', 'cases', 'case-details', this.jurisdiction, this.caseType, this.caseId, 'hearings']);
    }
  }

  public onCancel(): void {
    this.hearingsService?.recordAction('cancel');
    this.router.navigate(['/', 'cases', 'case-details', this.jurisdiction, this.caseType, this.caseId, 'hearings']);
  }

  public ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }
}
