import { AmendmentLabelStatus } from './hearingsUpdateMode.enum';

export interface PartyFlagsModel {
  partyId?: string;
  partyID?: string;
  partyName: string;
  flagParentId?: string;
  flagId: string;
  flagDescription: string;
  flagStatus: string;
  flagComment?: string;
  dateTimeCreated?: string;
  dateTimeModified?: string;
}

export interface PartyFlagsDisplayModel extends PartyFlagsModel {
  displayName: string;
  displayPath: string[];
  flagAmendmentLabelStatus?: AmendmentLabelStatus;
}
