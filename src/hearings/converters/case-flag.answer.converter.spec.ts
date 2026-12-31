import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { cold } from 'jasmine-marbles';
import * as _ from 'lodash';
import { of } from 'rxjs';
import { caseFlagsRefData, initialState } from '../hearing.test.data';
import { PartyDetailsModel } from '../models/partyDetails.model';
import { ServiceHearingValuesModel } from '../models/serviceHearingValues.model';
import { State } from '../store/reducers';
import { CaseFlagAnswerConverter } from './case-flag.answer.converter';

describe('CaseFlagAnswerConverter', () => {
  let caseFlagConverter: CaseFlagAnswerConverter;
  let router: any;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                caseFlags: caseFlagsRefData,
              },
            },
          },
        },
      ],
    });
    router = TestBed.inject(ActivatedRoute);
    caseFlagConverter = new CaseFlagAnswerConverter(router);
  });

  it('should transform case flag', () => {
    const STATE: State = initialState.hearings;
    const result$ = caseFlagConverter.transformAnswer(of(STATE));
    const caseFlags =
      "<strong class='bold'>Jane Smith</strong>\n<ul><li>Sign Language Interpreter</li><li>Hearing Loop</li><li>Larger font size</li><li>Reading documents for customer</li><li>Sign Language Interpreter</li></ul><br>";
    const expected = cold('(b|)', { b: caseFlags });
    expect(result$).toBeObservable(expected);
  });

  describe('Check Your Answers', () => {
    let state: State;
    let draftParties: PartyDetailsModel[];
    let serviceValues: ServiceHearingValuesModel;
    let converter: CaseFlagAnswerConverter;

    beforeEach(() => {
      state = _.cloneDeep(initialState.hearings);
      draftParties = state.hearingRequest.hearingRequestMainModel.partyDetails;
      serviceValues = state.hearingValues.serviceHearingValuesModel;
      draftParties[0].individualDetails.lastName = 'Rogers';
      draftParties[0].individualDetails.reasonableAdjustments = [];
      draftParties[0].individualDetails.interpreterLanguage = undefined;
      serviceValues.parties[0].individualDetails.reasonableAdjustments = [];
      converter = new CaseFlagAnswerConverter(router, true);
    });

    it('preserves service adjustments and adds active case flags by party ID once', () => {
      serviceValues.parties[0].individualDetails.reasonableAdjustments = ['RA0053'];
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags.filter((flag) => flag.flagId === 'RA0042');

      const result$ = converter.transformAnswer(of(state));

      const expected =
        "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Hearing Loop</li><li>Sign Language Interpreter</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });

    it('shows both active interpreter flags when the service supplies partyID', () => {
      draftParties[0].individualDetails.interpreterLanguage = 'spa';
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags
        .filter((flag) => ['PF0015', 'RA0042'].includes(flag.flagId))
        .map(({ partyId, ...flag }) => ({ ...flag, partyID: partyId }));

      const result$ = converter.transformAnswer(of(state));

      const expected =
        "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Sign Language Interpreter</li><li>Language Interpreter</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });

    it('shows only sign-language support when the interpreter language is set for that flag alone', () => {
      draftParties[0].individualDetails.interpreterLanguage = 'bfi';
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags.filter((flag) => flag.flagId === 'RA0042');

      const result$ = converter.transformAnswer(of(state));

      const expected = "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Sign Language Interpreter</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });

    it('derives the spoken-language interpreter row from the language on the draft party', () => {
      draftParties[0].individualDetails.interpreterLanguage = 'spa';
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags
        .filter((flag) => flag.flagId === 'RA0042')
        .map((flag) => ({ ...flag, flagStatus: 'INACTIVE' }));

      const result$ = converter.transformAnswer(of(state));

      const expected = "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Language Interpreter</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });

    it('shows an active adjustment for an organisation party', () => {
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags.filter((flag) => flag.partyId === 'P2');

      const result$ = converter.transformAnswer(of(state));

      const expected = "<strong class='bold'>DWP</strong>\n<ul><li>Physical access and facilities</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });

    it('keeps adjustment rows for distinct parties with the same name', () => {
      const [originalParty] = draftParties;
      originalParty.individualDetails.reasonableAdjustments = ['RA0053'];
      const sameNamedParty = {
        ...originalParty,
        partyID: 'P4',
        individualDetails: { ...originalParty.individualDetails, reasonableAdjustments: [] },
      };
      state.hearingRequest.hearingRequestMainModel.partyDetails = [originalParty, sameNamedParty];
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags
        .filter((flag) => flag.flagId === 'RA0042')
        .map((flag) => ({ ...flag, partyId: sameNamedParty.partyID }));

      const result$ = converter.transformAnswer(of(state));

      const expected =
        "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Hearing Loop</li></ul><br>" +
        "<strong class='bold'>Jane Rogers</strong>\n<ul><li>Sign Language Interpreter</li></ul><br>";
      expect(result$).toBeObservable(cold('(b|)', { b: expected }));
    });
  });
});
