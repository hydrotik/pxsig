// screens-retake.mjs: `screens-check --update --kind environment` re-takes only entries that pass
// with a baseline from another environment, for a person at a terminal, and logs them as
// `pxsig check --update --kind environment` does.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { openProject } from '../packages/pxsig/src/lib/workspace.mjs';
import { personProblem, retake, retakeable, retakeFlags } from './lib/screens-retake.mjs';
import { dockerArgs } from './screens-container.mjs';

/** @import { CheckRow } from '../packages/pxsig/src/types.js' */

const row = (/** @type {Partial<CheckRow> & { id: string }} */ r) =>
  /** @type {CheckRow} */ ({ pass: true, envMatch: 'mismatch', ...r });

test('--update takes --kind environment only, and not with --update-locks', () => {
  assert.deepEqual(retakeFlags(['--only', 'shell.top-bar']), { update: false, problem: null });
  assert.deepEqual(retakeFlags(['--update', '--kind', 'environment']), {
    update: true,
    problem: null,
  });
  assert.match(String(retakeFlags(['--update']).problem), /--kind environment/);
  assert.match(String(retakeFlags(['--update', '--kind', 'visual']).problem), /--kind environment/);
  assert.match(String(retakeFlags(['--kind', 'environment']).problem), /goes with --update/);
  assert.match(
    String(retakeFlags(['--update', '--kind', 'environment', '--update-locks']).problem),
    /separate runs/
  );
});

test('only a person at a terminal: piped, no TTY, CI or an assistant is refused', () => {
  assert.equal(personProblem({ e: {}, stdin: true, stdout: true }), null);
  assert.match(String(personProblem({ e: {}, stdin: false, stdout: true })), /not a terminal/);
  assert.match(String(personProblem({ e: {}, stdin: true, stdout: false })), /piped/);
  assert.match(String(personProblem({ e: { CI: 'true' }, stdin: true, stdout: true })), /in CI/);
  assert.match(
    String(personProblem({ e: { CLAUDECODE: '1' }, stdin: true, stdout: true })),
    /refused under/
  );
});

test("the container gets the terminal's input only for --update", () => {
  const base = { image: 'i', repo: '/r', user: null, args: [] };
  assert.ok(!dockerArgs(base).includes('-t'));
  // A terminal for the output alone (the steps' spinners) takes no input.
  assert.ok(!dockerArgs({ ...base, tty: true }).includes('-i'));
  const a = dockerArgs({ ...base, input: true, gitHead: 'abc1234' });
  assert.deepEqual(a.slice(a.indexOf('-i'), a.indexOf('-i') + 2), ['-i', '-t']);
  assert.ok(a.includes('PXSIG_SCREENS_GIT_HEAD=abc1234'));
  assert.ok(!dockerArgs(base).some((x) => x.startsWith('PXSIG_SCREENS_GIT_HEAD')));
});

test('re-taken: passing rows with a baseline from another or no recorded environment', () => {
  const { take, kept, refused } = retakeable([
    row({ id: 'a@dark' }),
    row({ id: 'b@dark', envMatch: 'unknown' }),
    row({ id: 'same@dark', envMatch: 'same' }),
    row({ id: 'compatible@dark', envMatch: 'compatible' }),
    row({ id: 'skipped@dark', skipped: true }),
    row({ id: 'fails@dark', pass: false }),
    row({ id: 'new@dark', new: true }),
    row({ id: 'error@dark', error: 'timeout' }),
    row({
      id: 'masks@dark',
      masksChanged: /** @type {CheckRow['masksChanged']} */ (/** @type {unknown} */ ({})),
    }),
    row({
      id: 'blocked@dark',
      masksBlocked: {},
    }),
  ]);
  assert.deepEqual(take, ['a@dark', 'b@dark']);
  assert.deepEqual(kept, ['same@dark', 'compatible@dark']);
  assert.deepEqual(refused, [
    { id: 'fails@dark', why: 'fails the gate' },
    { id: 'new@dark', why: 'new: no baseline to re-take' },
    { id: 'error@dark', why: 'did not render or could not be compared' },
    { id: 'masks@dark', why: 'its masks changed' },
    { id: 'blocked@dark', why: 'its masks are blocked' },
  ]);
});

/** A project with one entry and its baseline, in a temporary folder. */
function store() {
  const dir = mkdtempSync(join(tmpdir(), 'screens-retake-'));
  writeFileSync(
    join(dir, 'pxsig.config.json'),
    JSON.stringify({ version: 1, name: 'retake-test', modes: { dark: { colorScheme: 'dark' } } })
  );
  const P = openProject({ cwd: dir });
  const id = 'shell--top-bar-2@dark';
  const sig = `.pxsig/baselines/shell/${id}.psig`;
  mkdirSync(join(dir, '.pxsig', 'baselines', 'shell'), { recursive: true });
  writeFileSync(join(dir, sig), 'old baseline');
  mkdirSync(P.store.latest, { recursive: true });
  writeFileSync(join(P.store.latest, `${id}.png`), 'render');
  const entries = [{ id, story: 'shell--top-bar-2', mode: 'dark', sig, browser: 'chromium' }];
  return { dir, P, id, sig, entries: /** @type {any[]} */ (entries) };
}

const current = /** @type {any} */ ({ chromium: { id: 'env-now', browser: { name: 'chromium' } } });

test('a run that failed anywhere writes nothing and asks nothing', async () => {
  const { P, id, entries } = store();
  let asked = 0;
  let ran = 0;
  const code = await retake({
    P,
    run: { path: 'run.json' },
    entries,
    rows: [row({ id })],
    current,
    failures: ['other@dark changed'],
    log: () => {},
    prompt: async () => (asked++, ''),
    engine: () => (ran++, ''),
  });
  assert.equal(code, 1);
  assert.equal(asked + ran, 0);
  assert.ok(!existsSync(P.store.approvals));
});

test('a wrong phrase writes nothing', async () => {
  const { P, id, entries } = store();
  let ran = 0;
  const code = await retake({
    P,
    run: { path: 'run.json' },
    entries,
    rows: [row({ id })],
    current,
    failures: [],
    log: () => {},
    prompt: async () => 'yes',
    engine: () => (ran++, ''),
  });
  assert.equal(code, 1);
  assert.equal(ran, 0);
  assert.ok(!existsSync(P.store.approvals));
});

test('confirmed: the baseline is written from the render and logged as an environment re-take', async () => {
  const { dir, P, id, sig, entries } = store();
  const sha = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');
  /** @type {string[][]} */
  const calls = [];
  const code = await retake({
    P,
    run: { path: 'run.json' },
    entries,
    rows: [row({ id }), row({ id: 'same@dark', envMatch: 'same' })],
    current,
    failures: [],
    log: () => {},
    prompt: async (q) => {
      assert.match(q, /Type "UPDATE 1 BASELINES"/);
      return 'UPDATE 1 BASELINES';
    },
    engine: (args) => {
      calls.push(args);
      // What the engine's `baseline` does: the render becomes the baseline, in its environment.
      const only = JSON.parse(readFileSync(args[args.indexOf('--only') + 1].slice(1), 'utf8'));
      assert.deepEqual(only, [id]);
      const env = JSON.parse(readFileSync(args[args.indexOf('--env') + 1].slice(1), 'utf8'));
      assert.equal(env.byId[id], 'env-now');
      cpSync(join(P.store.latest, `${id}.png`), join(dir, sig));
      return JSON.stringify({
        summary: { stories: 1, failed: 0, elapsedMs: 1 },
        errors: [],
        failedIds: [],
      });
    },
  });
  assert.equal(code, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'baseline');
  assert.equal(readFileSync(join(dir, sig), 'utf8'), 'render');
  const lines = readFileSync(P.store.approvals, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  const [l] = lines;
  assert.equal(l.id, id);
  assert.equal(l.via, 'screens-update');
  assert.equal(l.kind, 'environment');
  // It passed the gate: the line keeps the replaced baseline's review (integrity/unreviewed.mjs).
  assert.equal(l.passed, true);
  assert.match(l.batch, /-screens-update$/);
  assert.match(l.ref, /^d_/);
  assert.equal(l.before, sha('old baseline'));
  assert.equal(l.after, sha('render'));
  // The old baseline is kept for `approve undo`.
  assert.equal(readFileSync(join(P.store.history, l.batch, `${id}.psig`), 'utf8'), 'old baseline');
});
