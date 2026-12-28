/**
 * integrity/names.mjs — `name-invalid`: state names, the names of modes in entry ids (any mode an
 * entry uses except the default mode, and the default mode too in a width entry) and actions not
 * of their form (lib/names.mjs), in a
 * manifest written before `pxsig manifest` refused them, or edited by hand. An error at least:
 * `integrity.severity` cannot lower it, and a lower value is named in the reason, as for
 * `baseline-pair-mismatch` (integrity/pairs.mjs).
 */
import { badNameLines, invalidNames } from '../names.mjs';
import { manifestOf } from './context.mjs';
/** @import { LedgerSetup } from '../../types/t3.js' */
/** @import { IntegrityContext } from './context.mjs' */

/**
 * The names in the manifest not of their form, as one setup problem.
 * @param {IntegrityContext} ctx
 * @param {{ stories?: Parameters<typeof invalidNames>[0]['entries'] } | null} [m] the manifest,
 *   read (`manifestOf`), else read here
 * @returns {LedgerSetup[]}
 */
export function nameProblems(
  ctx,
  m = /** @type {{ stories?: Parameters<typeof invalidNames>[0]['entries'] } | null} */ (
    manifestOf(ctx)
  )
) {
  const bad = invalidNames({
    entries: m?.stories ?? [],
    // The project's default mode now: the manifest records none, so one written before
    // `defaultMode` changed is judged by the new one until the next `pxsig manifest` rewrites it.
    defaultMode: ctx.project?.defaultMode ?? null,
  });
  if (!bad.length) return [];
  const lines = badNameLines(bad);
  const set = ctx.integrity?.severity?.['name-invalid'];
  const lowered =
    set && set !== 'error'
      ? `. integrity.severity sets name-invalid to "${set}", which is not applied: it is an error`
      : '';
  return [
    {
      code: 'name-invalid',
      severity: 'error',
      count: bad.length,
      reason: `${bad.length} ${bad.length === 1 ? 'name is' : 'names are'} not of the form pxsig expects (rename such states and modes, fix such actions, then run pxsig manifest): ${lines.slice(0, 3).join('; ')}${bad.length > 3 ? '; …' : ''}${lowered}`,
    },
  ];
}
