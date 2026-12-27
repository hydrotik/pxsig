/**
 * dashboard-check/adapter.mjs — the adapter `pxsig dashboard check` reads, and the contract version
 * its report names.
 *
 * `ui` is the adapter that `--ui`, the build's stamp, `PXSIG_UI_ADAPTER` or the project's
 * `dashboard.ui` names, in that order; null when none does, and then the fallbacks column stays
 * empty. The contract is that adapter's conformance.json `contract`, else the stamp's
 * `adapterContract`, else that of the built-in adapter pxsig picks by default (for a build with no
 * pxsig-build.json, such as the prebuilt dashboard), else 1.0.0, which is what an absent version
 * means (ui-tools/contract.mjs `contractStatus`).
 */
/** @import { DashboardBuildConfig, DashboardUiTools, UiAdapter } from '../types/t4.js' */

/**
 * @param {object} o
 * @param {string | undefined} o.spec  the adapter named (`--ui` or the stamp's), if any
 * @param {string} o.cwd
 * @param {{ adapterContract?: string } | null} o.stamp  the build's pxsig-build.json
 * @param {DashboardBuildConfig['resolveAdapter']} o.resolveAdapter
 * @param {DashboardUiTools['readConformance']} o.readConformance
 * @returns {{ ui: UiAdapter | null, contract: string }}
 */
export function checkAdapter({ spec, cwd, stamp, resolveAdapter, readConformance }) {
  /** @type {UiAdapter | null} */
  let found = null;
  try {
    found = resolveAdapter({ adapter: spec, cwd });
  } catch {
    found = null;
  }
  const ui = found && !found.from.startsWith('default') ? found : null;
  const own = found ? readConformance(found.dir)?.contract : undefined;
  return {
    ui,
    contract: (ui ? own : undefined) ?? stamp?.adapterContract ?? own ?? '1.0.0',
  };
}
