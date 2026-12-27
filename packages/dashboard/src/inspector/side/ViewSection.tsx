/** The inspector's View section (Inspector.tsx), embedded only: view controls, change arrows. */
import type { ComponentProps, ReactNode } from 'react';
import { t } from '../../copy';
import * as s from '../../dashboard.css';
import type { Loaded } from '../Inspector';
import { ChangeNav } from '../controls';

export function ViewSection({
  viewControls,
  pixels,
  ...nav
}: {
  viewControls: ReactNode;
  pixels: Loaded | null;
} & Omit<ComponentProps<typeof ChangeNav>, 'size'>) {
  return (
    <section className={s.sideSection}>
      <h3 className={s.sectionTitle}>{t('inspector.sections.view')}</h3>
      <div className={s.stack}>{viewControls}</div>
      {pixels ? <ChangeNav {...nav} size="sm" /> : null}
    </section>
  );
}
