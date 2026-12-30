#!/usr/bin/env node
/**
 * bundle-sbom.mjs — the third-party packages compiled into the prebuilt dashboard, added to a
 * CycloneDX SBOM. The release's npm SBOM (`pxsig-npm.cdx.json`) lists what installing pxsig
 * brings in; the dashboard's bundle (its classic script `dist/dashboard/classic/assets/app.js`,
 * which serve serves and a static report copies) inlines packages of its own that npm never sees. This step appends those, each with a `pxsig:bundled-in` property for
 * every file it is in.
 *
 *   node scripts/bundle-sbom.mjs --dashboard <dir> --sbom <file.cdx.json> [--base <dir>]
 *   node scripts/bundle-sbom.mjs --dashboard <dir> --list [--base <dir>]
 *
 * The packages are the dashboard's BUILD.json `bundled` list (scripts/build-record.mjs), which this
 * repository's build takes from its module graph (`bundledGraphPlugin` below: every module inside a
 * node_modules folder, by the package.json it belongs to), together with the module paths the
 * unminified build keeps as comments (`// ../../node_modules/.pnpm/<name>@<version>_<peers>/…`, or
 * `// node_modules/<name>/…` with no version). Which files each package is in comes from BUILD.json
 * (the module graph's chunks and assets), else from which files' module paths name it. A
 * version or licence a comment's path does not give comes from BUILD.json, else from the package's
 * package.json at that path resolved against --base (the folder the build ran in; default
 * packages/dashboard). A run replaces the components an earlier run added, and the output is
 * sorted, so the same inputs give the same file.
 * Node >= 22, no dependencies. Exit 1 on a failure, 2 on a usage error.
 *
 * @typedef {{ name: string, version: string | null, path?: string, license?: string | null, files?: string[] }} Bundled
 * @typedef {{ ref: string, dependsOn?: string[] }} CdxDependency
 * @typedef {{ 'bom-ref'?: string, purl?: string, [key: string]: unknown }} CdxComponent
 * @typedef {{ components?: CdxComponent[], dependencies?: CdxDependency[], [key: string]: unknown }} Cdx
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REF_PREFIX = 'pxsig-dashboard|';
/**
 * The module graph's package list, which `bundledGraphPlugin` writes at the top of the build's
 * output folder and scripts/build-record.mjs reads into BUILD.json and removes: it never ships.
 */
export const GRAPH_FILE = '.bundled.json';
const defaultBase = fileURLToPath(new URL('../packages/dashboard', import.meta.url));

// <prefix>node_modules/.pnpm/<key>/node_modules/<name>/  — a pnpm store path; the key starts with
// the name (`/` as `+`), `@`, the version, then `_<peers>` when the package has peers.
const PNPM =
  /([^\s"'`()]*?node_modules\/\.pnpm\/([^/\s"'`]+)\/node_modules\/((?:@[^/\s"'`]+\/)?[^/\s"'`]+))\//g;
// <prefix>node_modules/<name>/ outside the pnpm store (an npm or yarn layout, or a
// pnpm build whose bundler writes the path through the link): no version in it.
const FLAT =
  /([^\s"'`()]*?(?<!\.pnpm\/[^/\s]+\/)node_modules\/((?:@[^/.\s"'`][^/\s"'`]*\/)?[^/.\s"'`][^/\s"'`]*))\//g;

/**
 * The packages named by module paths in a bundle's text, sorted by name then version. A pnpm store
 * path gives the version; a flat node_modules path gives `version: null` (resolve it from disk).
 * @param {string} text
 * @returns {Bundled[]}
 */
export function bundledPackages(text) {
  /** @type {Map<string, Bundled>} */
  const found = new Map();
  for (const [, path, key, name] of text.matchAll(PNPM)) {
    const head = `${name.replace('/', '+')}@`;
    // A path through another package's node_modules link names a dependency, not the store entry.
    if (!key.startsWith(head)) continue;
    const version = key.slice(head.length).split('_')[0];
    if (!version || found.has(`${name}@${version}`)) continue;
    found.set(`${name}@${version}`, { name, version, path });
  }
  for (const [, path, name] of text.matchAll(FLAT)) {
    if (path.includes('/.pnpm/') || [...found.values()].some((p) => p.name === name)) continue;
    if (!found.has(`${name}@`)) found.set(`${name}@`, { name, version: null, path });
  }
  return [...found.values()].sort(
    (a, b) => cmp(a.name, b.name) || cmp(a.version ?? '', b.version ?? '')
  );
}

/** @param {string} a @param {string} b */
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A package.json's licence as one SPDX string (`license`, or the old `licenses` list), or null.
 * @param {{ license?: unknown, licenses?: unknown }} pj
 * @returns {string | null}
 */
export function licenseOf(pj) {
  const one = (/** @type {unknown} */ l) =>
    typeof l === 'string' ? l : l && typeof l === 'object' && 'type' in l ? String(l.type) : null;
  if (pj.license) return one(pj.license);
  if (Array.isArray(pj.licenses)) {
    const all = pj.licenses.map(one).filter(Boolean);
    return all.length > 1 ? `(${all.join(' OR ')})` : (all[0] ?? null);
  }
  return null;
}

/**
 * The package a module of a build belongs to: below the last node_modules folder of the module's
 * real path, the nearest package.json upward whose `name` is the name that path gives
 * (`node_modules/<name>/` or `node_modules/@<scope>/<name>/`). Null for a module outside any
 * node_modules folder (this repository's own source, a linked workspace package), a virtual module,
 * or one whose package.json cannot be found.
 * @param {string} id  a module id, as the bundler gives it (an absolute path, maybe with a query)
 * @returns {{ name: string, version: string | null, license: string | null } | null}
 */
export function packageOf(id) {
  const path = id.split('?')[0];
  if (path.startsWith('\0') || !isAbsolute(path) || !existsSync(path)) return null;
  const real = realpathSync(path);
  const parts = real.split(sep);
  const at = parts.lastIndexOf('node_modules');
  if (at < 0 || at + 1 >= parts.length - 1) return null;
  const scoped = parts[at + 1].startsWith('@');
  const name = scoped ? `${parts[at + 1]}/${parts[at + 2]}` : parts[at + 1];
  const top = parts.slice(0, at + 1).join(sep);
  for (let dir = dirname(real); dir.length > top.length; dir = dirname(dir)) {
    const file = join(dir, 'package.json');
    if (!existsSync(file)) continue;
    /** @type {{ name?: unknown, version?: unknown, license?: unknown, licenses?: unknown }} */
    let pj;
    try {
      // a package.json: `name` and `version` are strings when set
      pj = /** @type {typeof pj} */ (JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      continue;
    }
    if (pj.name !== name) continue; // a nested package.json (`{ "type": "module" }`) or another package
    return {
      name,
      version: typeof pj.version === 'string' ? pj.version : null,
      license: licenseOf(pj),
    };
  }
  return null;
}

/** @typedef {{ name: string, version: string | null, license: string | null, files: string[] }} GraphPackage */

/**
 * The packages that modules belong to (`packageOf`), one per name and version, sorted, each with
 * the output files its modules are in (sorted).
 * @param {Iterable<[id: string, file: string]>} placed  a module id and an output file that holds it
 * @returns {GraphPackage[]}
 */
export function graphPackages(placed) {
  /** @type {Map<string, GraphPackage>} */
  const found = new Map();
  for (const [id, file] of placed) {
    const p = packageOf(id);
    if (!p) continue;
    const key = `${p.name}@${p.version ?? ''}`;
    const had = found.get(key) ?? { ...p, files: [] };
    if (!had.files.includes(file)) had.files.push(file);
    found.set(key, had);
  }
  return [...found.values()]
    .map((p) => ({ ...p, files: p.files.sort(cmp) }))
    .sort((a, b) => cmp(a.name, b.name) || cmp(a.version ?? '', b.version ?? ''));
}

/** A stylesheet request: its code goes to the build's CSS files, not to the chunk's script. */
const CSS = /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)(\?|$)/;

/**
 * @typedef {{ type: 'chunk', fileName: string, modules?: Record<string, { renderedLength: number }>, viteMetadata?: { importedCss?: Set<string> } }} PlacedChunk
 * @typedef {{ type: 'asset', fileName: string, originalFileNames?: string[] }} PlacedAsset
 */

/**
 * Where a bundle put each module: a chunk's modules with code are in its script, its stylesheets
 * in the CSS files Vite gives for the chunk (with `cssCodeSplit: false`, none: then the bundle's
 * CSS files); an asset (a font, an image) is the source file it was emitted from, resolved
 * against `root`. Files are named relative to `rel` (where the list is written).
 * @param {Record<string, PlacedChunk | PlacedAsset>} bundle
 * @param {{ root: string, dir: string, rel: string }} at  the build's root, its output folder
 * @returns {[id: string, file: string][]}
 */
export function placedModules(bundle, { root, dir, rel }) {
  const name = (/** @type {string} */ f) => relative(rel, join(dir, f)).split(sep).join('/');
  const all = Object.values(bundle);
  const cssFiles = all.filter((c) => c.type === 'asset' && c.fileName.endsWith('.css'));
  /** @type {[string, string][]} */
  const out = [];
  for (const c of all) {
    if (c.type === 'asset') {
      for (const o of c.originalFileNames ?? []) out.push([resolve(root, o), name(c.fileName)]);
      continue;
    }
    const css = [...(c.viteMetadata?.importedCss ?? [])];
    const styles = css.length ? css : cssFiles.map((a) => a.fileName);
    for (const [id, m] of Object.entries(c.modules ?? {})) {
      if (!(m.renderedLength > 0)) continue;
      if (CSS.test(id)) for (const f of styles) out.push([id, name(f)]);
      else out.push([id, name(c.fileName)]);
    }
  }
  return out;
}

/**
 * A Vite (rolldown or Rollup) plugin that writes, once the bundle is written, `graphPackages` of
 * every module and asset the bundle holds to `file` (JSON), each package's files relative to the
 * folder `file` is in. For this repository's build only (packages/dashboard/vite.config.mjs): it
 * gives BUILD.json its `bundled` list, whatever module paths the bundler writes into the bundle as
 * comments.
 * @param {string} file
 */
export function bundledGraphPlugin(file) {
  let root = process.cwd();
  return {
    name: 'pxsig-bundled-packages',
    /** @param {{ root: string }} config */
    configResolved(config) {
      root = config.root;
    },
    /**
     * @param {{ dir?: string }} options
     * @param {Record<string, PlacedChunk | PlacedAsset>} bundle
     */
    writeBundle(options, bundle) {
      const rel = dirname(file);
      const placed = placedModules(bundle, { root, dir: options.dir ?? rel, rel });
      mkdirSync(rel, { recursive: true });
      writeFileSync(file, `${JSON.stringify(graphPackages(placed), null, 2)}\n`);
    },
  };
}

/**
 * Fills in `version` (flat paths) and `license` from each package's package.json under `base`,
 * where it exists; `known` (BUILD.json's `bundled`) is used first: a path with no version takes
 * the version of the one known entry of that name, when there is exactly one.
 * @param {Bundled[]} pkgs
 * @param {string} base
 * @param {Bundled[]} [known]
 * @returns {Bundled[]}
 */
export function resolvePackages(pkgs, base, known = []) {
  return pkgs
    .map((p) => {
      /** @typedef {{ version?: string, license?: unknown, licenses?: unknown }} PackageJson */
      /** @type {PackageJson | null} */
      let pj = null;
      const file = p.path ? resolve(base, p.path, 'package.json') : null;
      if (file && existsSync(file)) {
        try {
          pj = /** @type {PackageJson} */ (JSON.parse(readFileSync(file, 'utf8')));
        } catch {
          // an unreadable package.json leaves the licence unknown
        }
      }
      const named = known.filter((x) => x.name === p.name && x.version);
      const version =
        p.version ?? (named.length === 1 ? named[0].version : null) ?? pj?.version ?? null;
      const k = known.find((x) => x.name === p.name && x.version === version);
      return { ...p, version, license: k?.license ?? (pj ? licenseOf(pj) : null) };
    })
    .sort((a, b) => cmp(a.name, b.name) || cmp(a.version ?? '', b.version ?? ''));
}

/**
 * A license entry in CycloneDX form: an SPDX id, an SPDX expression, or a free name.
 * @param {string} l
 */
const cdxLicense = (l) =>
  /\s(OR|AND|WITH)\s/.test(l)
    ? { expression: l.replace(/^\((.*)\)$/, '$1') }
    : /^[A-Za-z0-9.+-]+$/.test(l)
      ? { license: { id: l } }
      : { license: { name: l } };

/**
 * One bundled package as a CycloneDX component (the scope as `group`, as cyclonedx-npm writes it).
 * @param {Bundled} p
 * @param {string} file  the bundle file, as a path inside the pxsig package, when `p.files` (each
 *                       file the package is in) is not known
 * @returns {CdxComponent}
 */
export function component(p, file) {
  const [group, name] = p.name.startsWith('@') ? p.name.split('/') : [null, p.name];
  const purl = `pkg:npm/${group ? `${encodeURIComponent(group)}/` : ''}${name}${p.version ? `@${p.version}` : ''}`;
  return {
    type: 'library',
    'bom-ref': `${REF_PREFIX}${p.name}@${p.version ?? ''}`,
    ...(group ? { group } : {}),
    name,
    ...(p.version ? { version: p.version } : {}),
    ...(p.license ? { licenses: [cdxLicense(p.license)] } : {}),
    purl,
    properties: [
      { name: 'cdx:npm:package:bundled', value: 'true' },
      ...(p.files ?? [file]).map((f) => ({ name: 'pxsig:bundled-in', value: f })),
    ],
  };
}

/**
 * The SBOM with the bundled packages appended (any added by an earlier run replaced). Each is a
 * dependency of the `pxsig` component when the SBOM has one.
 * @param {Cdx} sbom
 * @param {Bundled[]} pkgs
 * @param {string} file
 * @returns {Cdx}
 */
export function appendBundled(sbom, pkgs, file) {
  const ours = (/** @type {string | undefined} */ ref) => !!ref?.startsWith(REF_PREFIX);
  const added = pkgs.map((p) => component(p, file));
  const refs = added.map((c) => /** @type {string} */ (c['bom-ref']));
  const pxsig = (sbom.components ?? []).find((c) => c.purl?.startsWith('pkg:npm/pxsig@'));
  const deps = (sbom.dependencies ?? [])
    .filter((d) => !ours(d.ref))
    .map((d) => {
      const rest = d.dependsOn?.filter((r) => !ours(r));
      const on = d.ref === pxsig?.['bom-ref'] ? [...(rest ?? []), ...refs] : rest;
      return on && (on.length || d.dependsOn) ? { ...d, dependsOn: on } : d;
    });
  return {
    ...sbom,
    components: [...(sbom.components ?? []).filter((c) => !ours(c['bom-ref'])), ...added],
    dependencies: [...deps, ...refs.map((ref) => ({ ref }))],
  };
}

/**
 * The bundle files under a built dashboard (every .js and .css, sorted), as paths relative to it.
 * @param {string} dir
 * @returns {string[]}
 */
export function bundleFiles(dir) {
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {string} */ d) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|css)$/.test(f)) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/**
 * The packages bundled into a built dashboard, with versions and licences where known, and the
 * files each is in (`files`, paths inside the pxsig package). `file` is the entry script.
 * @param {string} dir
 * @param {string} [base]
 * @returns {{ file: string, packages: Bundled[] }}
 */
export function dashboardPackages(dir, base = defaultBase) {
  const files = bundleFiles(dir);
  const texts = files.map((f) => readFileSync(join(dir, f), 'utf8'));
  const text = texts.join('\n');
  const perFile = texts.map((t) => bundledPackages(t));
  /** @param {Bundled} p */
  const filesOf = (p) =>
    files
      .filter((_, i) =>
        perFile[i].some(
          (q) =>
            q.name === p.name &&
            (p.version === null || q.version === null || q.version === p.version)
        )
      )
      .map((f) => `dist/dashboard/${f}`);
  /** @type {Bundled[]} */
  let known = [];
  const record = join(dir, 'BUILD.json');
  if (existsSync(record)) {
    try {
      // BUILD.json as scripts/build-record.mjs writes it: `bundled` lists name, version, licence
      // and, from the module graph, the files each package is in.
      known =
        /** @type {{ bundled?: Bundled[] }} */ (JSON.parse(readFileSync(record, 'utf8'))).bundled ??
        [];
    } catch {
      // an unreadable record: licences come from disk only
    }
  }
  const file = `dist/dashboard/${files.find((f) => f === 'assets/app.js') ?? files.find((f) => f.endsWith('app.js')) ?? files[0] ?? ''}`;
  const found = resolvePackages(bundledPackages(text), base, known);
  const has = (/** @type {Bundled} */ k) =>
    found.some((p) => p.name === k.name && p.version === k.version);
  // A path that gave no version, and BUILD.json names that package's versions: those stand for it.
  const kept = found.filter((p) => p.version || !known.some((k) => k.name === p.name && k.version));
  // Packages the module graph found that no comment names (BUILD.json `bundled`).
  const added = known
    .filter((k) => !has(k))
    .map((k) => ({ name: k.name, version: k.version ?? null, license: k.license ?? null }));
  const packages = [...kept, ...added]
    .map((p) => {
      // The module graph's files (BUILD.json, relative to the dashboard), else the module paths'.
      const graph = known.find((k) => k.name === p.name && k.version === p.version)?.files;
      const files = graph?.length ? graph.map((g) => `dist/dashboard/${g}`) : filesOf(p);
      return { ...p, files: files.length ? files : [file] };
    })
    .sort((a, b) => cmp(a.name, b.name) || cmp(a.version ?? '', b.version ?? ''));
  return { file, packages };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  /** @param {string} k */
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  const [dir, sbomFile] = [opt('--dashboard'), opt('--sbom')];
  if (!dir || (!sbomFile && !args.includes('--list'))) {
    console.error(
      'usage: bundle-sbom.mjs --dashboard <dir> (--sbom <file.cdx.json> | --list) [--base <dir>]'
    );
    process.exit(2);
  }
  try {
    const { file, packages } = dashboardPackages(dir, opt('--base') ?? defaultBase);
    if (!sbomFile) {
      console.log(JSON.stringify(packages, null, 2));
      process.exit(0);
    }
    // A CycloneDX JSON document, as cyclonedx-npm writes it.
    const sbom = /** @type {Cdx} */ (JSON.parse(readFileSync(sbomFile, 'utf8')));
    writeFileSync(sbomFile, `${JSON.stringify(appendBundled(sbom, packages, file), null, 2)}\n`);
    const noLicence = packages.filter((p) => !p.license).map((p) => p.name);
    console.log(
      `[bundle-sbom] ${packages.length} bundled packages added to ${sbomFile}` +
        (noLicence.length ? `; no licence found for ${noLicence.join(', ')}` : '')
    );
  } catch (e) {
    // fs calls and JSON.parse throw an Error.
    console.error(`[bundle-sbom] ${/** @type {Error} */ (e).message}`);
    process.exit(1);
  }
}
