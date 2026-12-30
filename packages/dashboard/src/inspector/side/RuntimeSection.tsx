/**
 * The inspector's Runtime section (side/Side.tsx, before React): what the story's page said while
 * it rendered, from the check (`row.runtime`): each error (an uncaught exception, an unhandled
 * rejection, a `console.error` other than a React development warning) in the danger tone, each
 * warning (`console.warn`, a React development warning), the long tasks and a page whose messages
 * could not be read in the warning tone, first lines only. What the
 * errors do follows the runtime gate the check ran with (`gate`: enforce fails the check, warn
 * would, off does not); a skipped row's are an earlier check's, and it says so. Warnings are
 * alerts. Absent when the page said nothing.
 */
import { StatusBadge } from '@ui';
import { t } from '../../copy';
import * as s from '../../dashboard.css';
import type { Row } from '../../data';
import { runtimeCounts } from '../runtime-counts';

/** The line above the list: what the errors do under `gate`, or that warnings are alerts. */
function headLine(row: Row, errors: number, gate: string | undefined) {
  if (row.skipped) return t('inspector.runtime.skipped');
  if (!errors) return t('inspector.runtime.alerts');
  if (gate === 'off') return t('inspector.runtime.gateOff', { count: errors });
  if (gate === 'warn') return t('inspector.runtime.wouldFail', { count: errors });
  return t('inspector.runtime.fails', { count: errors });
}

export function RuntimeSection({ row, gate }: { row: Row; gate?: string }) {
  const rt = row.runtime;
  if (!rt) return null;
  // A skipped row's count is nothing; its line says the messages are an earlier check's.
  const { errors } = runtimeCounts(row);
  return (
    <section className={s.sideSection}>
      <h3 className={s.sectionTitle}>{t('inspector.sections.runtime')}</h3>
      <span className={s.small}>{headLine(row, errors, gate)}</span>
      <ul className={s.resources} aria-label={t('inspector.runtime.label')}>
        {rt.errors.map((m, i) => (
          <li key={`e${i}`} className={s.a11yItem}>
            <StatusBadge
              icon="dot"
              tone="danger"
              label={t(`inspector.runtime.source.${m.source}`)}
            />
            <span className={`${s.a11yRule} ${s.mono}`} title={m.message}>
              {m.message}
            </span>
          </li>
        ))}
        {rt.warnings.map((m, i) => (
          <li key={`w${i}`} className={s.a11yItem}>
            <StatusBadge
              icon="dot"
              tone="warning"
              label={t(`inspector.runtime.source.${m.source === 'react' ? 'react' : 'warn'}`)}
            />
            <span className={`${s.a11yRule} ${s.mono}`} title={m.message}>
              {m.message}
            </span>
          </li>
        ))}
        {rt.longTasks ? (
          <li className={s.a11yItem}>
            <StatusBadge icon="dot" tone="warning" label={t('inspector.runtime.source.longtask')} />
            <span className={s.a11yRule}>
              {t('inspector.runtime.longTasks', {
                count: rt.longTasks.count,
                ms: rt.longTasks.longestMs,
              })}
            </span>
          </li>
        ) : null}
        {rt.unread ? (
          <li className={s.a11yItem}>
            <StatusBadge icon="dot" tone="warning" label={t('inspector.runtime.source.unread')} />
            <span className={s.a11yRule}>{t('inspector.runtime.unread')}</span>
          </li>
        ) : null}
      </ul>
      {rt.more?.errors ? (
        <span className={s.muted}>
          {t('inspector.runtime.moreErrors', { count: rt.more.errors })}
        </span>
      ) : null}
      {rt.more?.warnings ? (
        <span className={s.muted}>
          {t('inspector.runtime.moreWarnings', { count: rt.more.warnings })}
        </span>
      ) : null}
    </section>
  );
}
