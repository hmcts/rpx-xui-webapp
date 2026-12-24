import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { cold } from 'jasmine-marbles';
import * as _ from 'lodash';
import { of } from 'rxjs';
import { caseFlagsRefData, initialState } from '../hearing.test.data';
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
      "<strong class='bold'>Jane Smith</strong>\n<ul><li>Sign Language Interpreter</li><li>Hearing Loop</li><li>Larger font size</li><li>Reading documents for customer</li><li>Sign Language Interpreter</li><li>Language Interpreter</li></ul><br>" +
      "<strong class='bold'>DWP</strong>\n<ul><li>Physical access and facilities</li></ul><br>";
    const expected = cold('(b|)', { b: caseFlags });
    expect(result$).toBeObservable(expected);
  });

  it('should include active reasonable adjustment flags missing from the party adjustment list', () => {
    const state = _.cloneDeep(initialState.hearings) as State;
    const partyDetails = state.hearingRequest.hearingRequestMainModel.partyDetails[0];
    partyDetails.individualDetails.reasonableAdjustments = [];
    partyDetails.individualDetails.interpreterLanguage = undefined;
    const serviceParty = state.hearingValues.serviceHearingValuesModel.parties.find((party) => party.partyID === 'P1');
    serviceParty.individualDetails.reasonableAdjustments = [];
    state.hearingValues.serviceHearingValuesModel.caseFlags.flags = [
      {
        partyId: 'P1',
        partyName: 'Jane Smith',
        flagId: 'RA0042',
        flagDescription: 'Sign language interpreter required',
        flagStatus: 'ACTIVE',
      },
      {
        partyId: 'P1',
        partyName: 'Jane Smith',
        flagId: 'RA0042',
        flagDescription: 'Sign language interpreter required',
        flagStatus: 'ACTIVE',
      },
      {
        partyId: 'P1',
        partyName: 'Jane Smith',
        flagId: 'PF0015',
        flagDescription: 'Language Interpreter',
        flagStatus: 'ACTIVE',
      },
      {
        partyId: 'P1',
        partyName: 'Jane Smith',
        flagId: 'PF0002',
        flagDescription: 'Vulnerable user',
        flagStatus: 'ACTIVE',
      },
    ];

    const result$ = caseFlagConverter.transformAnswer(of(state));
    const caseFlags =
      "<strong class='bold'>Jane Smith</strong>\n<ul><li>Sign Language Interpreter</li><li>Language Interpreter</li></ul><br>";
    const expected = cold('(b|)', { b: caseFlags });
    expect(result$).toBeObservable(expected);
  });
});
