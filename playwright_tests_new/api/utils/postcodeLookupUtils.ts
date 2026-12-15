export function shouldAssertAddress(status: number): boolean {
  return status === 200;
}

export function isPostcodeLookupBlocked(status: number, contentType: string | undefined, body: unknown): boolean {
  return (
    status === 403 &&
    Boolean(contentType?.startsWith('text/html')) &&
    typeof body === 'string' &&
    /The request is blocked\./i.test(body)
  );
}
