/**
 * The notes under the inspector's header (Inspector.tsx): the read-only note, while no dashboard
 * link can save a decision, and the last action's note and notice.
 */
import { CopyValue } from '@ui';
import { t } from '../copy';
import * as s from '../dashboard.css';
import type { Approving } from '../link';

/** Why the review buttons are disabled, with the command that links this dashboard. */
export const readOnlyNote = (readOnly: boolean, approving: Approving) =>
  readOnly && approving ? (
    <div className={s.note}>
      <span>{t('inspector.review.readOnly', { folder: approving.folder })}</span>
      <CopyValue value={approving.command} />
      <span>{t('inspector.review.linkTiming')}</span>
    </div>
  ) : null;

/** The last action's note and notice; read-only, the read-only note already says a refusal's. */
export function actionNote(readOnly: boolean, note: string | null, notice: string | null) {
  const shown = [
    note && !(readOnly && note === t('inspector.review.needsLink')) ? note : null,
    notice,
  ];
  return shown.some(Boolean) ? (
    <output className={s.note}>{shown.map((x) => (x ? <span key={x}>{x}</span> : null))}</output>
  ) : null;
}
