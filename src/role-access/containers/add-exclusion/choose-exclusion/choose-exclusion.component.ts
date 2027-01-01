import { CurrentUserService } from '@hmcts/ccd-case-ui-toolkit';
import { Component, Input, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { select, Store } from '@ngrx/store';
import { combineLatest, Observable, Subscription } from 'rxjs';
import { $enum as EnumUtil } from 'ts-enum-util';
import { UserDetails } from '../../../../app/models';
import * as fromRoot from '../../../../app/store';
import { ERROR_MESSAGE, EXCLUSION_OPTION } from '../../../constants';
import { ExcludeOption, ExclusionNavigationEvent, ExclusionState } from '../../../models';
import { RoleAllocationCaptionText, RoleAllocationTitleText } from '../../../models/enums';
import { ExclusionNavigation } from '../../../models/exclusion-navigation.interface';
import { OptionsModel } from '../../../models/options-model';
import * as fromFeature from '../../../store';
import { setErrorTitle } from '../../../utils';

@Component({
  standalone: false,
  selector: 'exui-choose-exclusion',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './choose-exclusion.component.html',
})
export class ChooseExclusionComponent implements OnInit, OnDestroy {
  public ERROR_MESSAGE = { ...ERROR_MESSAGE, fieldId: `${EXCLUSION_OPTION}-error` };
  @Input() public navEvent: ExclusionNavigation;
  public title = RoleAllocationTitleText.ExclusionAllocate;
  public caption = RoleAllocationCaptionText.Exclusion;
  public userDetails$: Observable<UserDetails>;

  public submitted: boolean = false;

  public formGroup: FormGroup;
  public radioOptionControl: FormControl;
  public radioControlName: string = EXCLUSION_OPTION;

  public exclusionStateDataSub: Subscription;
  public exclusionOption: ExcludeOption;

  public excludeMe: OptionsModel = {
    optionId: EnumUtil(ExcludeOption).getKeyOrDefault(ExcludeOption.EXCLUDE_ME),
    optionValue: ExcludeOption.EXCLUDE_ME,
  };

  public excludeOther: OptionsModel = {
    optionId: EnumUtil(ExcludeOption).getKeyOrDefault(ExcludeOption.EXCLUDE_ANOTHER_PERSON),
    optionValue: ExcludeOption.EXCLUDE_ANOTHER_PERSON,
  };

  public optionsList: OptionsModel[] = [this.excludeMe, this.excludeOther];

  constructor(
    private readonly store: Store<fromFeature.State>,
    private readonly titleService: Title
  ) {}

  public ngOnInit(): void {
    const roleAccessState$ = this.store.pipe(select(fromFeature.getRoleAccessState));
    this.userDetails$ = CurrentUserService.selectUserDetails(this.store, fromRoot.getUserDetails);
    combineLatest([roleAccessState$, this.userDetails$]).subscribe(([exclusionStateData, userDetails]: any) => {
      this.exclusionOption = exclusionStateData.exclusionOption;
      this.setOptionsList(userDetails, exclusionStateData.jurisdiction);
    });
    this.radioOptionControl = new FormControl(this.exclusionOption ? this.exclusionOption : '', [Validators.required]);
    this.formGroup = new FormGroup({ [this.radioControlName]: this.radioOptionControl });
  }

  public setOptionsList(userDetails: UserDetails, jurisdiction: string) {
    // EXUI-3967 - Location could be added to this check later if needed
    const caseJurisdictionAndLocation =
      userDetails.roleAssignmentInfo &&
      userDetails.roleAssignmentInfo.some(
        (roleAssignment) => roleAssignment.isCaseAllocator && roleAssignment.jurisdiction === jurisdiction
      );
    this.optionsList = caseJurisdictionAndLocation ? [this.excludeMe, this.excludeOther] : [this.excludeMe];
  }

  public navigationHandler(navEvent: ExclusionNavigationEvent) {
    this.submitted = true;
    if (this.radioOptionControl.invalid) {
      this.radioOptionControl.setErrors({
        invalid: true,
      });
      setErrorTitle(this.titleService);
      return;
    }
    this.dispatchEvent(navEvent);
  }

  public dispatchEvent(navEvent: ExclusionNavigationEvent) {
    switch (navEvent) {
      case ExclusionNavigationEvent.CONTINUE:
        const exclusionSelection = this.radioOptionControl.value;
        switch (exclusionSelection) {
          case ExcludeOption.EXCLUDE_ME:
            this.store.dispatch(
              new fromFeature.SaveExclusionOptionAndGo({
                exclusionOption: ExcludeOption.EXCLUDE_ME,
                exclusionState: ExclusionState.DESCRIBE_EXCLUSION,
              })
            );
            break;
          case ExcludeOption.EXCLUDE_ANOTHER_PERSON:
            this.store.dispatch(
              new fromFeature.SaveExclusionOptionAndGo({
                exclusionOption: ExcludeOption.EXCLUDE_ANOTHER_PERSON,
                exclusionState: ExclusionState.CHOOSE_PERSON_ROLE,
              })
            );
            break;
          default:
            break;
        }
        break;
      default:
        throw new Error('Invalid option');
    }
  }

  public ngOnDestroy(): void {
    if (this.exclusionStateDataSub) {
      this.exclusionStateDataSub.unsubscribe();
    }
  }
}
