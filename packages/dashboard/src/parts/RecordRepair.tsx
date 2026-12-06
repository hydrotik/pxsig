import React from 'react';
import { Badge, Button, Toolbar, ToolbarEnd, ToolbarStart, ToolbarSummary } from '@ui';
import { type Data, served } from '../data';
import {
  type RecordRepairDone,
  type RecordRepairPlan,
  repairAndRecheck,
} from '../data/record-repair';
import { t } from '../copy';
import { useApproving } from '../link';
import * as s from '../dashboard.css';

// Whether a `RecordRepairBar` is on screen: the banner's button would open the view already open.
let barOpen = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => listeners.delete(fn));
const setBarOpen = (open: boolean) => ((barOpen = open), listeners.forEach((fn) => fn()));

/** Whether the ledger reports `baseline-pair-mismatch`. */
export const recordsToRepair = (data: Data) =>
  !!data.integrity?.setup.some((x) => x.code === 'baseline-pair-mismatch' && (x.count ?? 0) > 0);

/**
 * "Review records to repair", beside the coverage problems while the ledger reports
 * `baseline-pair-mismatch`: opens Review Stories on "Records to repair", where the mismatched
 * entries are cards that open the inspector and `RecordRepairBar` repairs them. Not while that view
 * is open.
 */
export function RecordRepair({ data, go }: { data: Data; go: (tab: string, f?: string) => void }) {
  const open = React.useSyncExternalStore(subscribe, () => barOpen);
  if (!served || open || !recordsToRepair(data)) return null;
  return (
    <span className={s.row}>
      <Button size="sm" emphasis="outline" onClick={() => go('stories', 'repair')}>
        {t('coverage.recordRepair.list')}
      </Button>
      <span className={s.muted}>{t('coverage.recordRepair.note')}</span>
    </span>
  );
}

/**
 * The bar above Review Stories' "Records to repair": the plan's counts, and the repair of the
 * eligible entries after a person confirms, then a re-check of the repaired ones (their verdicts
 * came from the records replaced). Needs the dashboard link: without it the repair is disabled
 * with why. The server re-plans and writes only the listed entries still eligible with the same
 * bytes. It approves no change; the entries that are not eligible are reviewed one at a time.
 */
export function RecordRepairBar({
  plan,
  error,
  reload,
  onCancel,
}: {
  plan: RecordRepairPlan | null;
  error: string | null;
  reload: () => void;
  onCancel: () => void;
}) {
  const approving = useApproving();
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  const allowed = !!approving?.allowed;
  React.useEffect(() => (setBarOpen(true), () => setBarOpen(false)), []);
  const confirm = async (p: RecordRepairPlan) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(doneLine(await repairAndRecheck(p.eligible)));
      reload();
    } catch (e) {
      setMsg(t('coverage.recordRepair.failed', { error: (e as Error).message }));
    }
    setBusy(false);
  };
  const eligible = plan?.eligible.length ?? 0;
  return (
    <section className={s.stack} aria-label={t('coverage.recordRepair.title')}>
      <Toolbar size="sm">
        <ToolbarStart>
          <ToolbarSummary live>
            {error
              ? t('coverage.recordRepair.failed', { error })
              : plan
                ? t('coverage.recordRepair.summary', {
                    count: plan.mismatched,
                    eligible,
                    others: plan.ineligible.length,
                  })
                : t('coverage.recordRepair.listing')}
          </ToolbarSummary>
        </ToolbarStart>
        <ToolbarEnd>
          {eligible ? (
            <Button
              size="sm"
              onClick={() => plan && confirm(plan)}
              disabled={busy || !allowed}
              title={allowed ? undefined : t('coverage.recordRepair.needsLink')}
            >
              {busy
                ? t('coverage.recordRepair.repairing')
                : t('coverage.recordRepair.confirm', { count: eligible })}
            </Button>
          ) : null}
          <Button size="sm" emphasis="outline" onClick={onCancel} disabled={busy}>
            {t('coverage.recordRepair.cancel')}
          </Button>
        </ToolbarEnd>
      </Toolbar>
      {/* The notes at the Overview's coverage size, under the bar's controls. */}
      {plan?.ineligible.length || msg ? (
        <div className={`${s.stack} ${s.small}`}>
          {plan?.ineligible.length ? (
            <span className={s.row}>
              <Badge tone="warning">
                {t('coverage.recordRepair.notEligible', { count: plan.ineligible.length })}
              </Badge>
              <span className={s.muted}>{t('coverage.recordRepair.reviewOthers')}</span>
            </span>
          ) : null}
          {msg ? <span className={s.mono}>{msg}</span> : null}
        </div>
      ) : null}
    </section>
  );
}

/** The line a repair leaves: what was written, then the re-check queued (or why not). */
function doneLine(r: RecordRepairDone): string {
  const done = t('coverage.recordRepair.done', {
    count: r.repaired.length,
    skipped: r.notWritten.length,
    batch: r.batch ?? '—',
  });
  if (r.recheckFailed)
    return `${done} · ${t('coverage.recordRepair.recheckFailed', { error: r.recheckFailed })}`;
  return r.rechecking
    ? `${done} · ${t('coverage.recordRepair.rechecking', { count: r.rechecking })}`
    : done;
}
