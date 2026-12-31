import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { CaseFlagReferenceModel } from '../models/caseFlagReference.model';
import { State } from '../store';
import { CaseFlagsUtils } from '../utils/case-flags.utils';
import { AnswerConverter } from './answer.converter';

export class CaseFlagAnswerConverter implements AnswerConverter {
  public caseFlagsRefData: CaseFlagReferenceModel[];

  constructor(
    protected readonly route: ActivatedRoute,
    private readonly includeActiveReasonableAdjustments = false
  ) {
    this.caseFlagsRefData = this.route.snapshot.data.caseFlags;
  }

  public transformAnswer(hearingState$: Observable<State>): Observable<string> {
    return hearingState$.pipe(
      map((state: State) => {
        const request = state.hearingRequest.hearingRequestMainModel;
        const serviceHearingValues = state.hearingValues.serviceHearingValuesModel;
        if (this.includeActiveReasonableAdjustments) {
          return CaseFlagsUtils.getEffectivePartyAdjustments(this.caseFlagsRefData, request, serviceHearingValues).map(
            ({ party, partyName, flagIds, hasActiveLanguageInterpreter }) => {
              const displayFlagIds = hasActiveLanguageInterpreter
                ? [...flagIds, CaseFlagsUtils.LANGUAGE_INTERPRETER_FLAG_ID]
                : CaseFlagsUtils.addLanguageFlagIfMissing(flagIds, party.individualDetails);
              return {
                partyName,
                flags: displayFlagIds
                  .map((flagId) => CaseFlagsUtils.findFlagByFlagId(this.caseFlagsRefData, flagId))
                  .filter((flag) => flag !== null),
              };
            }
          );
        }
        const partyDetails = state.hearingConditions?.isHearingAmendmentsEnabled
          ? state.hearingRequestToCompare.hearingRequestMainModel.partyDetails
          : request.partyDetails;
        const flagsByName = CaseFlagsUtils.convertPartiesToPartyWithFlags(
          this.caseFlagsRefData,
          partyDetails,
          serviceHearingValues.parties
        );
        return Array.from(flagsByName, ([partyName, flags]) => ({ partyName, flags }));
      }),
      take(1),
      map((partiesWithFlags) => {
        let result = '';
        partiesWithFlags.forEach(({ partyName, flags }) => {
          if (partyName && flags.length > 0) {
            result += `<strong class='bold'>${partyName}</strong>\n<ul>`;
            flags.forEach((flag) => (result += `<li>${flag && flag.name ? flag.name : ''}</li>`));
            result += '</ul><br>';
          }
        });
        return result;
      })
    );
  }
}
