export function dependencyBodyForError(body: string): string {
  if (process.env.PW_CIVIL_DEBUG_DEPENDENCY_BODIES === 'true') {
    return ` Body='${body.slice(0, 500)}'.`;
  }

  return '';
}

export function civilDependencyError(message: string, body: string): string {
  const failedCitizenRoleLookup =
    body.includes('CoreCaseDataApi#startForCitizen') && body.includes('Client error when getting Role Assignments');
  const detail = failedCitizenRoleLookup ? ' CCD could not read role assignments while requesting the citizen event token.' : '';
  return `${message}${detail}${dependencyBodyForError(body)}`;
}
