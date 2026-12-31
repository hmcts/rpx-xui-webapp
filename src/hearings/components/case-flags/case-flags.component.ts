import { Component, Input } from '@angular/core';
import { CaseFlagGroup } from '../../models/caseFlagGroup.model';
import { CaseFlagType } from '../../models/hearings.enum';
import { AmendmentLabelStatus } from '../../models/hearingsUpdateMode.enum';
import { PartyFlagsDisplayModel } from '../../models/partyFlags.model';

@Component({
  standalone: false,
  selector: 'exui-case-flags',
  templateUrl: './case-flags.component.html',
  styleUrls: ['./case-flags.component.scss'],
})
export class CaseFlagsComponent {
  @Input() public caseFlagsGroup: CaseFlagGroup[];
  @Input() public info: string;

  public amendmentLabelStatus = AmendmentLabelStatus;

  public isUnnamedFlagGroup(caseFlags: CaseFlagGroup): boolean {
    const groupName = caseFlags.name?.trim();
    const hasCaseLevelFlag = caseFlags.partyFlags?.some((flag) => flag.displayPath?.includes(CaseFlagType.CASE_FLAG)) ?? false;
    return !groupName || groupName === 'undefined' || (groupName === 'null' && hasCaseLevelFlag);
  }

  public isUnnamedCaseLevelFlagGroup(caseFlags: CaseFlagGroup): boolean {
    const partyFlags = caseFlags.partyFlags || [];
    return (
      this.isUnnamedFlagGroup(caseFlags) &&
      partyFlags.length > 0 &&
      partyFlags.every((flag) => flag.displayPath?.includes(CaseFlagType.CASE_FLAG) ?? false)
    );
  }

  private checkName(name: string): boolean {
    return name?.includes('Language Interpreter');
  }

  public showDescription(partyFlag: PartyFlagsDisplayModel): boolean {
    return this.checkName(partyFlag.displayName) && partyFlag?.flagComment?.length > 0 && partyFlag?.flagDescription?.length > 0;
  }
}
