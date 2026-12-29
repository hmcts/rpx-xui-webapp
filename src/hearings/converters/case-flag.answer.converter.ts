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
        let partiesWithFlags: { partyName: string; flags: CaseFlagReferenceModel[] }[];
        if (this.includeActiveReasonableAdjustments) {
          const serviceParties = state.hearingValues.serviceHearingValuesModel.parties;
          const activeReasonableAdjustments = CaseFlagsUtils.displayCaseFlagsGroup(
            state.hearingValues.serviceHearingValuesModel.caseFlags?.flags,
            this.caseFlagsRefData,
            CaseFlagType.REASONABLE_ADJUSTMENT
          );
          partiesWithFlags = Array.from(
            this.getPartyFlagsByPartyId(partyDetails, serviceParties, activeReasonableAdjustments).values()
          );
        } else {
          const partyWithFlags = CaseFlagsUtils.convertPartiesToPartyWithFlags(
            this.caseFlagsRefData,
            partyDetails,
            state.hearingValues.serviceHearingValuesModel.parties
          );
          partiesWithFlags = Array.from(partyWithFlags.entries()).map(([partyName, flags]) => ({ partyName, flags }));
        }
        return partiesWithFlags;
      }),
      take(1),
      map((partiesWithFlags: { partyName: string; flags: CaseFlagReferenceModel[] }[]) => {
        let result = '';
        partiesWithFlags.forEach(({ partyName, flags }) => {
          if (flags.length > 0) {
            result += `<strong class='bold'>${partyName}</strong>\n<ul>`;
            flags.forEach((flag) => (result += `<li>${flag && flag.name ? flag.name : ''}</li>`));
            result += '</ul><br>';
          }
        });
        return result;
      })
    );
  }

  private getPartyFlagsByPartyId(
    partyDetails: PartyDetailsModel[],
    serviceParties: PartyDetailsModel[],
    activeGroups: CaseFlagGroup[]
  ): Map<string, { partyName: string; flags: CaseFlagReferenceModel[] }> {
    const activeFlagIdsByPartyId = new Map<string, Set<string>>();
    const activePartyNamesByPartyId = new Map<string, string>();
    activeGroups.forEach((group) => {
      group.partyFlags.forEach((flag) => {
        if (!flag.partyId || !flag.flagId) {
          return;
        }
        const flagIds = activeFlagIdsByPartyId.get(flag.partyId) || new Set<string>();
        flagIds.add(flag.flagId);
        activeFlagIdsByPartyId.set(flag.partyId, flagIds);
        if (flag.partyName && !activePartyNamesByPartyId.has(flag.partyId)) {
          activePartyNamesByPartyId.set(flag.partyId, flag.partyName);
        }
      });
    });

    const partyFlagsById = new Map<string, { partyName: string; flags: CaseFlagReferenceModel[] }>();
    partyDetails.forEach((party) => {
      const serviceParty = serviceParties.find((servicePartyValue) => servicePartyValue.partyID === party.partyID);
      const activeFlagIds = Array.from(activeFlagIdsByPartyId.get(party.partyID) || []);
      let partyName: string;
      let flags: CaseFlagReferenceModel[];

      if (party.individualDetails) {
        const requestAdjustments = party.individualDetails.reasonableAdjustments || [];
        const existingAdjustments = requestAdjustments.length
          ? requestAdjustments
          : serviceParty?.individualDetails?.reasonableAdjustments || [];
        const partyWithActiveFlags = {
          ...party,
          individualDetails: {
            ...party.individualDetails,
            reasonableAdjustments: Array.from(new Set([...existingAdjustments, ...activeFlagIds])),
          },
        };
        const convertedParty = CaseFlagsUtils.convertPartiesToPartyWithFlags(
          this.caseFlagsRefData,
          [partyWithActiveFlags],
          serviceParties
        );
        const convertedEntry = Array.from(convertedParty.entries())[0];
        if (!convertedEntry) {
          return;
        }
        [partyName, flags] = convertedEntry;
      } else {
        partyName = serviceParty?.partyName || party.partyName || activePartyNamesByPartyId.get(party.partyID);
        flags = activeFlagIds
          .map((flagId) => CaseFlagsUtils.findFlagByFlagId(this.caseFlagsRefData, flagId))
          .filter((flag) => flag !== null);
      }

      const uniqueFlags = flags.filter(
        (flag, index) => flags.findIndex((candidate) => candidate.flagCode === flag.flagCode) === index
      );
      if (partyName && uniqueFlags.length > 0) {
        partyFlagsById.set(party.partyID, { partyName, flags: uniqueFlags });
      }
    });
    return partyFlagsById;
  }
}
