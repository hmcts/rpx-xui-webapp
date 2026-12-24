import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { CaseFlagReferenceModel } from '../models/caseFlagReference.model';
import { CaseFlagType } from '../models/hearings.enum';
import { State } from '../store';
import { CaseFlagsUtils } from '../utils/case-flags.utils';
import { AnswerConverter } from './answer.converter';

export class CaseFlagAnswerConverter implements AnswerConverter {
  public caseFlagsRefData: CaseFlagReferenceModel[];

  constructor(protected readonly route: ActivatedRoute) {
    this.caseFlagsRefData = this.route.snapshot.data.caseFlags;
  }

  public transformAnswer(hearingState$: Observable<State>): Observable<string> {
    return hearingState$.pipe(
      map((state: State) => {
        const partyDetails = state.hearingConditions?.isHearingAmendmentsEnabled
          ? state.hearingRequestToCompare.hearingRequestMainModel.partyDetails
          : state.hearingRequest.hearingRequestMainModel.partyDetails;
        const partyWithFlags = CaseFlagsUtils.convertPartiesToPartyWithFlags(
          this.caseFlagsRefData,
          partyDetails,
          state.hearingValues.serviceHearingValuesModel.parties
        );
        const activeReasonableAdjustmentGroups = CaseFlagsUtils.displayActiveCaseFlagsGroup(
          state.hearingValues.serviceHearingValuesModel.caseFlags?.flags,
          this.caseFlagsRefData,
          CaseFlagType.REASONABLE_ADJUSTMENT,
          state.hearingValues.serviceHearingValuesModel.parties
        );
        activeReasonableAdjustmentGroups.forEach((group) => {
          if (!group.name || group.name === 'undefined' || group.name === 'null') {
            return;
          }
          const flags = partyWithFlags.get(group.name) || [];
          group.partyFlags.forEach((activeFlag) => {
            const flag = CaseFlagsUtils.findFlagByFlagId(this.caseFlagsRefData, activeFlag.flagId);
            if (flag && !flags.some((existingFlag) => existingFlag?.flagCode === flag.flagCode)) {
              flags.push(flag);
            }
          });
          if (flags.length > 0) {
            partyWithFlags.set(group.name, flags);
          }
        });
        return partyWithFlags;
      }),
      take(1),
      map((partyWithFlags: Map<string, CaseFlagReferenceModel[]>) => {
        let result = '';
        partyWithFlags.forEach((value, key) => {
          if (value.length > 0) {
            result += `<strong class='bold'>${key}</strong>\n<ul>`;
            value.forEach((flag) => (result += `<li>${flag && flag.name ? flag.name : ''}</li>`));
            result += '</ul><br>';
          }
        });
        return result;
      })
    );
  }
}
