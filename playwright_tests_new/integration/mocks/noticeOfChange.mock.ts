export const noticeOfChangeCaseReference = '1234567890123452';
export const incorrectClientName = 'Incorrect Client';

export const noticeOfChangeQuestions = {
  questions: [
    {
      case_type_id: 'DIVORCE',
      order: '1',
      question_id: 'clientName',
      question_text: "What is your client's name?",
      answer_field_type: {
        id: 'Text',
        type: 'Text',
        min: null,
        max: null,
        regular_expression: null,
        fixed_list_items: [],
        complex_fields: [],
        collection_field_type: null,
      },
    },
  ],
};

export const incorrectNoticeOfChangeAnswersError = {
  code: 'answers-not-matched-any-litigant',
  message: 'The answers did not match those for any litigant',
};
