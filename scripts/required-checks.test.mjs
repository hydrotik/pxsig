// required-checks.mjs: the one list matches ci.yml and screens.yml, and a tag's commit needs every
// one passed.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CI_CHECKS, REQUIRED, checkRuns, missingChecks } from './required-checks.mjs';

/**
 * The check names GitHub shows for ci.yml: each job's `name:`, with `${{ matrix.os }}` once per OS
 * of its matrix. Read line by line: the file's own layout (two-space jobs, `os: [a, b]`).
 * @param {string} text
 */
function ciCheckNames(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf('jobs:');
  /** @type {{ name: string, os: string[] }[]} */
  const jobs = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}[\w-]+:\s*$/.test(line)) jobs.push({ name: '', os: [] });
    const job = jobs.at(-1);
    if (!job) continue;
    const name = /^ {4}name:\s*(.+?)\s*$/.exec(line);
    if (name) job.name = name[1];
    const os = /^ {8}os:\s*\[(.*)\]\s*$/.exec(line);
    if (os) job.os = os[1].split(',').map((s) => s.trim());
  }
  return jobs.flatMap((j) =>
    j.os.length ? j.os.map((os) => j.name.replace('${{ matrix.os }}', os)) : [j.name]
  );
}

/** @param {string} file */
const workflow = (file) =>
  readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');

/** ci.yml's jobs that are not required checks: the engine build, which every Node-side job downloads. */
const NOT_REQUIRED = ['Engine (ubuntu-latest)', 'Engine (macos-latest)', 'Engine (windows-latest)'];

test('CI_CHECKS is every other job and matrix leg of ci.yml, by the name GitHub shows', () => {
  const all = ciCheckNames(workflow('ci.yml'));
  assert.deepEqual(
    all.filter((n) => NOT_REQUIRED.includes(n)),
    NOT_REQUIRED
  );
  const names = all.filter((n) => !NOT_REQUIRED.includes(n));
  assert.equal(names.length, 14);
  assert.deepEqual([...CI_CHECKS].sort(), [...names].sort());
  assert.ok(CI_CHECKS.includes('Examples (end to end) (windows-latest)'));
});

/**
 * Each job of a workflow, as its lines up to the next job (two-space keys under `jobs:`).
 * @param {string} text
 */
function jobBlocks(text) {
  const lines = text.split(/\r?\n/);
  /** @type {string[][]} */
  const jobs = [];
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    if (/^ {2}[\w-]+:\s*$/.test(line)) jobs.push([]);
    jobs.at(-1)?.push(line);
  }
  return jobs.map((j) => j.join('\n'));
}

test('a required check that needs another job runs whatever that job did, so it is never skipped', () => {
  // A job whose `needs` failed is skipped unless its `if` says otherwise, and the ruleset counts a
  // skipped check as passed: these jobs run, and fail without the artifact they download.
  for (const file of ['ci.yml', 'screens.yml']) {
    const required = jobBlocks(workflow(file)).filter((j) =>
      ciCheckNames(`jobs:\n${j}`).some((n) => REQUIRED.includes(n))
    );
    assert.ok(required.length > 0, file);
    for (const job of required.filter((j) => /^ {4}needs:/m.test(j)))
      assert.match(job, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m, job.split('\n', 2).join(' '));
  }
});

test("REQUIRED is ci.yml's checks plus screens.yml's live screens job, each once", () => {
  assert.ok(ciCheckNames(workflow('screens.yml')).includes('Dashboard screens'));
  assert.deepEqual(REQUIRED, [...CI_CHECKS, 'Dashboard screens']);
  assert.equal(new Set(REQUIRED).size, 15);
});

test('Dashboard screens fails without the design-system secret, except on a pull request', () => {
  const yml = workflow('screens.yml');
  const step = yml.slice(
    yml.indexOf('- id: has'),
    yml.indexOf("- if: steps.has.outputs.ds == 'true'")
  );
  assert.match(
    step,
    /if \[ "\$\{HAS_DS\}" != true \] && \[ "\$\{GITHUB_EVENT_NAME\}" != pull_request \]; then\n\s+echo "::error::[^\n]*"\n\s+exit 1\n/
  );
  assert.match(
    step,
    /elif \[ "\$\{HAS_DS\}" != true \]; then\n\s+echo "::notice::[^\n]*"\n\s+echo "ds=false"/
  );
});

test('a tag needs Dashboard screens passed, as any other required check', () => {
  const runs = CI_CHECKS.map((n) => run(n, 'success'));
  assert.deepEqual(missingChecks(runs), ['Dashboard screens: no run on this commit']);
  runs.push(run('Dashboard screens', 'failure'));
  assert.deepEqual(missingChecks(runs), ['Dashboard screens: failure']);
  runs.push(run('Dashboard screens', 'success', '2026-10-28T11:00:00Z'));
  assert.deepEqual(missingChecks(runs), []);
});

/**
 * @param {string} name
 * @param {string | null} conclusion
 * @param {string} [started]
 * @param {string} [status]
 */
const run = (name, conclusion, started = '2026-10-28T10:00:00Z', status = 'completed') => ({
  name,
  conclusion,
  started_at: started,
  status,
});

test('every required check passed: nothing to report', () => {
  const pages = [
    { check_runs: REQUIRED.slice(0, 5).map((n) => run(n, 'success')) },
    {
      check_runs: [
        ...REQUIRED.slice(5).map((n) => run(n, 'success')),
        run('Build linux-x64', 'failure'),
      ],
    },
  ];
  assert.deepEqual(missingChecks(checkRuns(pages)), []);
});

test('a missing, failed or running check is named; the latest re-run counts', () => {
  const runs = REQUIRED.filter((n) => !/^(Rust|Clean)/.test(n)).map((n) => run(n, 'success'));
  runs.push(run('Clean repository', 'failure'));
  runs.push(run('Rust (ubuntu-latest)', 'failure', '2026-10-28T09:00:00Z'));
  runs.push(run('Rust (ubuntu-latest)', 'success', '2026-10-28T11:00:00Z'));
  runs.push(run('Rust (macos-latest)', null, '2026-10-28T11:00:00Z', 'in_progress'));
  runs.push(run('Node (windows-latest)', 'failure', '2026-10-28T12:00:00Z'));
  assert.deepEqual(missingChecks(checkRuns({ check_runs: runs })), [
    'Clean repository: failure',
    'Rust (macos-latest): in_progress',
    'Rust (windows-latest): no run on this commit',
    'Node (windows-latest): failure',
  ]);
});

test('anything but check-run pages reads as no runs', () => {
  assert.deepEqual(checkRuns(null), []);
  assert.deepEqual(checkRuns({ message: 'Not Found' }), []);
  assert.equal(missingChecks([]).length, 15);
});
