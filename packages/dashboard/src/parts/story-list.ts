/**
 * Whether two lists hold the same entries in the same order: by id, so new row objects for the
 * same entries (a decision, fresh data for them) are the same list.
 */
export function sameIds(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].id !== b[i].id) return false;
  return true;
}
