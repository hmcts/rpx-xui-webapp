import { TCDocument } from '@hmcts/rpx-xui-common-lib';
import { ConfigurationModel, RoleAssignmentInfo, TermsAndCondition } from '../../models';
import * as fromActions from '../actions/';

export interface AppConfigState {
  config: ConfigurationModel | object;
  termsAndCondition: TermsAndCondition;
  loaded: boolean;
  loading: boolean;
  termsAndConditions: TCDocument;
  isTermsAndConditionsFeatureEnabled: boolean;
  useIdleSessionTimeout: boolean;
  userDetailsVersion: number;
  roleAssignmentInfo: RoleAssignmentInfo[] | null;
  decorate16digitCaseReferenceSearchBoxInHeader: boolean;
}

export const initialState: AppConfigState = {
  config: {},
  termsAndCondition: { isLoaded: false, hasUserAcceptedTC: false },
  loaded: false,
  loading: false,
  termsAndConditions: null,
  isTermsAndConditionsFeatureEnabled: false,
  useIdleSessionTimeout: false,
  userDetailsVersion: 0,
  roleAssignmentInfo: null,
  decorate16digitCaseReferenceSearchBoxInHeader: false,
};

export function reducer(state = initialState, action: fromActions.AppActions): AppConfigState {
  switch (action.type) {
    case fromActions.APP_LOAD_CONFIG_SUCCESS: {
      const config = action.payload;
      return {
        ...state,
        config,
        loaded: true,
      };
    }
    // TO add appropriate state as/ when ,reqd.
    case fromActions.IDLE_USER_LOGOUT:
    case fromActions.LOGOUT: {
      return {
        ...state,
        loading: false,
        loaded: false,
        roleAssignmentInfo: null,
        userDetailsVersion: state.userDetailsVersion + 1,
      };
    }
    case fromActions.LOAD_HAS_ACCEPTED_TC_SUCCESS: {
      return {
        ...state,
        termsAndCondition: {
          isLoaded: true,
          hasUserAcceptedTC: action.payload,
        },
      };
    }
    case fromActions.LOAD_HAS_ACCEPTED_TC_FAIL: {
      return {
        ...state,
        termsAndCondition: {
          isLoaded: false,
          hasUserAcceptedTC: false,
        },
      };
    }
    case fromActions.ACCEPT_T_AND_C_SUCCESS: {
      return {
        ...state,
        termsAndCondition: {
          isLoaded: true,
          hasUserAcceptedTC: action.payload,
        },
      };
    }
    case fromActions.LOAD_TERMS_CONDITIONS_SUCCESS:
      return {
        ...state,
        termsAndConditions: action.payload,
      };
    case fromActions.LOAD_FEATURE_TOGGLE_CONFIG_SUCCESS:
      return {
        ...state,
        isTermsAndConditionsFeatureEnabled: action.payload,
      };
    case fromActions.LOAD_USER_DETAILS_SUCCESS:
      return {
        ...state,
        userDetailsVersion: state.userDetailsVersion + 1,
        roleAssignmentInfo: action.roleAssignmentInfo ?? null,
      };
    case fromActions.START_IDLE_SESSION_TIMEOUT:
      return {
        ...state,
        useIdleSessionTimeout: true,
      };
    case fromActions.STOP_IDLE_SESSION_TIMEOUT:
      return {
        ...state,
        useIdleSessionTimeout: false,
      };
    case fromActions.DECORATE_16_DIGIT_CASE_REFERENCE_SEARCH_BOX_IN_HEADER:
      return {
        ...state,
        decorate16digitCaseReferenceSearchBoxInHeader: action.payload,
      };
    default:
      return {
        ...state,
      };
  }
}

export const getFeatureConfig = (state: AppConfigState) => state.config;
export const getTandCLoadedConfig = (state: AppConfigState) => state.termsAndCondition;
export const getTermsConditions = (state: AppConfigState) => state.termsAndConditions;
export const getUseIdleSessionTimeout = (state: AppConfigState) => state.useIdleSessionTimeout;
export const getUserDetailsVersion = (state: AppConfigState) => state.userDetailsVersion;
export const getDecorate16digitCaseReferenceSearchBoxInHeader = (state: AppConfigState) =>
  state.decorate16digitCaseReferenceSearchBoxInHeader;
