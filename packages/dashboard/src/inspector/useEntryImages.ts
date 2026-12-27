/**
 * The inspector's images for one entry (Inspector.tsx): loaded when the entry changes, with their
 * pixels, the analysis at the tolerance, and (served) each file's size; then the fit on open.
 */
import React from 'react';
import { type Region, type Row, fmt, served } from '../data';
import type { DiffViewerActions } from '../diff-viewer';
import type { useEntryLinks } from './entryLinks';
import { analyse, cellsLayer, loadImg, readPixels, type Analysis } from './analyse';
import type { Loaded } from './Inspector';

type Paths = ReturnType<typeof useEntryLinks>['p'];

export function useEntryImages({
  p,
  row,
  key,
  tol,
}: {
  p: Paths;
  row: Row | null;
  /** The entry and scenario the images belong to. */
  key: string;
  tol: number;
}) {
  // The images with the entry they belong to: after a move, the last entry's are not this one's.
  const [held, setLoaded] = React.useState<[string, Loaded | 'missing'] | null>(null);
  const [sizes, setSizes] = React.useState<Record<string, string>>({});
  const loaded = held?.[0] === key ? held[1] : null;

  // Loads the entry's images (and sizes) when the entry changes, not when its data refreshes.
  const loadEntry = React.useEffectEvent(() => {
    if (!p) return;
    let alive = true;
    void Promise.all([loadImg(p.before), loadImg(p.after), loadImg(p.heat)]).then(([a, b, h]) => {
      if (!alive) return;
      // A new entry has only its latest render; anything else needs both.
      if (!b || (!a && !row?.new)) return setLoaded([key, 'missing']);
      setLoaded([
        key,
        {
          a,
          b,
          heat: h,
          pa: a ? readPixels(a) : null,
          pb: readPixels(b),
          cells: h ? cellsLayer(h) : null,
        },
      ]);
    });
    if (served) {
      const files = [p.before, p.after, p.baseSig, p.curSig, p.heat, p.page, p.record].filter(
        Boolean
      ) as string[];
      void Promise.all(
        files.map((f) =>
          fetch(f, { method: 'HEAD' })
            .then(
              (r) =>
                [f, r.ok ? fmt.kb(Number(r.headers.get('content-length'))) : 'missing'] as const
            )
            .catch(() => [f, ''] as const)
        )
      ).then((entries) => alive && setSizes(Object.fromEntries(entries)));
    }
    return () => {
      alive = false;
    };
  });
  React.useEffect(() => loadEntry(), [key]);

  const pixels = loaded && loaded !== 'missing' && loaded.pa && loaded.pb ? loaded : null;
  // The analysis with the images it was made from: other images (another entry) have none yet.
  const [analysed, setAnalysed] = React.useState<[Loaded, Analysis] | null>(null);
  const analysis = pixels && analysed?.[0] === pixels ? analysed[1] : null;
  // A first analysis at once, a re-analysis (tolerance moved) after a pause.
  const delay = React.useEffectEvent(() => (analysis ? 120 : 0));
  React.useEffect(() => {
    if (!pixels) return;
    const t = setTimeout(
      () => setAnalysed([pixels, analyse(pixels.pa!, pixels.pb!, tol)]),
      delay()
    );
    return () => clearTimeout(t);
  }, [pixels, tol]);

  const images = loaded && loaded !== 'missing' ? loaded : null;
  const W = images ? Math.max(images.a?.naturalWidth ?? 0, images.b.naturalWidth) : 0;
  const H = images ? Math.max(images.a?.naturalHeight ?? 0, images.b.naturalHeight) : 0;
  return { loaded, sizes, pixels, analysis, W, H };
}

/**
 * Fits the stage on open, then lands on the biggest change of a failing entry. Returns the entry
 * whose images are drawn, analysed and fitted: until then the stage is aria-busy.
 */
export function useFitOnOpen({
  loaded,
  pixels,
  analysis,
  regions,
  row,
  key,
  originals,
  setRegion,
  stage,
}: {
  loaded: Loaded | 'missing' | null;
  pixels: Loaded | null;
  analysis: Analysis | null;
  regions: Region[];
  row: Row | null;
  key: string;
  originals: boolean;
  setRegion: (i: number) => void;
  stage: React.RefObject<DiffViewerActions | null>;
}) {
  const fittedFor = React.useRef<string | null>(null);
  const [settledFor, setSettledFor] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!loaded || !row) return;
    if (loaded === 'missing') return;
    if (fittedFor.current === key || (pixels && !analysis)) return;
    fittedFor.current = key;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        stage.current?.fit();
        if (regions.length && !row.pass && !originals) {
          setRegion(0);
          stage.current?.focus(regions[0]);
        }
        setSettledFor(key);
      })
    );
  }, [loaded, analysis, regions, row, pixels, key, originals, setRegion, stage]);
  return settledFor;
}
