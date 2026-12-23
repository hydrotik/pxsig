import React from 'react';
import { Badge, Button } from '@ui';
import {
  type A11yDecision,
  type Data,
  type IntegrityEntry,
  type Row,
  componentOf,
  integrityOf,
  pathsFor,
  recheck,
  served,
  statusOf,
  useCheckActivity,
} from '../data';
import { MaskBadges } from './MaskBadges';
import { StatusOf } from './StatusOf';
import { Affordance } from './Affordance';
import { codeCopy, t } from '../copy';
import { useFailure } from './Failure';
import { sameIds } from './story-list';
import { useStableCallback } from './useStableCallback';
import * as s from '../dashboard.css';

/**
 * One entry. Memoised: a search, a filter, a check run's progress or a decision on another entry
 * applied in place keeps the cards still listed as they are. Its props are what it reads of the
 * data, so a card renders again when its own row, status, ledger entry or decision changes. Fresh
 * data from the server (including a decision that needs a refetch) is new rows, so it renders
 * every card.
 */
export const StoryCard = React.memo(function StoryCard({
  row,
  after,
  status,
  integrity,
  a11yDecision,
  running,
  scenario,
  onOpen,
}: {
  row: Row;
  /** The latest render's file (pathsFor). */
  after: string;
  status: ReturnType<typeof statusOf>;
  integrity: IntegrityEntry | null;
  a11yDecision: A11yDecision | undefined;
  /** A check run going on renders this entry. */
  running: boolean;
  scenario: { tag: string; name: string } | null;
  onOpen: (row: Row) => void;
}) {
  const m = row.metrics;
  const detailTiles = (row.detail?.changedTiles ?? 0) + (row.detail?.newEdgeTiles ?? 0);
  // Integrity problems the verdict alone does not show (a missing baseline image, a stale verdict…).
  const shown = new Set([
    'ok',
    'drift',
    'changed',
    'flaky',
    'unbaselined',
    'render-error',
    'excluded',
  ]);
  const flags = integrity?.issues.filter((i) => !shown.has(i.code)) ?? [];
  const openable = !!m || (!!row.new && !row.pending);
  // A render error or a NEW entry not rendered yet has nothing to inspect: the card offers a
  // re-check instead (a button in the card, so the card itself is not one).
  const offerRecheck = served && !scenario && !openable && (!!row.error || !!row.pending);
  const [queued, setQueued] = React.useState(false);
  const failure = useFailure();
  // Fresh data for the entry: a re-check queued or refused before is over.
  const [rowWas, setRowWas] = React.useState(row);
  if (rowWas !== row) {
    setRowWas(row);
    setQueued(false);
    failure.clear();
  }
  const checking = queued || running;
  const Card = offerRecheck ? 'div' : 'button';
  return (
    <Card
      {...(offerRecheck
        ? { role: 'group', 'aria-label': row.id }
        : { type: 'button' as const, onClick: () => onOpen(row), disabled: !openable })}
      className={offerRecheck ? `${s.storyCard} ${s.storyCardStatic}` : s.storyCard}
      data-status={status}
    >
      {m || (row.new && !row.pending) ? <Affordance kind="navigate" /> : null}
      <div className={s.thumb}>
        <img
          src={after}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')}
        />
      </div>
      <div className={s.cardBody}>
        <span className={s.cardId} title={row.id}>
          {row.story ?? row.id}
        </span>
        <span className={s.row}>
          <StatusOf status={status} />
          {row.mode ? <Badge emphasis="outline">{row.mode}</Badge> : null}
          {row.state ? <Badge>{row.state}</Badge> : null}
          {row.browser && row.browser !== 'chromium' ? <Badge>{row.browser}</Badge> : null}
          {scenario && row.changed === false ? <Badge>{t('review.card.unchanged')}</Badge> : null}
          {a11yDecision ? (
            <Badge tone={a11yDecision.state === 'accepted' ? 'neutral' : 'danger'}>
              {t(
                a11yDecision.state === 'accepted'
                  ? 'review.card.a11yAccepted'
                  : 'review.card.a11yRejected'
              )}
            </Badge>
          ) : row.a11y?.new ? (
            <Badge tone="danger">{t('review.card.newA11y', { count: row.a11y.new })}</Badge>
          ) : null}
          <MaskBadges row={row} />
          {flags.map((i) => (
            <Badge
              key={i.code}
              tone={i.severity === 'error' ? 'danger' : 'neutral'}
              title={i.reason}
            >
              {codeCopy(i.code).title}
            </Badge>
          ))}
        </span>
        {m ? (
          <span className={s.cardStats}>
            <span>{t('review.card.ssim', { value: m.ssim })}</span>
            <span>{t('review.card.cells', { value: m.changedCells })}</span>
            {row.detail ? <span>{t('review.card.tiles', { value: detailTiles })}</span> : null}
          </span>
        ) : row.error ? (
          <span className={s.cardStats}>{row.error}</span>
        ) : row.new ? (
          <span className={s.cardStats}>
            {row.pending ? t('review.card.notRendered') : t('review.card.noBaseline')}
          </span>
        ) : null}
        {offerRecheck ? (
          <span className={s.row}>
            <Button
              size="sm"
              emphasis="outline"
              disabled={checking}
              title={t('review.card.recheckTitle')}
              onClick={() => {
                failure.clear();
                recheck([row.id])
                  .then(() => setQueued(true))
                  .catch((e) => failure.report(e, t('review.card.recheck')));
              }}
            >
              {checking ? t('app.check.running', { count: 1 }) : t('review.card.recheck')}
            </Button>
            {failure.note}
          </span>
        ) : null}
      </div>
    </Card>
  );
});

/** "Changed 3 · New 1": a group's entries counted by status, problems first. */
const ORDER = [
  'error',
  'blocked',
  'changed',
  'new',
  'rejected',
  'flaky',
  'approved',
  'skipped',
  'pass',
] as const;

export function StoryGrid({
  data,
  rows,
  scenario,
  onOpen,
  page = 96,
  grouped = false,
}: {
  data: Data;
  rows: Row[];
  scenario: { tag: string; name: string } | null;
  onOpen: (row: Row, list: Row[]) => void;
  page?: number;
  grouped?: boolean;
}) {
  // Read here, not in each card: a check event then renders the grid once, and only the cards
  // whose entry started or stopped running.
  const activity = useCheckActivity();
  const [shown, setShown] = React.useState(page);
  // A list of other entries or another order (after a filter, a search, new entries) starts again
  // at one page. The same entries in the same order (a decision, fresh data for them) keep what
  // is shown.
  const [listWas, setListWas] = React.useState({ rows, page });
  if (listWas.rows !== rows || listWas.page !== page) {
    setListWas({ rows, page });
    if (listWas.page !== page || !sameIds(listWas.rows, rows)) setShown(page);
  }
  // The list a card opens with, and the handler, read on the click: one callback for every card,
  // every render, even when the parent passes a new `onOpen`.
  const openCard = useStableCallback((r: Row) => onOpen(r, rows));
  if (!rows.length) return <div className={s.empty}>{t('review.none')}</div>;
  const visible = rows.slice(0, shown);
  const running = new Set(activity.running);
  const card = (r: Row) => (
    <StoryCard
      key={r.id}
      row={r}
      after={pathsFor(data, r.id, scenario).after}
      status={scenario ? (r.pass ? 'pass' : 'changed') : statusOf(r, data.review)}
      integrity={scenario ? null : integrityOf(data, r.id)}
      a11yDecision={data.a11yReview?.[r.id]}
      running={running.has(r.id)}
      scenario={scenario}
      onOpen={openCard}
    />
  );
  // Grouped: one section per component, in the order the list first reaches it.
  const groups = new Map<string, Row[]>();
  if (grouped)
    for (const r of visible) {
      const k = componentOf(data, r);
      const list = groups.get(k);
      if (list) list.push(r);
      else groups.set(k, [r]);
    }
  return (
    <div className={s.stack}>
      {grouped ? (
        <div className={s.groups}>
          {[...groups].map(([component, rs]) => {
            const counts = ORDER.map(
              (st) => [st, rs.filter((r) => statusOf(r, data.review) === st).length] as const
            ).filter(([, n]) => n);
            return (
              <section key={component} className={s.groupBand} aria-label={component}>
                <h3 className={s.groupHead}>
                  <span>{component}</span>
                  <span className={s.muted}>
                    {counts
                      .map(([st, n]) =>
                        t('review.group.count', { status: t(`status.${st}`), count: n })
                      )
                      .join(' · ')}
                  </span>
                </h3>
                <div className={s.cards}>{rs.map(card)}</div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className={s.cards}>{visible.map(card)}</div>
      )}
      {shown < rows.length ? (
        <div>
          <Button emphasis="outline" onClick={() => setShown((n) => n + page)}>
            {t('review.showMore', { count: rows.length - shown })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
