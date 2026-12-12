import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Icon } from '@ui';
import { buildText, versionsText } from '../versions';
import type { Data } from '../data';
import { Schematic, type Layout } from '../parts/Schematic';
import { t, codeCopy, type CopyKey } from '../copy';
import * as s from '../dashboard.css';
import {
  colorClauses,
  detailClause,
  effectiveGate,
  wholeImageClauses,
  type EffectiveGate,
} from './gate-help';

interface Item {
  term: React.ReactNode;
  meaning: string;
  /** Regions of the drawing this row is about. */
  at: string[];
  /** The drawing for this row, when a section spans both screens. */
  layout?: Layout;
}

/**
 * One reference section: its terms on the left, a drawing of the screen on the right. Pointing at
 * a row highlights where that thing appears. The rows are text, not controls, so they take no
 * focus: the drawing is a pointer aid, and each row's text says the same.
 */
function Section({
  title,
  description,
  layout,
  items,
  wide = '35%',
}: {
  title: string;
  description: string;
  layout?: Layout;
  items: Item[];
  wide?: string;
}) {
  const [active, setActive] = React.useState<number | null>(null);
  const shown = active == null ? null : items[active];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className={layout ? s.helpSection : undefined}>
          <dl
            className={s.helpRows}
            style={{ gridTemplateColumns: `minmax(0, ${wide}) minmax(0, 1fr)` }}
          >
            {items.map((x, i) => (
              <div
                key={i}
                className={s.helpRow}
                data-active={active === i || undefined}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <dt>{x.term}</dt>
                <dd>{x.meaning}</dd>
              </div>
            ))}
          </dl>
          {layout ? (
            <div className={s.helpDrawing}>
              <Schematic layout={shown?.layout ?? layout} active={shown?.at ?? []} />
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

const STATUSES = [
  'pass',
  'changed',
  'new',
  'approved',
  'rejected',
  'flaky',
  'skipped',
  'error',
  'blocked',
] as const;
/** Coverage codes in the order the ledger ranks them. */
const CODES = [
  'unregistered',
  'render-error',
  'never-checked',
  'missing-baseline-image',
  'legacy-format',
  'unbaselined',
  'missing-render',
  'orphaned',
  'changed',
  'flaky',
  'stale',
  'a11y-new',
  'skipped-unaffected',
  'drift',
  'excluded',
  'ok',
];
/** Approving: the dashboard link, its timing, and the header's badges (first on the page). */
const APPROVING: [string, string[]][] = [
  ['link', []],
  ['newLink', []],
  ['copy', []],
  ['timing', []],
  ['why', []],
  ['connection', ['header-status']],
  ['access', ['header-status', 'review-button']],
  ['title', []],
];
const TABS = ['overview', 'review', 'coverage', 'a11y', 'runs', 'help'] as const;
const INSPECTOR: [string, string[]][] = [
  ['progress', ['session']],
  ['entry', ['ins-title']],
  ['review', ['ins-review']],
  ['note', ['ins-note']],
  ['report', ['ins-review']],
  ['modes', ['ins-modes']],
  ['originals', ['ins-view']],
  ['changes', ['ins-changenav', 'ins-stage']],
  ['pixel', ['ins-pixel']],
  ['pixelChanges', ['ins-changes']],
  ['metrics', ['ins-metrics']],
  ['sigs', ['ins-sigs']],
  ['a11y', ['ins-a11y']],
  ['files', ['ins-files']],
];
const A11Y: [string, Layout, string[]][] = [
  ['scan', 'inspector', ['ins-a11y']],
  ['accepted', 'inspector', ['ins-a11y']],
  ['new', 'dashboard', ['open-items', 'card-flags', 'nav-a11y']],
  ['effect', 'dashboard', ['cards', 'header-status']],
  ['accepting', 'inspector', ['ins-review']],
];
const KEYS: [string, CopyKey, string[]][] = [
  ['1–5', 'help.keys.mode', ['ins-modes']],
  ['F', 'help.keys.fit', ['ins-zoom']],
  ['0', 'help.keys.actual', ['ins-zoom']],
  ['+ −', 'help.keys.zoom', ['ins-zoom']],
  ['N ⇧N', 'help.keys.change', ['ins-changenav']],
  ['O', 'help.keys.originals', ['ins-view']],
  ['← →', 'help.keys.story', ['ins-storynav']],
  ['A', 'help.keys.approve', ['ins-review']],
  ['R', 'help.keys.reject', ['ins-review']],
  ['Esc', 'help.keys.close', ['ins-close']],
];
/** The React Analysis rows (help.react.rows). */
const REACT_ROWS = [
  'compiler',
  'choice',
  'experimental',
  'changes',
  'renders',
  'still',
  'measure',
  'switches',
  'install',
] as const;
/** The Text Labels rows (help.text.rows). */
const TEXT_ROWS = ['recorded', 'compared', 'kinds', 'changes', 'noRecord', 'switches'] as const;
/** The Values That Vary rows (help.masks.rows): fixed data first, then masks. */
const MASK_ROWS = [
  'fixed',
  'clock',
  'ids',
  'hash',
  'attribute',
  'config',
  'recorded',
  'changed',
  'large',
  'adoption',
] as const;
const COMMANDS: [string, CopyKey][] = [
  ['pxsig check --full', 'help.commands.check'],
  ['pxsig check --since main', 'help.commands.checkChanged'],
  ['pxsig serve --watch', 'help.commands.serve'],
  ['pxsig doctor', 'help.commands.doctor'],
  ['pxsig doctor --repair', 'help.commands.repair'],
];

/** The color rule of the effective gate. */
function colorRule(e: EffectiveGate): string {
  const parts = colorClauses(e).map(([k, v]) => t(`help.gate.${k}`, v));
  if (!parts.length) return t('help.gate.colorOff');
  const last = parts.pop() ?? '';
  const rules = parts.length
    ? `${parts.join(', ')}, ${t('help.gate.lastRule', { rule: last })}`
    : last;
  return t('help.gate.colorValue', { rules });
}

/** The whole-image rule: each clause that is on, the last joined with "or". */
function wholeImageRule(e: EffectiveGate): string {
  const parts = wholeImageClauses(e).map(([k, v]) => t(`help.gate.${k}`, v));
  const last = parts.pop() ?? '';
  const rules = parts.length
    ? `${parts.join(', ')}, ${t('help.gate.lastRule', { rule: last })}`
    : last;
  return t('help.gate.wholeImageValue', { rules });
}

/** The detail rule of the effective gate. */
function detailRule(e: EffectiveGate): string {
  const [key, values] = detailClause(e);
  return t(`help.gate.${key}`, values);
}

/** Reference: what each part of the dashboard shows, with a drawing of where it is. */
export function Help({ data }: { data: Data }) {
  const m = data.check?.manifest;
  const gate = effectiveGate(m?.gate, m?.detail);
  const build = buildText(data);
  return (
    <div className={s.stack}>
      <p className={s.lede}>{t('help.intro')}</p>
      <Section
        title={t('help.approving.title')}
        description={t('help.approving.description')}
        layout="dashboard"
        items={APPROVING.map(([k, at]) => ({
          term: t(`help.approving.rows.${k}.term` as CopyKey),
          meaning: t(`help.approving.rows.${k}.meaning` as CopyKey),
          at,
        }))}
      />
      <Section
        title={t('help.tabs.title')}
        description={t('help.tabs.description')}
        layout="dashboard"
        items={TABS.map((k) => ({
          term: t(`tabs.${k}`),
          meaning: t(`help.tabs.rows.${k}.meaning`),
          at: [`nav-${k}`],
        }))}
      />
      <Section
        title={t('help.affordance.title')}
        description={t('help.affordance.description')}
        layout="dashboard"
        items={[
          {
            term: (
              <span className={s.row}>
                <Icon name="arrow-down-left" className={s.inlineIcon} />{' '}
                {t('help.affordance.filter.term')}
              </span>
            ),
            meaning: t('help.affordance.filter.meaning'),
            at: ['cards'],
          },
          {
            term: (
              <span className={s.row}>
                <Icon name="arrow-up-right" className={s.inlineIcon} />{' '}
                {t('help.affordance.navigate.term')}
              </span>
            ),
            meaning: t('help.affordance.navigate.meaning'),
            at: ['cards', 'card-thumb'],
          },
        ]}
      />
      <Section
        title={t('help.statuses.title')}
        description={t('help.statuses.description')}
        layout="dashboard"
        items={STATUSES.map((x) => ({
          term: t(`status.${x}`),
          meaning: t(`help.statuses.${x}`),
          at: ['card-status', 'card-edge'],
        }))}
      />
      <Section
        title={t('help.react.title')}
        description={t('help.react.description')}
        items={REACT_ROWS.map((k) => ({
          term: t(`help.react.rows.${k}.term`),
          meaning: t(`help.react.rows.${k}.meaning`),
          at: [],
        }))}
      />
      <Section
        title={t('help.text.title')}
        description={t('help.text.description')}
        items={TEXT_ROWS.map((k) => ({
          term: t(`help.text.rows.${k}.term`),
          meaning: t(`help.text.rows.${k}.meaning`),
          at: [],
        }))}
      />
      <Section
        title={t('help.masks.title')}
        description={t('help.masks.description')}
        items={MASK_ROWS.map((k) => ({
          term: t(`help.masks.rows.${k}.term`),
          meaning: t(`help.masks.rows.${k}.meaning`),
          at: [],
        }))}
      />
      <Section
        title={t('help.coverage.title')}
        description={t('help.coverage.description')}
        layout="dashboard"
        items={CODES.map((code) => ({
          term: codeCopy(code).title,
          meaning: codeCopy(code).help,
          at: ['nav-coverage', 'card-flags'],
        }))}
      />
      <Section
        title={t('help.inspector.title')}
        description={t('help.inspector.description')}
        layout="inspector"
        items={INSPECTOR.map(([k, at]) => ({
          term: t(`help.inspector.rows.${k}.term` as CopyKey),
          meaning: t(`help.inspector.rows.${k}.meaning` as CopyKey),
          at,
        }))}
      />
      <Section
        title={t('help.a11y.title')}
        description={t('help.a11y.description')}
        layout="inspector"
        items={A11Y.map(([k, layout, at]) => ({
          term: t(`help.a11y.rows.${k}.term` as CopyKey),
          meaning: t(`help.a11y.rows.${k}.meaning` as CopyKey),
          at,
          layout,
        }))}
      />
      <Section
        title={t('help.gate.title')}
        description={t('help.gate.description')}
        layout="inspector"
        items={[
          {
            term: t('help.gate.signature'),
            meaning: t('help.gate.signatureValue', { grid: m?.grid ?? 64 }),
            at: ['ins-metrics', 'ins-sigs'],
          },
          {
            term: t('help.gate.wholeImage'),
            meaning: wholeImageRule(gate),
            at: ['ins-metrics'],
          },
          { term: t('help.gate.detail'), meaning: detailRule(gate), at: ['ins-metrics'] },
          {
            term: t('help.gate.color'),
            meaning: colorRule(gate),
            at: ['ins-metrics'],
          },
          {
            term: t('help.gate.modes'),
            meaning: m?.modes ? Object.keys(m.modes).join(', ') : '—',
            at: ['ins-title'],
          },
          { term: t('help.gate.format'), meaning: t('help.gate.formatValue'), at: ['ins-files'] },
        ]}
      />
      <Section
        title={t('help.keys.title')}
        description={t('help.keys.description')}
        layout="inspector"
        wide="20%"
        items={KEYS.map(([k, label, at]) => ({ term: k, meaning: t(label), at }))}
      />
      <Section
        title={t('help.commands.title')}
        description={t('help.commands.description')}
        wide="40%"
        items={COMMANDS.map(([c, label]) => ({ term: c, meaning: t(label), at: [] }))}
      />
      <p className={s.lede}>{t('help.versions', { versions: versionsText(data) })}</p>
      {build ? <p className={s.lede}>{t('help.build', { build })}</p> : null}
    </div>
  );
}
