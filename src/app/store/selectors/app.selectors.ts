import { createSelector } from '@ngrx/store';
import { CurrentUserService } from '../../services/user/current-user.service';
import * as fromFeature from '../reducers';
import * as fromApp from '../reducers/app-config.reducer';

export const getConfigState = createSelector(fromFeature.getAppConfigState, (state: fromApp.AppConfigState) => state);

export const getTandCLoaded = createSelector(getConfigState, fromApp.getTandCLoadedConfig);

export const getAppFeatures = createSelector(getConfigState, fromApp.getFeatureConfig);

export const getTermsAndConditions = createSelector(getConfigState, (state) => state.termsAndConditions);

export const getIsTermsAndConditionsFeatureEnabled = createSelector(
  getConfigState,
  (state) => state.isTermsAndConditionsFeatureEnabled
);

// Unrelated app actions must not repeat routing and initialization.
export const getUserDetailsVersion = createSelector(getConfigState, fromApp.getUserDetailsVersion);
const getRoleAssignmentInfo = createSelector(getConfigState, (state) => state.roleAssignmentInfo);
export const getUserDetails = createSelector(getUserDetailsVersion, getRoleAssignmentInfo, (_version, roleAssignmentInfo) => {
  const details = CurrentUserService.readUserDetails(sessionStorage);
  // The session record is capped. Access checks need the complete API response.
  return details.userInfo && roleAssignmentInfo ? { ...details, roleAssignmentInfo } : details;
});

export const getUseIdleSessionTimeout = createSelector(getConfigState, fromApp.getUseIdleSessionTimeout);

export const getDecorate16digitCaseReferenceSearchBoxInHeader = createSelector(
  getConfigState,
  fromApp.getDecorate16digitCaseReferenceSearchBoxInHeader
);
