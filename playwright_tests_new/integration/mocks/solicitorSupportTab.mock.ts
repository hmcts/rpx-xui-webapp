import { buildCaseViewerMock, CASE_VIEWER_CASE_REFERENCE } from './caseViewer.mock';

export const SOLICITOR_SUPPORT_CASE_REFERENCE = CASE_VIEWER_CASE_REFERENCE;
export const SUPPORT_FLAG_ENGLISH_REASON = 'Synthetic English change reason';
export const SUPPORT_FLAG_WELSH_REASON = 'Rheswm newid synthetig';
export const SUPPORT_FLAG_ENGLISH_COMMENT = 'Synthetic English comment';
export const SUPPORT_FLAG_WELSH_COMMENT = 'Sylw Cymraeg synthetig';

function caseField(id: string, label: string, value: unknown, type: string, fieldTypeId = type) {
  return {
    id,
    label,
    hidden: null,
    value,
    metadata: false,
    hint_text: null,
    field_type: {
      id: fieldTypeId,
      type,
      min: null,
      max: null,
      regular_expression: null,
      fixed_list_items: [],
      complex_fields: [],
      collection_field_type: null,
    },
    security_classification: 'PUBLIC',
    live_from: null,
    live_until: null,
    show_condition: null,
    acls: [],
    complexACLs: [],
    display_context: 'OPTIONAL',
    display_context_parameter: null,
    retain_hidden_value: null,
    formatted_value: null,
  };
}

export function buildSolicitorSupportCaseMock() {
  const mock = buildCaseViewerMock();
  mock.tabs = [
    {
      id: 'support',
      label: 'Support',
      order: 1,
      fields: [
        {
          ...caseField('supportFlagLauncher', 'Support', null, 'FlagLauncher'),
          display_context_parameter: '#ARGUMENT(READ,EXTERNAL)',
        },
        caseField(
          'partyFlags',
          'Party flags',
          {
            partyName: 'Synthetic claimant',
            roleOnCase: 'Claimant',
            visibility: 'External',
            details: [
              {
                id: 'synthetic-support-flag',
                value: {
                  name: 'Welsh forms and communications',
                  flagCode: 'WELSH',
                  flagComment: SUPPORT_FLAG_ENGLISH_COMMENT,
                  flagComment_cy: SUPPORT_FLAG_WELSH_COMMENT,
                  flagUpdateComment: SUPPORT_FLAG_ENGLISH_REASON,
                  flagUpdateComment_cy: SUPPORT_FLAG_WELSH_REASON,
                  status: 'INACTIVE',
                  dateTimeCreated: '2026-12-01T09:00:00.000Z',
                  dateTimeModified: '2026-12-02T09:00:00.000Z',
                  hearingRelevant: 'No',
                  path: [],
                },
              },
            ],
          },
          'Complex',
          'Flags'
        ),
      ],
      show_condition: null,
    },
  ];
  return mock;
}
