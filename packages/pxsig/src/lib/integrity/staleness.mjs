/**
 * integrity/staleness.mjs — the ledger's `stale` evidence (reconcile.mjs): which entries a source
 * file edited since their verdict can change, traced through the import graph (`opts.affected`, else
 * a short-lived Rust engine), else by the entry's folder.
 */
import { dirname } from 'node:path';
import { editedFilesSince, rustAffected } from './context.mjs';
/** @import { EditedFile, IntegrityManifest, IntegrityRow, ReconcileOptions, RustAffected, Staleness, Tracer } from '../../types/t3.js' */
/** @import { IntegrityContext } from './context.mjs' */

/**
 * @param {IntegrityContext} ctx
 * @param {ReconcileOptions} opts
 * @param {IntegrityManifest} manifest
 * @param {Map<string, IntegrityRow>} rows the check report's rows, by id
 * @param {(row: IntegrityRow | null) => number | null} verdictAt when a row's verdict was made
 * @returns {Promise<{ staleBy: Map<string, EditedFile>, staleness: Staleness }>}
 */
export async function traceStaleness(ctx, opts, manifest, rows, verdictAt) {
  /** @type {Map<string, EditedFile>} */
  const staleBy = new Map(); // id → { file, mtime }
  /** @type {Staleness} */
  let staleness = { method: 'off', filesTraced: 0 };
  if (ctx.integrity.staleAfterSourceChange && rows.size) {
    const oldest = Math.min(...[...rows.values()].map(verdictAt).filter((t) => t != null));
    const edited = Number.isFinite(oldest) ? editedFilesSince(ctx, oldest) : [];
    staleness = { method: 'none-edited', filesTraced: edited.length };
    if (edited.length) {
      /** @type {RustAffected | null} */
      let engine = null;
      /** @type {Tracer | null | undefined} */
      const tracer =
        opts.affected ??
        (edited.length <= ctx.integrity.maxTracedFiles
          ? (engine = rustAffected(ctx))?.affected
          : null);
      if (tracer) {
        staleness.method = 'import-graph';
        try {
          const lists = await Promise.all(edited.map((f) => tracer(f.file).catch(() => null)));
          lists.forEach((ids, i) => {
            if (!ids) return;
            for (const id of ids)
              if (
                !staleBy.has(id) ||
                /** @type {EditedFile} */ (staleBy.get(id)).mtime < edited[i].mtime
              )
                staleBy.set(id, edited[i]);
          });
        } finally {
          engine?.close();
        }
      } else {
        staleness.method = 'folder';
        for (const e of manifest.stories) {
          const folder = e.importPath ? dirname(e.importPath) + '/' : null;
          for (const f of edited)
            if (folder && (f.file === e.importPath || f.file.startsWith(folder)))
              if (
                !staleBy.has(e.id) ||
                /** @type {EditedFile} */ (staleBy.get(e.id)).mtime < f.mtime
              )
                staleBy.set(e.id, f);
        }
      }
    }
  }
  return { staleBy, staleness };
}
