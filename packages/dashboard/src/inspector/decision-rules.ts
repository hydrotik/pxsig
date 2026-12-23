/**
 * Which decisions an entry offers, for the buttons (controls.tsx, ReviewButtons) and the A and R
 * keys (useInspectorKeys.ts) alike: a key never does what its button would not. On a passing,
 * unchanged entry, whose Approve is disabled, A does nothing rather than write its latest render as
 * the baseline.
 */
import type { Data, Row } from '../data';

type Review = Data['review'][string] | NonNullable<Data['a11yReview']>[string] | undefined;

/** Rows from older reports may lack `changed`: a failed verdict is a change; an error is none. */
export const changedOf = (row: Row) => !row.error && (row.changed ?? !row.pass);

/**
 * Nothing to decide: in an accessibility session no new violation and no decision; else no change
 * and no decision.
 */
export const idleOf = (row: Row, review: Review, a11yMode: boolean) =>
  a11yMode ? !((row.a11y?.new ?? 0) || review) : !(changedOf(row) || review);

/**
 * Whether Approve (Accept in an accessibility session) and Reject are open on this entry, before
 * the link, busy and images-drawn checks. `marked`: a "Mark reviewed" entry (`null` when it is not
 * one), which offers no Approve.
 */
export function decisionsOpen(
  row: Row,
  review: Review,
  a11yMode: boolean,
  marked: boolean | null
): { approve: boolean; reject: boolean } {
  const idle = idleOf(row, review, a11yMode);
  if (a11yMode)
    return {
      approve: !idle && review?.state !== 'accepted',
      reject: !idle && review?.state !== 'rejected',
    };
  return {
    approve:
      marked === null &&
      review?.state !== 'approved' &&
      !row.error &&
      !(row.pass && !changedOf(row)),
    reject: !idle && review?.state !== 'rejected' && !marked,
  };
}
