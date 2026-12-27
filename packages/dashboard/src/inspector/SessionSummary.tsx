/**
 * The review session's summary (Inspector.tsx): what was decided and what to run next, with Copy
 * for an agent for the rejected entries' reasons.
 */
import type { ReactNode } from 'react';
import { Button, CopyValue, Dialog, DialogTitle, KeyValueItem, KeyValueList, Progress } from '@ui';
import { type Data, type Queue, type Row, decisionOf } from '../data';
import { Cmd, t, tx } from '../copy';
import * as s from '../dashboard.css';
import { CopyText, rejectionOf } from './RejectedNote';
import type { Go } from '../sections';

/** The session's name and progress bar, over the inspector while deciding and over the summary. */
export const sessionProgress = (session: Queue, decided: number, total: number) => (
  <div className={s.sessionBar}>
    <strong>{t(`inspector.session.${session}`)}</strong>
    <Progress
      className={s.progressGrow}
      value={Math.round((decided / (total || 1)) * 100)}
      label={t('inspector.session.label')}
    />
    <span className={s.micro}>
      {t('inspector.session.progress', { done: decided, total, left: total - decided })}
    </span>
  </div>
);

export function SessionSummary({
  progress,
  data,
  a11yMode,
  session,
  list,
  onClose,
  onGo,
  setStay,
}: {
  progress: ReactNode;
  data: Data;
  a11yMode: boolean;
  session: Queue;
  /** The session's entries. */
  list: Row[];
  onClose: () => void;
  onGo?: Go;
  setStay: (stay: boolean) => void;
}) {
  const stateOf = (r: Row) => decisionOf(data, session, r.id)?.state ?? '';
  const approvedRows = list.filter((r) => ['approved', 'accepted'].includes(stateOf(r)));
  const rejectedRows = list.filter((r) => stateOf(r) === 'rejected');
  // Every rejected entry's paragraph for an assistant, one after another (Copy for an agent).
  const prompts = rejectedRows
    .map((r) => rejectionOf(data, a11yMode, r.id)?.prompt)
    .filter(Boolean)
    .join('\n\n');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} flush className={s.summaryDialog}>
      {progress}
      <div className={s.summary}>
        <DialogTitle mono>{t('inspector.session.complete')}</DialogTitle>
        <KeyValueList labelWidth="30%">
          <KeyValueItem
            label={t(a11yMode ? 'inspector.session.accepted' : 'inspector.session.approved', {
              count: approvedRows.length,
            })}
          >
            {a11yMode
              ? tx('inspector.session.acceptedNext', {
                  file: <Cmd>{`${data.store ?? '.pxsig'}/a11y.json`}</Cmd>,
                })
              : tx('inspector.session.approvedNext', {
                  store: <Cmd>{data.store ?? '.pxsig'}</Cmd>,
                })}
          </KeyValueItem>
          {rejectedRows.length ? (
            <KeyValueItem label={t('inspector.session.rejected', { count: rejectedRows.length })}>
              <span className={s.stack}>
                <span>
                  {t(
                    a11yMode
                      ? 'inspector.session.a11yRejectedNext'
                      : 'inspector.session.rejectedNext'
                  )}
                </span>
                <CopyValue value={`pxsig check ${rejectedRows.map((r) => r.id).join(' ')}`} />
                {prompts ? (
                  <span>
                    <CopyText value={prompts} title={t('inspector.rejection.copyPromptsTitle')} />
                  </span>
                ) : null}
              </span>
            </KeyValueItem>
          ) : null}
        </KeyValueList>
        <span className={s.row}>
          <Button size="sm" onClick={() => (onGo ? onGo('overview') : onClose())}>
            {t('inspector.session.back')}
          </Button>
          {rejectedRows.length && onGo ? (
            <Button
              size="sm"
              emphasis="outline"
              onClick={() => (a11yMode ? onGo('a11y') : onGo('stories', 'rejected'))}
            >
              {t('inspector.session.viewRejected')}
            </Button>
          ) : null}
          <Button size="sm" emphasis="ghost" onClick={() => setStay(true)}>
            {t('inspector.session.backToEntries')}
          </Button>
        </span>
      </div>
    </Dialog>
  );
}
