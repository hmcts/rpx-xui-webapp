import * as chai from 'chai';
import { expect } from 'chai';
import 'mocha';
import * as sinon from 'sinon';
import { mockReq, mockRes } from 'sinon-express-mock';
import { http } from '../../lib/http';
import { mockLocations } from './locationTestData.spec';
import { getLocationById, getLocations } from './index';
import { toEpimmsLocation } from './models/location.model';

// Import sinon-chai using require to avoid ES module issues
const sinonChai = require('sinon-chai');
chai.use(sinonChai);
describe('prd Locations', () => {
  const GET = 'get';

  let sandbox: sinon.SinonSandbox;

  let spy: sinon.SinonSpy;
  const getLocationsRes = mockRes({ status: 200, data: mockLocations });
  const getLocationByIdRes = mockRes({ status: 200, data: mockLocations });
  let next: any;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    next = sandbox.stub();
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('getLocations', () => {
    it('should return the location for user base location based on search term', async () => {
      spy = sandbox.stub(http, GET).resolves(getLocationsRes);
      const req = mockReq({
        query: {
          searchTerm: 'Gla',
          serviceIds: 'BFA1,AAA6,BBA3,BHA1,ABA1',
          locationType: 'hearing',
        },
      });

      const response = mockRes({
        data: mockLocations,
      });

      try {
        await getLocations(req, response, next);
        expect(spy.firstCall.args[0]).to.contain(
          '/refdata/location/court-venues/venue-search?search-string=Gla&service_code=BFA1,AAA6,BBA3,BHA1,ABA1'
        );
        expect(spy.firstCall.args[0]).not.to.contain('court-type-id=');
        expect(response.data.length).to.equal(5);
      } catch (err) {
        console.log(err.stack);
        throw new Error(err);
      }
    });

    for (const locationType of ['hearing', 'case_management']) {
      it(`keeps a service-code venue with a different court type when it is a ${locationType} location`, async () => {
        const allowed = {
          ...mockLocations[0],
          court_type_id: '99',
          service_code: 'BFA1',
          is_hearing_location: 'Y',
          is_case_management_location: 'Y',
        };
        const excluded = {
          ...mockLocations[1],
          service_code: 'BFA1',
          is_hearing_location: 'N',
          is_case_management_location: 'N',
        };
        spy = sandbox.stub(http, GET).resolves(mockRes({ status: 200, data: [allowed, excluded] }));
        const response = mockRes();

        await getLocations(mockReq({ query: { searchTerm: 'Gla', serviceIds: 'BFA1', locationType } }), response, next);

        expect(next).not.to.have.been.called;
        expect(spy.firstCall.args[0]).to.contain(
          '/refdata/location/court-venues/venue-search?search-string=Gla&service_code=BFA1'
        );
        expect(spy.firstCall.args[0]).not.to.contain('court-type-id=');
        expect(response.send).to.have.been.calledWith([toEpimmsLocation(allowed)]);
      });
    }
  });

  describe('getLocationById', () => {
    it('should return a location based on epimms_id filtered by court type when service_code is not present', async () => {
      spy = sandbox.stub(http, GET).resolves(getLocationByIdRes);
      const req = mockReq({
        query: {
          epimms_id: '2345',
          serviceCode: 'ABA1',
        },
      });

      const response = mockRes();

      try {
        await getLocationById(req, response, next);
        expect(spy.firstCall.args[0]).to.contain('/refdata/location/court-venues?epimms_id=2345&service_code=ABA1');
        expect(response.status).to.have.been.calledWith(200);
        expect(response.send).to.have.been.calledWith([toEpimmsLocation(mockLocations[2])]);
      } catch (err) {
        console.log(err.stack);
        throw new Error(err);
      }
    });

    it('should not filter by court type when service_code is present in the location response', async () => {
      const locationsWithServiceCode = mockLocations
        .filter((location) => location.epimms_id === '2345')
        .map((location) => ({
          ...location,
          service_code: 'ABA1',
        }));
      spy = sandbox.stub(http, GET).resolves(mockRes({ status: 200, data: locationsWithServiceCode }));
      const req = mockReq({
        query: {
          epimms_id: '2345',
          serviceCode: 'ABA1',
        },
      });

      const response = mockRes();

      try {
        await getLocationById(req, response, next);
        expect(spy.firstCall.args[0]).to.contain('/refdata/location/court-venues?epimms_id=2345&service_code=ABA1');
        expect(response.status).to.have.been.calledWith(200);
        expect(response.send).to.have.been.calledWith([toEpimmsLocation(mockLocations[1])]);
      } catch (err) {
        console.log(err.stack);
        throw new Error(err);
      }
    });

    it('should not append service_code when serviceCode query param is a null-like string', async () => {
      spy = sandbox.stub(http, GET).resolves(getLocationByIdRes);
      const req = mockReq({
        query: {
          epimms_id: '2345',
          serviceCode: 'null',
        },
      });

      const response = mockRes();

      try {
        await getLocationById(req, response, next);
        expect(spy.firstCall.args[0]).to.contain('/refdata/location/court-venues?epimms_id=2345');
        expect(spy.firstCall.args[0]).to.not.contain('service_code=');
        expect(response.status).to.have.been.calledWith(200);
      } catch (err) {
        console.log(err.stack);
        throw new Error(err);
      }
    });

    it('should not append service_code when serviceCode query param is undefined', async () => {
      spy = sandbox.stub(http, GET).resolves(getLocationByIdRes);
      const req = mockReq({
        query: {
          epimms_id: '2345',
          serviceCode: undefined,
        },
      });

      const response = mockRes();

      try {
        await getLocationById(req, response, next);
        expect(spy.firstCall.args[0]).to.contain('/refdata/location/court-venues?epimms_id=2345');
        expect(spy.firstCall.args[0]).to.not.contain('service_code=');
        expect(response.status).to.have.been.calledWith(200);
      } catch (err) {
        console.log(err.stack);
        throw new Error(err);
      }
    });
  });
});
