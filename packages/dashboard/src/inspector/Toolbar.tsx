/**
 * The inspector's toolbar (Inspector.tsx), above the stage. It renders inside the diff viewer's root,
 * whose state its mode group and zoom controls read.
 *
 * In the dialog: the view choice, the zoom buttons and the view's sliders and switches at the start;
 * the change arrows at the end, once both images' pixels are read. The story's other modes and
 * states and the review buttons are in the header (Header.tsx).
 *
 * Embedded in Storybook's panel: the entry's status, the view choice and the zoom buttons at the
 * start; the details switch, the story's other modes and states and the review buttons at the end,
 * Approve last at the right edge. The sliders, switches and change arrows are in the side panel's
 * View section (side/ViewSection.tsx).
 */
import type { ReactNode } from 'react';
import { Switch, Toolbar, ToolbarEnd, ToolbarStart } from '@ui';
import { type Data, type Row, statusOf } from '../data';
import { DiffViewer } from '../diff-viewer';
import { StatusOf } from '../parts/StatusOf';
import { t } from '../copy';
import * as s from '../dashboard.css';
import { countsOnly, type Analysis } from './analyse';
import { ChangeNav, ModeChoice, ZoomButtons } from './controls';
import { masksOnly } from './masks';

export function InspectorToolbar({
  data,
  row,
  embedded,
  hasPixels,
  analysis,
  regions,
  region,
  stepRegion,
  showSide,
  setShowSide,
  viewControls,
  siblingToggle,
  reviewButtons,
}: {
  data: Data;
  row: Row;
  embedded: boolean;
  /** Both images' pixels are read: the change arrows have changes to step through. */
  hasPixels: boolean;
  analysis: Analysis | null;
  regions: Analysis['regions'];
  region: number;
  stepRegion: (d: number) => unknown;
  showSide: boolean;
  setShowSide: (on: boolean) => void;
  viewControls: ReactNode;
  siblingToggle: ReactNode;
  reviewButtons: ReactNode;
}) {
  return (
    <Toolbar size="sm" bar>
      <ToolbarStart>
        {embedded ? <StatusOf status={statusOf(row, data.review)} /> : null}
        {/* The diff viewer's mode group and zoom controls, rendered with the contract's components. */}
        <DiffViewer.ModeGroup
          label={t('inspector.modes.label')}
          render={(_, g) => <ModeChoice mode={g.mode} setMode={g.setMode} embedded={embedded} />}
        />
        <DiffViewer.ZoomControls render={(_, z) => <ZoomButtons z={z} />} />
        {embedded ? null : viewControls}
      </ToolbarStart>
      <ToolbarEnd>
        {embedded ? (
          <label className={s.ctl} data-control>
            <Switch
              checked={showSide}
              onCheckedChange={setShowSide}
              label={t('inspector.toggles.detailsLabel')}
            />{' '}
            {t('inspector.toggles.details')}
          </label>
        ) : null}
        {embedded ? siblingToggle : null}
        {/* Last: Approve at the right edge (controls.tsx ReviewButtons). */}
        {embedded ? reviewButtons : null}
        {hasPixels && !embedded ? (
          <ChangeNav
            {...{ regions, region, stepRegion }}
            masksOnly={masksOnly(row, analysis)}
            countsOnly={countsOnly(analysis)}
          />
        ) : null}
      </ToolbarEnd>
    </Toolbar>
  );
}
