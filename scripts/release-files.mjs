#!/usr/bin/env node
/**
 * release-files.mjs — the last step of the release workflow's pack job: put the raw binaries next
 * to the packed npm tarballs and write SHA256SUMS over everything a release ships.
 *
 *   node scripts/release-files.mjs --artifacts <dir> --out <dir>
 *   node scripts/release-files.mjs --check <dir>
 *
 * --artifacts holds `pxsig-<platform>-<arch>/pxsig[.exe]`, the layout `actions/download-artifact`
 * produces for the build job (as for make-platform-packages.mjs). Each binary is copied, byte for
 * byte, to `<out>/pxsig-<platform>-<arch>[.exe]`; the copy inside each `@pxsig/cli-*` package is the
 * same file, so one checksum and one attestation cover both.
 *
 * SHA256SUMS lists every other file in <out> (sorted, `<sha256>  <name>`, the format of
 * `shasum -a 256 -c` and `sha256sum -c`). --check verifies a folder against its SHA256SUMS.
 * Node >= 20, no dependencies. Exit 1 on a failure, 2 on a usage error.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { flags } from './lib/flags.mjs';

export const SUMS = 'SHA256SUMS';
/** @param {string} path */
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * Copy `<artifacts>/pxsig-<p>-<a>/pxsig[.exe]` to `<out>/pxsig-<p>-<a>[.exe]`; returns the names.
 * @param {string} artifacts
 * @param {string} out
 */
export function copyBinaries(artifacts, out) {
  mkdirSync(out, { recursive: true });
  /** @type {string[]} */
  const names = [];
  for (const dir of readdirSync(artifacts).sort()) {
    if (!/^pxsig-[a-z0-9]+-[a-z0-9]+$/.test(dir) || !statSync(join(artifacts, dir)).isDirectory())
      continue;
    const exe = ['pxsig', 'pxsig.exe'].find((f) => existsSync(join(artifacts, dir, f)));
    if (!exe) throw new Error(`${dir}: no pxsig or pxsig.exe`);
    const name = exe.endsWith('.exe') ? `${dir}.exe` : dir;
    copyFileSync(join(artifacts, dir, exe), join(out, name));
    names.push(name);
  }
  if (!names.length) throw new Error(`no pxsig-<platform>-<arch>/ folders in ${artifacts}`);
  return names;
}

/**
 * Write `<dir>/SHA256SUMS` over every other file in <dir>; returns its text.
 * @param {string} dir
 */
export function writeSums(dir) {
  const files = readdirSync(dir)
    .filter((f) => f !== SUMS && statSync(join(dir, f)).isFile())
    .sort();
  if (!files.length) throw new Error(`nothing to checksum in ${dir}`);
  const text = files.map((f) => `${sha256(join(dir, f))}  ${f}\n`).join('');
  writeFileSync(join(dir, SUMS), text);
  return text;
}

/**
 * Verify <dir> against its SHA256SUMS: `{ ok, bad: [names], missing: [names] }`.
 * @param {string} dir
 */
export function checkSums(dir) {
  /** @type {string[]} */
  const bad = [];
  /** @type {string[]} */
  const missing = [];
  for (const line of readFileSync(join(dir, SUMS), 'utf8').split('\n').filter(Boolean)) {
    const [hash, name] = [line.slice(0, 64), line.slice(66)];
    if (!existsSync(join(dir, name))) missing.push(name);
    else if (sha256(join(dir, name)) !== hash) bad.push(name);
  }
  return { ok: !bad.length && !missing.length, bad, missing };
}

const USAGE = 'usage: release-files.mjs --artifacts <dir> --out <dir> | --check <dir>';

/**
 * The command line (lib/flags.mjs): `--check <dir>`, or `--artifacts <dir> --out <dir>`; an empty
 * value is a usage error.
 * @param {string[]} argv the arguments after the script
 */
export function filesArgs(argv) {
  const { values } = flags(
    argv,
    { check: { type: 'string' }, artifacts: { type: 'string' }, out: { type: 'string' } },
    USAGE
  );
  if (Object.values(values).includes('') || (!values.check && (!values.artifacts || !values.out))) {
    console.error(USAGE);
    process.exit(2);
  }
  return values;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { check, artifacts, out } = filesArgs(process.argv.slice(2));
  try {
    if (check) {
      const r = checkSums(check);
      for (const n of r.bad) console.error(`[release-files] ${n}: checksum does not match`);
      for (const n of r.missing) console.error(`[release-files] ${n}: missing`);
      console.log(r.ok ? `[release-files] ok · ${SUMS} matches` : '[release-files] failed');
      process.exit(r.ok ? 0 : 1);
    }
    // filesArgs exits without both.
    const [from, to] = /** @type {[string, string]} */ ([artifacts, out]);
    const bins = copyBinaries(from, to);
    const sums = writeSums(to);
    console.log(`[release-files] ${bins.length} binaries; ${SUMS}:\n${sums}`);
  } catch (e) {
    // copyBinaries/writeSums throw an Error; the fs calls a Node system error (an Error too).
    console.error(`[release-files] ${/** @type {Error} */ (e).message}`);
    process.exit(1);
  }
}
