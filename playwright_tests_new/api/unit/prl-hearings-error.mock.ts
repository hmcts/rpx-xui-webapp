export const setupEnvironment = {
  IDAM_API_URL: 'https://idam.example.test',
  IDAM_WEB_URL: 'https://idam.example.test',
  IDAM_TESTING_SUPPORT_URL: 'https://idam.example.test',
  CCD_DATA_STORE_URL: 'https://ccd.example.test',
  TEST_URL: 'https://manage-case.example.test',
  PRL_COS_API_URL: 'https://prl.example.test',
  IDAM_SECRET: 'synthetic-client-secret',
  PRL_HEARINGS_S2S_TOKEN: 'synthetic-service-token',
};
export const setupIdentity = { username: 'fixture@example.test', password: 'unused', bearerToken: 'synthetic-user-token' };
export const transportFailure =
  'apiRequestContext.post: Timeout 20000ms exceeded.\nCall log:\n' +
  '  - Authorization: Bearer synthetic-user-token\n  - ServiceAuthorization: Bearer synthetic-service-token';
