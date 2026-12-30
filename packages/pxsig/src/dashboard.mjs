/**
 * dashboard.mjs — `pxsig dashboard build | gaps`: the dashboard rebuilt on a project's own design
 * system, through a UI adapter (docs/ui/build-adapter.md).
 *
 *   pxsig dashboard gaps  [--ui <path>] [--json]   the adapter's coverage of the UI contract
 *   pxsig dashboard build [--ui <path>] [--out <dir>]
 *   pxsig dashboard check [--ui <path>] [--build <dir>] [--out <dir>] [--themes dark,light] [--strict]
 *                                                  every feature's screens on that build (dashboard-check.mjs)
 *   pxsig dashboard parity --storybook <dir> [--ui <path>] [--build <dir>] [--out <dir>]
 *                                                  the adapter's components beside the design
 *                                                  system's stories (dashboard-parity.mjs)
 *
 * --ui defaults to `dashboard.ui` in the current folder's pxsig.config.json. The dashboard's source
 * ships in this package (`dashboard/`, or `../dashboard` in a source checkout); the build runs Vite
 * from the current project, which needs vite, @vitejs/plugin-react, @vanilla-extract/vite-plugin,
 * react and react-dom installed. A build is one classic script in classic/, which `pxsig serve`
 * serves and `pxsig report` copies. The default output
 * (node_modules/.cache/pxsig/dashboard, with a pxsig-build.json stamp listing the build's files) is
 * what `pxsig serve` serves while it is current (lib/dashboard-dir.mjs); the prebuilt dashboard in
 * dist/ is untouched.
 *
 * Both compare the adapter's contract version (conformance.json `contract`) with this pxsig's
 * (docs/ui/contract-changes.md): an older minor builds, naming what falls back; an older major is a
 * `gaps` problem and `build` refuses, with the migration notes; a newer one is a note.
 */
import { writeFileSync } from 'node:fs';
import { pxsigSource, sourceFields } from './lib/build-identity.mjs';
import { stampAdapter } from './lib/stamp-adapter.mjs';
import { buildDirFor, buildFiles, shellWord, STAMP } from './lib/dashboard-dir.mjs';
import { PXSIG_VERSION } from './lib/workspace.mjs';
import { herePath } from './lib/machine.mjs';
import { join, relative, resolve } from 'node:path';
import { adapterOf, dashboardSource, load, projectVite } from './lib/dashboard-source.mjs';
/** @import { Flags } from './types.js' */
/** @import { DashboardBuildConfig, DashboardPostbuild, DashboardUiTools, GapsReport, ScreenResult } from './types/t4.js' */

/** `pxsig dashboard check` prints at most this many region-rule findings; summary.md has them all. */
const FIDELITY_LINES = 20;
/**
 * @param {Flags} flags
 * @param {string} [cwd]
 * @returns {Promise<{ report: GapsReport, text: string }>}
 */
export async function gaps(flags, cwd = process.cwd()) {
  const src = dashboardSource();
  const ui = await adapterOf(flags, cwd);
  // The dashboard source's own module (packages/dashboard/ui-tools.mjs).
  const { buildManifest, gapsOf, gapsText } = /** @type {DashboardUiTools} */ (
    await load(src, 'ui-tools.mjs')
  );
  const report = gapsOf({ adapterFile: ui.file, manifest: buildManifest() });
  return { report, text: gapsText(report) };
}

/**
 * @param {Flags} flags
 * @param {string} [cwd]
 * @param {(m: string) => unknown} [log]
 */
export async function build(
  flags,
  cwd = process.cwd(),
  log = (m) => process.stderr.write(`${m}\n`)
) {
  const src = dashboardSource();
  const ui = await adapterOf(flags, cwd);
  // The dashboard source's own modules (packages/dashboard).
  const { dashboardConfig, packageDir } = /** @type {DashboardBuildConfig} */ (
    await load(src, 'build-config.mjs')
  );
  const { contractStatus, readConformance } = /** @type {DashboardUiTools} */ (
    await load(src, 'ui-tools.mjs')
  );
  const contract = contractStatus(readConformance(ui.dir)?.contract ?? '1.0.0');
  if (contract.status === 'older-major')
    throw new Error(
      [`the "${ui.name}" adapter is ${contract.line}.`, ...(contract.notes ?? [])].join('\n\n')
    );
  if (contract.status !== 'same') log(`[dashboard] the "${ui.name}" adapter is ${contract.line}`);
  const { vite, react, vanillaExtractPlugin } = await projectVite(cwd, packageDir, 'build');
  const { buildClassic } = /** @type {DashboardPostbuild} */ (await load(src, 'postbuild.mjs'));
  // The default folder is where `pxsig serve` looks for this project's build.
  const outDir = typeof flags.out === 'string' ? resolve(cwd, flags.out) : buildDirFor(cwd);
  log(
    `[dashboard] building with the "${ui.name}" adapter (${relative(cwd, ui.file) || ui.file}; from ${ui.from}) into ${relative(cwd, outDir) || outDir}`
  );
  // One classic script in classic/: what serve serves and a static report copies.
  await buildClassic(
    vite,
    (format, dir) =>
      dashboardConfig({
        adapter: ui.file,
        cwd,
        outDir: dir,
        resolveFrom: [cwd],
        react,
        vanillaExtractPlugin,
        root: src,
        viteVersion: vite.version,
        parse: vite.parseSync,
        format,
      }),
    outDir
  );
  // What serve compares: this pxsig's version, its checkout's commit and changes (none from an
  // installed package: lib/build-identity.mjs) and when the build ran (against the adapter's
  // edits). `adapter` is the adapter for dashboard check (stampAdapter: never an absolute path);
  // `adapterName` is what the page shows.
  const stamp = {
    adapter: stampAdapter(ui, cwd, join(src, 'src', 'ui', 'adapters')),
    adapterName: ui.name,
    pxsig: PXSIG_VERSION,
    ...sourceFields(pxsigSource()),
    contract: contract.current,
    adapterContract: contract.adapter,
    builtAt: Date.now(),
    files: buildFiles(outDir),
  };
  writeFileSync(join(outDir, STAMP), `${JSON.stringify(stamp, null, 2)}\n`);
  return { outDir, adapter: ui.name, fromConfig: ui.from === 'pxsig.config.json dashboard.ui' };
}

/**
 * What `pxsig dashboard build` prints: the folder relative to the current one `cwd`, so the line
 * pastes as it is there (an absolute path names the user); `--json` keeps the absolute folder.
 * `usual`: the default output, which `pxsig serve` picks up by itself.
 * @param {string} outDir
 * @param {boolean} usual
 * @param {string} [cwd]
 */
export function builtText(outDir, usual, cwd = process.cwd()) {
  const dir = herePath(outDir, { cwd });
  return `built ${dir}\n${usual ? 'pxsig serve serves it from now on, while it is newer than the adapter' : `serve it: PXSIG_DASHBOARD_DIR=${shellWord(dir)} pxsig serve`}`;
}

/**
 * The CLI entry: `pxsig dashboard <build | gaps>`. Returns an exit code.
 * @param {string | undefined} sub
 * @param {Flags} flags
 * @param {{ emit?: (s: string) => unknown }} [opts]
 * @returns {Promise<number>}
 */
export async function dashboardCommand(
  sub,
  flags,
  { emit = (s) => process.stdout.write(`${s}\n`) } = {}
) {
  if (sub === 'gaps') {
    const { report, text } = await gaps(flags);
    emit(flags.json ? JSON.stringify(report, null, 2) : text);
    return report.problems.length ? 1 : 0;
  }
  if (sub === 'build') {
    const { outDir, fromConfig } = await build(flags);
    emit(flags.json ? JSON.stringify({ outDir }) : builtText(outDir, !flags.out && fromConfig));
    return 0;
  }
  if (sub === 'check') {
    /** Each region rule an adapter breaks, a line each (FIDELITY_LINES at most), with its screen. */
    const fidelityLines = (/** @type {ScreenResult[]} */ screens) => {
      const all = screens.flatMap((x) =>
        x.fidelity.map((f) => `  ${f.rule}: ${x.feature} #${x.index + 1} (${x.theme}): ${f.text}`)
      );
      return all.length > FIDELITY_LINES
        ? [
            ...all.slice(0, FIDELITY_LINES),
            `  and ${all.length - FIDELITY_LINES} more in summary.md`,
          ]
        : all;
    };
    const { CheckSetupError, dashboardCheck } = await import('./dashboard-check.mjs');
    try {
      const { code, report, outDir } = await dashboardCheck(flags);
      const s = report.summary;
      emit(
        flags.json
          ? JSON.stringify(report, null, 2)
          : [
              `${s.rendered} of ${s.screens} screens rendered${s.failed ? `, ${s.failed} failed` : ''} · ${s.withFidelity} breaking a region rule · ${s.withAxe} with axe violations · ${s.withLayout} with layout findings · ${s.withAlignment ?? 0} with alignment findings${report.strict ? '' : ' (advisory; --strict makes them fail)'}`,
              ...report.screens
                .filter((x) => !x.rendered)
                .map((x) => `  failed: ${x.feature} #${x.index + 1} (${x.theme}): ${x.reason}`),
              ...fidelityLines(report.screens),
              report.reference.used ? null : `no reference column: ${report.reference.note}`,
              report.compare
                ? `compared with ${report.compare.dir}: ${report.compare.changed} changed${report.compare.removed.length ? `, ${report.compare.removed.length} gone` : ''} (advisory)`
                : null,
              `gallery: ${join(outDir, 'index.html')}`,
            ]
              .filter(Boolean)
              .join('\n')
      );
      return code;
    } catch (e) {
      if (e instanceof CheckSetupError) {
        process.stderr.write(`[dashboard] setup error: ${e.message}\n`);
        return 2;
      }
      throw e;
    }
  }
  if (sub === 'parity') {
    const { ParitySetupError, dashboardParity, parityText } =
      await import('./dashboard-parity.mjs');
    try {
      const r = await dashboardParity(flags, process.cwd(), (m) => process.stderr.write(`${m}\n`));
      emit(flags.json ? JSON.stringify(r.report, null, 2) : parityText(r, process.cwd()));
      return r.code;
    } catch (e) {
      if (e instanceof ParitySetupError) {
        process.stderr.write(`[dashboard] setup error: ${e.message}\n`);
        return 2;
      }
      throw e;
    }
  }
  throw new Error(
    'usage: pxsig dashboard build [--ui <path>] [--out <dir>] | pxsig dashboard gaps [--ui <path>] [--json] | pxsig dashboard check [--build <dir>] [--out <dir>] [--themes dark,light] [--strict] | pxsig dashboard parity --storybook <dir> [--ui <path>] [--build <dir>] [--out <dir>] [--themes dark,light] [--json]'
  );
}
