// check-github-settings.mjs: infra/github's list is ci.yml's plus screens, and drift is named; the
// jobs that publish, push or attest run in an environment infra/github declares.
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { EXPECTED, drift } from './check-github-settings.mjs';
import { REQUIRED } from './required-checks.mjs';

/** @param {string[]} names */
const ruleset = (names) => ({
  rules: [
    { type: 'deletion' },
    {
      type: 'required_status_checks',
      parameters: {
        required_status_checks: names.map((context) => ({ context, integration_id: 15368 })),
      },
    },
  ],
});

test('infra/github requires every REQUIRED check, plus Dashboard screens, each once', () => {
  assert.deepEqual([...EXPECTED].sort(), [...REQUIRED, 'Dashboard screens'].sort());
  assert.equal(new Set(EXPECTED).size, EXPECTED.length);
});

test('a ruleset with the same checks, in any order, has no drift', () => {
  assert.deepEqual(drift(ruleset([...EXPECTED].reverse())), { missing: [], extra: [] });
});

test('a check the ruleset lacks and one it adds are both named', () => {
  const live = EXPECTED.filter((n) => n !== 'Clean repository').concat('Lint');
  assert.deepEqual(drift(ruleset(live)), { missing: ['Clean repository'], extra: ['Lint'] });
});

test('a ruleset with no status-check rule lacks every check', () => {
  assert.deepEqual(drift({ rules: [{ type: 'deletion' }] }).missing, EXPECTED);
});

/**
 * Each job of a workflow file: its `environment:` and the scopes its `permissions:` sets to write.
 * Read line by line: the files' own layout (two-space jobs, four-space keys, six-space scopes).
 * @param {string} text
 */
function jobs(text) {
  const lines = text.split(/\r?\n/);
  /** @typedef {{ environment?: string, writes: string[] }} Job */
  /** @type {Map<string, Job>} */
  const out = new Map();
  /** @type {Job | undefined} */
  let job;
  let inPermissions = false;
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    const head = /^ {2}([\w-]+):\s*$/.exec(line);
    if (head) out.set(head[1], (job = { writes: [] }));
    if (!job) continue;
    if (/^ {4}\S/.test(line)) inPermissions = /^ {4}permissions:\s*$/.test(line);
    const env = /^ {4}environment:\s*(\S+)/.exec(line);
    if (env) job.environment = env[1];
    const scope = /^ {6}([\w-]+):\s*write\b/.exec(line);
    if (inPermissions && scope) job.writes.push(scope[1]);
  }
  return out;
}

const workflows = readdirSync('.github/workflows')
  .filter((f) => f.endsWith('.yml'))
  .map((f) => ({ file: f, jobs: jobs(readFileSync(`.github/workflows/${f}`, 'utf8')) }));

test('the jobs that publish, push or attest run in an environment, and only those do', () => {
  /** @type {Record<string, string>} */
  const found = {};
  for (const { file, jobs: js } of workflows) {
    for (const [name, job] of js) if (job.environment) found[`${file} ${name}`] = job.environment;
  }
  assert.deepEqual(found, {
    'image.yml build': 'release',
    'image.yml manifest': 'release',
    'release.yml attest': 'release',
    'release.yml publish': 'npm',
  });
});

test('every job with a write scope runs in an environment', () => {
  const bare = workflows.flatMap(({ file, jobs: js }) =>
    [...js].filter(([, j]) => j.writes.length > 0 && !j.environment).map(([n]) => `${file} ${n}`)
  );
  assert.deepEqual(bare, []);
});

test('each environment the workflows use is in infra/github, admitting main and v* tags', () => {
  const tf = readFileSync('infra/github/environments.tf', 'utf8');
  const used = new Set(
    workflows.flatMap(({ jobs: js }) => [...js.values()].map((j) => j.environment))
  );
  used.delete(undefined);
  for (const env of used) {
    const policies = [
      ...tf.matchAll(
        /resource "github_repository_environment_deployment_policy" "\w+" \{([^}]*)\}/g
      ),
    ]
      .map((m) => m[1])
      .filter((body) => body.includes(`github_repository_environment.${env}.environment`));
    assert.match(tf, new RegExp(`environment\\s+= "${env}"`), `${env} is declared`);
    assert.deepEqual(
      new Set(
        policies.map((b) => /(branch|tag)_pattern\s*=\s*"([^"]+)"/.exec(b)?.slice(1).join(' '))
      ),
      new Set(['branch main', 'tag v*']),
      env
    );
  }
});
