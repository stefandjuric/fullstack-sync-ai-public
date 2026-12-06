/** Setup helper — must not be classified as primary SUT. */
export function createDraftFixture(title: string): { title: string; status: 'Draft' } {
  return { title, status: 'Draft' };
}
