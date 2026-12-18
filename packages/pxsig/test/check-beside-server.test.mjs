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
import { besideServer, gateValue } from '../src/check/via-server.mjs';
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
  // A suite's check goes to the server's queue too (its report is check-<suite>.json).
  assert.deepEqual(besideServer(S({}, { suite: 'matrix' }), {}), {
    refused: null,
    fix: '',
    notes: [],
  });
  assert.equal(besideServer(S({ 'no-server': true }), {}).refused, 'this check');
  assert.equal(
    besideServer(S({ 'no-server': true }, { suite: 'matrix' }), {}).refused,
    'this check'
  );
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
  // PXSIG_TEXT=off turns text capture off here (as --no-text, which refuses): said, not dropped.
  assert.deepEqual(besideServer(S({}), { PXSIG_TEXT: 'off' }).notes, [
    'not applied beside the server: PXSIG_TEXT (the server renders with the configuration it started with)',
  ]);
  // A PXSIG_TEXT that turns nothing off: no note.
  assert.deepEqual(besideServer(S({}), { PXSIG_TEXT: 'on' }).notes, []);
  // PXSIG_PLAYWRIGHT: the server loads the Playwright it started with.
  assert.deepEqual(besideServer(S({}), { PXSIG_PLAYWRIGHT: '/opt/pw' }).notes, [
    'not applied beside the server: PXSIG_PLAYWRIGHT (the server renders with the configuration it started with)',
  ]);
  // React off here: the server counts renders as its own configuration says, and turns off only
  // a comparison's compiler analysis: a note, never a refusal.
  const react = (/** @type {string} */ why, /** @type {boolean} */ compared) => [
    `not applied beside the server: React off (${why}): render counting follows the server's configuration${compared ? "; only this comparison's compiler analysis is turned off" : ''}`,
  ];
  for (const [flags, env, why] of /** @type {const} */ ([
    [{ 'no-react': true }, {}, '--no-react'],
    [{}, { PXSIG_REACT: 'off' }, 'PXSIG_REACT=off'],
  ])) {
    const r = besideServer(S(flags), env);
    assert.deepEqual([r.refused, r.notes], [null, react(why, false)], why);
    for (const cmp of [{ since: 'main' }, { changed: 'a.tsx' }]) {
      const c = besideServer(S({ ...flags, ...cmp }), env);
      assert.deepEqual(
        [c.refused, c.notes],
        [null, react(why, true)],
        `${why} ${JSON.stringify(cmp)}`
      );
    }
  }
  // `react: false` in the config is the server's too: nothing to say.
  assert.deepEqual(besideServer({ ...S({}), P: { config: { react: false } } }, {}).notes, []);
});

test('beside the server, the gate variables refuse: the server engine gates with its own environment', () => {
  assert.deepEqual(refusal(besideServer(S({}), { PXSIG_THRESHOLD: '40' })), [
    'PXSIG_THRESHOLD',
    'Unset PXSIG_THRESHOLD',
  ]);
  assert.deepEqual(
    refusal(
      besideServer(S({}), {
        PXSIG_THRESHOLD: '40',
        PXSIG_MIN_SSIM: '0.98',
        PXSIG_MAX_CHANGED_PCT: '1.5',
        PXSIG_MAX_EDGE_PCT: '2',
        PXSIG_MIN_CELLS: '3',
      })
    ),
    [
      'PXSIG_THRESHOLD, PXSIG_MIN_SSIM, PXSIG_MAX_CHANGED_PCT, PXSIG_MAX_EDGE_PCT, PXSIG_MIN_CELLS',
      'Unset PXSIG_THRESHOLD, PXSIG_MIN_SSIM, PXSIG_MAX_CHANGED_PCT, PXSIG_MAX_EDGE_PCT, PXSIG_MIN_CELLS',
    ]
  );
  // A value the engine ignores (empty, not a number, a fraction of cells) changes nothing.
  assert.equal(
    besideServer(S({}), { PXSIG_THRESHOLD: '', PXSIG_MIN_SSIM: 'high', PXSIG_MIN_CELLS: '2.5' })
      .refused,
    null
  );
});

test('a check pxsig started itself (the hand-off marker): its --retries is dropped, strict env from the config or the environment and the gate variables are notes; everything else refuses as without it', () => {
  const h = { [HANDOFF_ENV]: '1' };
  assert.deepEqual(besideServer(S({ retries: '1' }), h), { refused: null, fix: '', notes: [] });
  const noted = (/** @type {string} */ what) => [
    `env: ${what} is not applied beside the server: the baselines' environments are not compared before rendering`,
  ];
  const cfg = besideServer(S({ retries: '1' }, { strict: true }), h);
  assert.deepEqual([cfg.refused, cfg.notes], [null, noted('strict env (`env.strict`)')]);
  const env = besideServer(S({ retries: '1' }), { ...h, PXSIG_STRICT_ENV: '1' });
  assert.deepEqual([env.refused, env.notes], [null, noted('strict env (`PXSIG_STRICT_ENV`)')]);
  // A gate variable: a note.
  assert.deepEqual(besideServer(S({ retries: '1' }), { ...h, PXSIG_MIN_SSIM: '0.9' }), {
    refused: null,
    fix: '',
    notes: [
      "not applied beside the server: PXSIG_MIN_SSIM (the server's engine gates with the environment it started with)",
    ],
  });
  // Everything else refuses as without the marker.
  assert.equal(besideServer(S({ 'strict-env': true }), h).refused, '--strict-env');
  assert.equal(besideServer(S({ update: true }), h).refused, '--update');
  assert.equal(besideServer(S({}, { suite: 'matrix' }), h).refused, null);
  assert.equal(besideServer(S({ 'no-server': true }), h).refused, 'this check');
  assert.equal(besideServer(S({ retries: '1', sarif: 'a' }), h).refused, '--sarif');
  for (const f of 'out concurrency link-base storybook-url grid settle-ms browser'.split(' '))
    assert.equal(besideServer(S({ [f]: 'x' }), h).refused, `--${f}`);
  // Only "1" is the marker.
  assert.equal(besideServer(S({ retries: '1' }), { [HANDOFF_ENV]: 'yes' }).refused, '--retries');
});

test('a gate variable counts exactly when the engine takes it (Rust f64 / usize parse after str::trim)', () => {
  // What `v.trim().parse::<f64>()` gives, from a Rust probe: taken (true) or ignored (false).
  /** @type {[string, boolean][]} */
  const float = [
    ['40', true],
    [' 40 ', true],
    ['inf', true],
    ['-inf', true],
    ['Infinity', true],
    ['INFINITY', true],
    ['NaN', true],
    ['+nan', true],
    ['1e400', true],
    ['1.', true],
    ['.5', true],
    ['+.5e-3', true],
    ['1e+5', true],
    ['\u0085' + '40', true],
    ['\u3000' + '40\u00a0', true],
    ['0x10', false],
    ['0b11', false],
    ['.', false],
    ['1e', false],
    ['1_0', false],
    ['infinit', false],
    ['\ufeff40', false],
    ['', false],
    ['  ', false],
  ];
  for (const [v, ok] of float) assert.equal(gateValue('PXSIG_THRESHOLD', v), ok, JSON.stringify(v));
  // `parse::<usize>()` on a 64-bit build.
  /** @type {[string, boolean][]} */
  const cells = [
    ['3', true],
    ['+3', true],
    [' 3', true],
    ['18446744073709551615', true],
    ['18446744073709551616', false],
    ['-0', false],
    ['2.5', false],
    ['\ufeff3', false],
  ];
  for (const [v, ok] of cells) assert.equal(gateValue('PXSIG_MIN_CELLS', v), ok, JSON.stringify(v));
  assert.equal(besideServer(S({}), { PXSIG_THRESHOLD: 'inf' }).refused, 'PXSIG_THRESHOLD');
  assert.equal(besideServer(S({}), { PXSIG_MIN_SSIM: 'NaN' }).refused, 'PXSIG_MIN_SSIM');
  assert.equal(
    besideServer(S({}), {
      PXSIG_THRESHOLD: '0x10',
      PXSIG_MIN_SSIM: '\ufeff0.9',
      PXSIG_MIN_CELLS: '18446744073709551616',
    }).refused,
    null
  );
});

test('beside the server, every refusal is named at once, each with what to do', () => {
  assert.deepEqual(
    refusal(besideServer(S({ sarif: 'a', out: 'b' }, { strict: true }), { PXSIG_THRESHOLD: '40' })),
    [
      '--out, --sarif, PXSIG_THRESHOLD, strict env (`env.strict`)',
      'Run without --out, --sarif; unset PXSIG_THRESHOLD; unset env.strict',
    ]
  );
  // --update and --no-server are named alone, as before: no flag fix helps them.
  for (const [flags, suite, what] of /** @type {const} */ ([
    [{ update: true }, null, '--update'],
    [{ update: true }, 'matrix', '--update'],
    [{ 'no-server': true }, null, 'this check'],
  ]))
    assert.deepEqual(
      refusal(
        besideServer(S({ ...flags, sarif: 'a', 'strict-env': true }, { suite }), {
          PXSIG_THRESHOLD: '40',
        })
      ),
      [what, 'Approve in the dashboard']
    );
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
  // A second mode of one story: the story is posted as a story (the server expands it to every mode).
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
