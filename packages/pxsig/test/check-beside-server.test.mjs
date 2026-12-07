/**
 * check-beside-server.test.mjs — a check handed to the pxsig server that holds the store: what
 * `pxsig check --full` refuses rather than drop (check/via-server.mjs `besideServer`), and what the
 * quick check posts (tools/act.mjs): story ids as `stories`, so every mode of them is checked, and
 * `via` `cli` from the CLI, `mcp` from an MCP call. In process, against a stand-in server.
 *
 *   node --test packages/pxsig/test/check-beside-server.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { besideServer } from '../src/check/via-server.mjs';
import { HANDOFF_ENV } from '../src/lib/lock.mjs';
import { splitNames } from '../src/tools/act.mjs';
import { tools } from '../src/tools/index.mjs';
import { cliContext } from '../src/cli/context.mjs';
import { workspaceId } from '../src/lib/workspace/peers.mjs';
import { fixture } from './fixture.mjs';

/**
 * @param {Record<string, unknown>} flags
 * @param {{ suite?: string | null, strict?: boolean, envGate?: string }} [o]
 */
const S = (flags, { suite = null, strict = false, envGate = 'enforce' } = {}) =>
  /** @type {any} */ ({
    flags,
    suite,
    P: { config: strict ? { env: { strict: true } } : {} },
    enf: { gates: { env: envGate } },
  });
/** What is refused, and what to do instead. */
const refusal = (/** @type {ReturnType<typeof besideServer>} */ r) => [r.refused, r.fix];

test('check --full beside the server: each flag or setting it would drop refuses', () => {
  assert.deepEqual(besideServer(S({}), {}), { refused: null, fix: '', notes: [] });
  for (const flags of [
    { since: 'main', modes: 'dark', only: 'a' },
    { 'react-sarif': 'r.sarif', 'timeout-s': '9', 'no-react': true },
  ])
    assert.equal(besideServer(S(flags), {}).refused, null, JSON.stringify(flags));
  assert.deepEqual(refusal(besideServer(S({ update: true }), {})), [
    '--update',
    'Approve in the dashboard',
  ]);
  assert.equal(besideServer(S({}, { suite: 'matrix' }), {}).refused, '--suite');
  assert.equal(besideServer(S({ 'no-server': true }), {}).refused, 'this check');
  // From storybook-url on: the configuration every command takes as flags (flagLayer).
  for (const f of 'out sarif retries concurrency link-base storybook-url storybook-static storybook-config grid min-cell-px settle-ms browser'.split(
    ' '
  ))
    assert.deepEqual(refusal(besideServer(S({ [f]: 'x' }), {})), [`--${f}`, 'Run without it']);
  for (const f of ['no-a11y', 'no-text'])
    assert.equal(besideServer(S({ [f]: true }), {}).refused, `--${f}`);
  assert.deepEqual(refusal(besideServer(S({ sarif: 'a', out: 'b' }), {})), [
    '--out, --sarif',
    'Run without them',
  ]);
  // Strict env, from any of its three sources: never handed over without its check.
  assert.deepEqual(refusal(besideServer(S({ 'strict-env': true }), {})), [
    '--strict-env',
    'Run without it',
  ]);
  assert.deepEqual(refusal(besideServer(S({}, { strict: true }), {})), [
    'strict env (`env.strict`)',
    'Unset env.strict',
  ]);
  assert.deepEqual(refusal(besideServer(S({}), { PXSIG_STRICT_ENV: '1' })), [
    'strict env (`PXSIG_STRICT_ENV`)',
    'Unset PXSIG_STRICT_ENV',
  ]);
  assert.equal(besideServer(S({}), { PXSIG_STRICT_ENV: '0' }).refused, null);
});

test('beside the server, what is not applied is said: strict env on warn, configuration from the environment', () => {
  // With the env gate on warn, strict env is a warning here too: a note, not a refusal.
  const warn = besideServer(S({ 'strict-env': true }, { envGate: 'warn' }), {});
  assert.equal(warn.refused, null);
  assert.deepEqual(warn.notes, [
    "env (warn mode): --strict-env is not applied beside the server: the baselines' environments are not compared before rendering",
  ]);
  const env = besideServer(S({}), { PXSIG_BROWSER_WS: 'ws://x', PXSIG_GRID: '32' });
  assert.equal(env.refused, null);
  assert.deepEqual(env.notes, [
    'not applied beside the server: PXSIG_GRID, PXSIG_BROWSER_WS (the server renders with the configuration it started with)',
  ]);
});

test('a check pxsig started itself (the hand-off marker): its --retries is dropped, strict env from the config or the environment is a note, nothing else changes', () => {
  const h = { [HANDOFF_ENV]: '1' };
  assert.deepEqual(besideServer(S({ retries: '1' }), h), { refused: null, fix: '', notes: [] });
  const noted = (/** @type {string} */ what) => [
    `env: ${what} is not applied beside the server: the baselines' environments are not compared before rendering`,
  ];
  const cfg = besideServer(S({ retries: '1' }, { strict: true }), h);
  assert.deepEqual([cfg.refused, cfg.notes], [null, noted('strict env (`env.strict`)')]);
  const env = besideServer(S({ retries: '1' }), { ...h, PXSIG_STRICT_ENV: '1' });
  assert.deepEqual([env.refused, env.notes], [null, noted('strict env (`PXSIG_STRICT_ENV`)')]);
  // Everything else refuses as without the marker.
  assert.equal(besideServer(S({ 'strict-env': true }), h).refused, '--strict-env');
  assert.equal(besideServer(S({ update: true }), h).refused, '--update');
  assert.equal(besideServer(S({}, { suite: 'matrix' }), h).refused, '--suite');
  assert.equal(besideServer(S({ 'no-server': true }), h).refused, 'this check');
  assert.equal(besideServer(S({ retries: '1', sarif: 'a' }), h).refused, '--sarif');
  for (const f of 'out concurrency link-base storybook-url grid settle-ms browser'.split(' '))
    assert.equal(besideServer(S({ [f]: 'x' }), h).refused, `--${f}`);
  // Only "1" is the marker.
  assert.equal(besideServer(S({ retries: '1' }), { [HANDOFF_ENV]: 'yes' }).refused, '--retries');
});

test('the quick check sends a story id as a story and an entry id of another mode as an id', () => {
  const entries = [
    { id: 'button--primary', story: 'button--primary' },
    { id: 'button--primary@dark', story: 'button--primary' },
    { id: 'legacy--x' },
  ];
  assert.deepEqual(
    splitNames(entries, ['button--primary', 'button--primary@dark', 'legacy--x', 'new--one']),
    { ids: ['button--primary@dark'], stories: ['button--primary', 'legacy--x', 'new--one'] }
  );
});

test('the quick check through the server: via cli from the CLI, mcp from MCP', async (t) => {
  const f = fixture({ withSigs: false, t });
  // A second mode of one story: checking the story by name must queue both.
  const story = 'components-alpha--default';
  const manifest = join(f.px, 'manifest.json');
  const m = JSON.parse(readFileSync(manifest, 'utf8'));
  m.stories.push({ ...m.stories[0], id: `${story}@light`, mode: 'light' });
  writeFileSync(manifest, JSON.stringify(m));
  /** @type {Record<string, any>[]} */
  const posted = [];
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/__pxsig/check') {
        posted.push(JSON.parse(body));
        return res.end(JSON.stringify({ queued: [] }));
      }
      res.end(JSON.stringify({ running: false, queued: 0, workspaceId: workspaceId(f.repo) }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => srv.close());
  const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  const saved = { ...process.env };
  const cwd = process.cwd();
  Object.assign(process.env, f.env, {
    PXSIG_URL: `http://127.0.0.1:${addr.port}`,
    PXSIG_WORKSPACE: '',
  });
  process.chdir(f.repo);
  t.after(() => {
    process.chdir(cwd);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });

  const cli = cliContext(
    /** @type {any} */ ({ flags: {}, positional: [], rest: [], project: 'fixture' })
  );
  await cli.run('check', { ids: [story, f.ids.changed] });
  const mcp = /** @type {{ run: (a: object) => Promise<unknown> }} */ (
    tools.find((x) => x.name === 'pxsig_check')
  );
  await mcp.run({ project: 'fixture', ids: [`${story}@light`] });

  assert.equal(posted.length, 2);
  assert.equal(posted[0].via, 'cli');
  assert.deepEqual(posted[0].ids, []);
  assert.deepEqual(posted[0].stories, [story, f.ids.changed]);
  assert.equal(posted[1].via, 'mcp');
  assert.deepEqual(posted[1].ids, [`${story}@light`]);
  assert.deepEqual(posted[1].stories, []);
});
