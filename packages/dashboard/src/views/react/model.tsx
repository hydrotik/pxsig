/**
 * What the React views (Diagnostics › React) and the inspector's React section read off the React
 * data: a function's file and rules, a change as a badge, counts and their change since the last
 * measure.
 */
import { Badge, type Tone } from '@ui';
import { type CopyKey, formatNumber, has, t } from '../../copy';
import type { ReactFunction, RenderCounts } from '../../data';

const TONES: Record<string, Tone> = {
  'new-bailout': 'warning',
  'new-function-bailout': 'warning',
  'reason-changed': 'warning',
  'new-finding': 'info',
  fixed: 'success',
};

/** A change as a badge (text, so colour is never the only signal); none for "unchanged". */
export function ChangeBadge({ change }: { change: string | null }) {
  if (!change || !has(`diagnostics.react.compiler.change.${change}`)) return null;
  return (
    <Badge tone={TONES[change] ?? 'neutral'}>
      {t(`diagnostics.react.compiler.change.${change}` as CopyKey)}
    </Badge>
  );
}

/** A function's file, from its id (`path#name`). */
export const pathOf = (f: ReactFunction) => f.id.slice(0, f.id.lastIndexOf('#'));

/** The rule the change is about (the new stopping rule first), the others, and its line. */
export function rulesOf(f: ReactFunction) {
  const head = f.head?.diagnostics ?? [];
  const base = new Set((f.base?.diagnostics ?? []).map((d) => d.rule || d.category));
  const name = (d: { rule: string; category: string }) => d.rule || d.category;
  const first =
    head.find((d) => d.stops && !base.has(name(d))) ??
    head.find((d) => !base.has(name(d))) ??
    head[0];
  return {
    rule: first ? name(first) : '',
    line: first?.line ?? null,
    others: head.filter((d) => d !== first).map(name),
  };
}

/** A count as the copy formats numbers ("1,046"); "—" when unknown. */
export const num = (n: number | null | undefined) => (n == null ? '—' : formatNumber(n));

/** "+12 commits", "−1 commit", "0", or "new" with nothing to compare with (information only). */
export function sinceLast(c: RenderCounts | null) {
  if (!c) return '—';
  if (!c.prev) return t('diagnostics.react.renders.sinceNew');
  const d = c.mount.commits - c.prev.commits;
  if (!d) return '0';
  return t('diagnostics.react.renders.sinceCommits', {
    sign: d > 0 ? '+' : '−',
    count: Math.abs(d),
  });
}
