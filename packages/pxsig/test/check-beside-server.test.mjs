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
 * @param {{ suite?: string | null, strict?: boolean }} [o]
 */
const S = (flags, { suite = null, strict = false } = {}) =>
  /** @type {any} */ ({ flags, suite, P: { config: strict ? { env: { strict: true } } : {} } });

test('check --full beside the server: each flag or setting it would drop refuses', () => {
  assert.equal(besideServer(S({}), {}), null);
  assert.equal(besideServer(S({ since: 'main', modes: 'dark', only: 'a' }), {}), null);
  assert.equal(besideServer(S({ 'react-sarif': 'r.sarif', 'timeout-s': '9' }), {}), null);
  assert.equal(besideServer(S({ update: true }), {}), '--update');
  assert.equal(besideServer(S({}, { suite: 'matrix' }), {}), '--suite');
  assert.equal(besideServer(S({ 'no-server': true }), {}), 'this check');
  for (const f of ['out', 'sarif', 'retries', 'concurrency', 'link-base'])
    assert.equal(besideServer(S({ [f]: 'x' }), {}), `--${f}`);
  assert.equal(besideServer(S({ 'no-a11y': true }), {}), '--no-a11y');
  assert.equal(besideServer(S({ sarif: 'a', out: 'b' }), {}), '--out, --sarif');
  // Strict env, from any of its three sources: never handed over without its check.
  assert.equal(besideServer(S({ 'strict-env': true }), {}), '--strict-env');
  assert.equal(besideServer(S({}, { strict: true }), {}), 'strict env (`env.strict`)');
  assert.equal(besideServer(S({}), { PXSIG_STRICT_ENV: '1' }), 'strict env (`PXSIG_STRICT_ENV`)');
  assert.equal(besideServer(S({}), { PXSIG_STRICT_ENV: '0' }), null);
});

test('a check pxsig started itself (the hand-off marker): its --retries is dropped, nothing else changes', () => {
  const h = { [HANDOFF_ENV]: '1' };
  assert.equal(besideServer(S({ retries: '1' }), h), null);
  assert.equal(besideServer(S({ update: true }), h), '--update');
  assert.equal(besideServer(S({ retries: '1', sarif: 'a' }), h), '--sarif');
  assert.equal(besideServer(S({}, { strict: true }), h), 'strict env (`env.strict`)');
  assert.equal(besideServer(S({ retries: '1' }), { [HANDOFF_ENV]: 'yes' }), '--retries');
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
