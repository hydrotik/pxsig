/** The inspector's View section (Inspector.tsx), embedded only: view controls, change arrows. */
import type { ReactNode } from 'react';
import { t } from '../../copy';
import * as s from '../../dashboard.css';
import type { Analysis } from '../analyse';
import type { Loaded } from '../Inspector';
import { ChangeNav } from '../controls';

export function ViewSection({
  viewControls,
  pixels,
  regions,
  region,
  stepRegion,
  masksOnly,
  countsOnly,
}: {
  viewControls: ReactNode;
  pixels: Loaded | null;
  regions: Analysis['regions'];
  region: number;
  stepRegion: (d: number) => unknown;
  /** A masks-only change (masks.ts): said in place of "No changes". */
  masksOnly: boolean;
  /** Past the area bound (analyse.ts): changes are counted, not mapped. */
  countsOnly: boolean;
}) {
  return (
    <section className={s.sideSection}>
      <h3 className={s.sectionTitle}>{t('inspector.sections.view')}</h3>
      <div className={s.stack}>{viewControls}</div>
      {pixels ? (
        <ChangeNav {...{ regions, region, stepRegion, masksOnly, countsOnly }} size="sm" />
      ) : null}
    </section>
  );
}
