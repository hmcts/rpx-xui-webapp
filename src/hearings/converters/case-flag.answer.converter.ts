import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { CaseFlagGroup } from '../models/caseFlagGroup.model';
import { CaseFlagReferenceModel } from '../models/caseFlagReference.model';
import { CaseFlagType } from '../models/hearings.enum';
import { PartyDetailsModel } from '../models/partyDetails.model';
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
        const partyDetails = state.hearingConditions?.isHearingAmendmentsEnabled
          ? state.hearingRequestToCompare.hearingRequestMainModel.partyDetails
          : state.hearingRequest.hearingRequestMainModel.partyDetails;
        const partyDetailsWithActiveFlags = this.includeActiveReasonableAdjustments
          ? this.mergeActiveReasonableAdjustmentsByPartyId(
              partyDetails,
              CaseFlagsUtils.displayCaseFlagsGroup(
                state.hearingValues.serviceHearingValuesModel.caseFlags?.flags,
                this.caseFlagsRefData,
                CaseFlagType.REASONABLE_ADJUSTMENT
              )
            )
          : partyDetails;
        const partyWithFlags = CaseFlagsUtils.convertPartiesToPartyWithFlags(
          this.caseFlagsRefData,
          partyDetailsWithActiveFlags,
          state.hearingValues.serviceHearingValuesModel.parties
        );
        if (this.includeActiveReasonableAdjustments) {
          partyWithFlags.forEach((flags, partyName) => {
            partyWithFlags.set(
              partyName,
              flags.filter((flag, index) => flags.findIndex((candidate) => candidate.flagCode === flag.flagCode) === index)
            );
          });
        }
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

  private mergeActiveReasonableAdjustmentsByPartyId(
    partyDetails: PartyDetailsModel[],
    activeGroups: CaseFlagGroup[]
  ): PartyDetailsModel[] {
    const activeFlagIdsByPartyId = new Map<string, Set<string>>();
    activeGroups.forEach((group) => {
      group.partyFlags.forEach((flag) => {
        if (!flag.partyId || !flag.flagId) {
          return;
        }
        const flagIds = activeFlagIdsByPartyId.get(flag.partyId) || new Set<string>();
        flagIds.add(flag.flagId);
        activeFlagIdsByPartyId.set(flag.partyId, flagIds);
      });
    });

    return partyDetails.map((party) => {
      const activeFlagIds = activeFlagIdsByPartyId.get(party.partyID);
      if (!activeFlagIds?.size || !party.individualDetails) {
        return party;
      }
      return {
        ...party,
        individualDetails: {
          ...party.individualDetails,
          reasonableAdjustments: Array.from(
            new Set([...(party.individualDetails.reasonableAdjustments || []), ...activeFlagIds])
          ),
        },
      };
    });
  }
}
