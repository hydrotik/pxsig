/**
 * The inspector's side panel (Inspector.tsx): its sections in order. View (in the Storybook panel
 * only), Pixel, Pixel Changes, Masks (a row with masks; before Pixel Changes for a masks-only
 * change, masks.ts), Text (a row with text labels), Metrics, Accessibility, Runtime (a row whose
 * page said something while it rendered), React (not in the panel) and Files, each shown as Inspector.tsx decides from what it computed; nothing else is
 * computed here.
 */
import React from 'react';
import * as s from '../../dashboard.css';
import { countsOnly, type Analysis } from '../analyse';
import { A11ySection } from './A11ySection';
import { ChangesSection } from './ChangesSection';
import { FilesSection, packetsOf } from './FilesSection';
import { masksOnly } from '../masks';
import { MasksSection } from './MasksSection';
import { MetricsSection } from './MetricsSection';
import { PixelSection } from './PixelSection';
import { ReactSection } from './ReactSection';
import { RuntimeSection } from './RuntimeSection';
import { TextSection } from './TextSection';
import { ViewSection } from './ViewSection';

/** A section's props. */
type P<T extends (props: never) => unknown> = Parameters<T>[0];

/** What the sections take, from Inspector.tsx (`analysis` and `m` may be missing). */
type SideProps = P<typeof PixelSection> &
  Omit<P<typeof ViewSection>, 'pixels' | 'masksOnly' | 'countsOnly'> &
  Omit<
    P<typeof ChangesSection>,
    'analysis' | 'loaded' | 'W' | 'H' | 'tol' | 'regions' | 'region' | 'masksOnly'
  > &
  Omit<P<typeof MetricsSection>, 'm'> &
  P<typeof A11ySection> &
  Omit<P<typeof FilesSection>, 'sb' | 'packets'> &
  Pick<P<typeof ReactSection>, 'onGo'> &
  Pick<P<typeof TextSection>, 'focusBox'> & { analysis: Analysis | null };

// Memoised: the inspector renders several times per entry (images, analysis, fit) and most
// sections take none of what changes then.
const Pixel = React.memo(PixelSection);
const Masks = React.memo(MasksSection);
const Text = React.memo(TextSection);
const Metrics = React.memo(MetricsSection);
const ReactPart = React.memo(ReactSection);
const Files = React.memo(FilesSection);
const A11y = React.memo(A11ySection);
const Runtime = React.memo(RuntimeSection);
const NO_PACKETS: [string, string][] = [];

export function InspectorSide({
  embedded,
  viewControls,
  pixels,
  regions,
  region,
  stepRegion,
  sb,
  sbLink,
  loaded,
  W,
  H,
  m,
  tol,
  analysis,
  focusRegion,
  setTol,
  originals,
  detail,
  hasArtifacts,
  p,
  row,
  newA11y,
  target,
  canReview,
  busy,
  unaccept,
  a11yMode,
  a11yDecision,
  act,
  data,
  sizes,
  onGo,
  focusBox,
  detailOnly,
}: SideProps) {
  const onlyMasks = masksOnly(row, analysis);
  const masks = <Masks row={row} />;
  const scenario = !!target?.scenario;
  const packets = React.useMemo(
    () => (scenario ? NO_PACKETS : packetsOf(data, row.id)),
    [scenario, data, row.id]
  );
  return (
    <aside className={s.insSide}>
      {embedded ? (
        <ViewSection
          viewControls={viewControls}
          pixels={pixels}
          regions={regions}
          region={region}
          stepRegion={stepRegion}
          masksOnly={onlyMasks}
          countsOnly={countsOnly(analysis)}
        />
      ) : null}
      <Pixel
        embedded={embedded}
        sb={sb}
        sbLink={sbLink}
        loaded={loaded}
        pixels={pixels}
        W={W}
        H={H}
        m={m}
        tol={tol}
      />

      {onlyMasks ? masks : null}
      {pixels && analysis ? (
        <ChangesSection
          analysis={analysis}
          loaded={loaded}
          W={W}
          H={H}
          regions={regions}
          region={region}
          focusRegion={focusRegion}
          tol={tol}
          setTol={setTol}
          originals={originals}
          detailOnly={detailOnly}
          masksOnly={onlyMasks}
        />
      ) : null}
      {onlyMasks ? null : masks}

      <Text key={row.id} row={row} focusBox={focusBox} />

      {m ? <Metrics m={m} detail={detail} hasArtifacts={hasArtifacts} p={p} /> : null}

      <A11y
        row={row}
        newA11y={newA11y}
        target={target}
        canReview={canReview}
        busy={busy}
        unaccept={unaccept}
        a11yMode={a11yMode}
        a11yDecision={a11yDecision}
        act={act}
      />

      {row.runtime ? <Runtime row={row} gate={data.check?.summary?.runtimeGate} /> : null}

      {embedded ? null : <ReactPart data={data} row={row} onGo={onGo} />}

      <Files {...{ data, p, hasArtifacts, sizes, sb, packets }} />
    </aside>
  );
}
