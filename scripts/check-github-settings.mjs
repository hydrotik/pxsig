#!/usr/bin/env node
/**
 * check-github-settings.mjs — the Main ruleset on GitHub requires the checks infra/github says.
 *
 *   gh api repos/<owner>/<repo>/rulesets/<id> > main.json
 *   node scripts/check-github-settings.mjs main.json
 *
 * infra/github/required-checks.json is the list OpenTofu applies (infra/github/README.md). A
 * change made in the settings page instead, or a save that did not persist, shows here as a name
 * missing from the ruleset or one it requires that the list lacks.
 * Exit: 0 the same · 1 they differ (each name listed) · 2 usage.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The checks infra/github applies to the Main ruleset. */
export const EXPECTED = /** @type {string[]} */ (
  JSON.parse(readFileSync(resolve(ROOT, 'infra/github/required-checks.json'), 'utf8'))
);

/**
 * The check names a ruleset (GitHub's `GET /repos/{owner}/{repo}/rulesets/{id}`) requires.
 * @param {{ rules?: { type: string, parameters?: { required_status_checks?: { context: string }[] } }[] }} ruleset
 * @returns {string[]}
 */
export function requiredContexts(ruleset) {
  return (ruleset.rules ?? [])
    .filter((r) => r.type === 'required_status_checks')
    .flatMap((r) => r.parameters?.required_status_checks ?? [])
    .map((c) => c.context);
}

/**
 * What the ruleset lacks and what it adds, against `expected`.
 * @param {Parameters<typeof requiredContexts>[0]} ruleset
 * @param {string[]} [expected]
 */
export function drift(ruleset, expected = EXPECTED) {
  const live = new Set(requiredContexts(ruleset));
  const want = new Set(expected);
  return {
    missing: expected.filter((n) => !live.has(n)),
    extra: [...live].filter((n) => !want.has(n)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/check-github-settings.mjs <ruleset.json>');
    process.exit(2);
  }
  const { missing, extra } = drift(
    /** @type {Parameters<typeof drift>[0]} */ (JSON.parse(readFileSync(file, 'utf8')))
  );
  for (const n of missing) console.log(`missing from the ruleset: ${n}`);
  for (const n of extra) console.log(`required by the ruleset, not in infra/github: ${n}`);
  if (missing.length || extra.length) {
    console.log('Apply infra/github (tofu apply), or change required-checks.json to match.');
    process.exit(1);
  }
  console.log(`the ruleset requires the ${EXPECTED.length} checks in infra/github`);
}
