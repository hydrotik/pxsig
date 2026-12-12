/**
 * docs-claims-server.test.mjs — the server's HTTP routes the public pages name, against the code:
 * the `routes` map (src/serve/routes.mjs) and the decision actions `decide` hands to
 * serve/review.mjs and serve/a11y.mjs (`action === '…'`). docs/server.md names every one; every
 * `/__pxsig/<name>` on a public page is one; and a request written `GET /__pxsig/x` or
 * `POST /__pxsig/x` uses a method the route answers (a decision is POST; `any` answers both).
 *
 *   node --test packages/pxsig/test/docs-claims-server.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routes } from '../src/serve/routes.mjs';
import { assertClean, pkg, publicDocs, read, repo } from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */

/** @type {Exception[]} */
const EXCEPTIONS = [];

/** The decision actions: every `action === '<name>'` in the two modules `decide` calls. */
function decisions() {
  const names = ['review.mjs', 'a11y.mjs'].flatMap((f) => [
    ...read(pkg, 'src', 'serve', f).matchAll(/action === '([a-z0-9-]+)'/g),
  ]);
  return new Set(names.map((m) => m[1]));
}

/** Route name → the methods it answers. */
function methods() {
  /** @type {Map<string, Set<string>>} */
  const out = new Map();
  for (const [name, r] of routes)
    out.set(name, new Set(r.methods === 'any' ? ['GET', 'POST'] : [r.methods]));
  for (const d of decisions()) out.set(d, new Set(['POST']));
  return out;
}

test('the decision actions are the ones decide documents', () => {
  assert.deepEqual(
    [...decisions()].sort(),
    [
      'a11y-accept',
      'a11y-reject',
      'a11y-unaccept',
      'a11y-unreview',
      'approve',
      'mark-reviewed',
      'reject',
      'unreview',
    ],
    'a new decision action: add it here and to docs/server.md'
  );
});

test('docs/server.md names every route and decision', () => {
  const md = read(repo, 'docs', 'server.md');
  const missing = [...methods().keys()].filter(
    (r) => !new RegExp(`/__pxsig/${r.replace('/', '\\/')}(?![\\w/-])`).test(md)
  );
  assert.deepEqual(missing, [], 'docs/server.md: a route with no `/__pxsig/<name>`');
});

/**
 * Every `/__pxsig/<name>` on `pages` that is no route, or written with a method it does not answer.
 * @param {{ file: string, md: string }[]} pages
 * @returns {Problem[]}
 */
function routeProblems(pages) {
  const known = methods();
  /** @type {Problem[]} */
  const out = [];
  for (const { file, md } of pages)
    md.split('\n').forEach((l, i) => {
      for (const m of l.matchAll(
        /(?:\b(GET|POST|PUT|DELETE|PATCH) )?\/__pxsig\/([a-z0-9][a-z0-9/-]*)/g
      )) {
        const name = m[2].replace(/[/-]+$/, '');
        const ms = known.get(name);
        const text = m[0];
        if (!ms) out.push({ file, line: i + 1, text, what: `no route "${name}"` });
        else if (m[1] && !ms.has(m[1]))
          out.push({ file, line: i + 1, text, what: `${name} answers ${[...ms].join(', ')}` });
      }
    });
  return out;
}

test('every /__pxsig/ route on a public page exists, with the method written', () => {
  assertClean(routeProblems(publicDocs()), EXCEPTIONS);
});

test('the check finds an unknown route and a wrong method', () => {
  const md = '`GET /__pxsig/approve`, `/__pxsig/nope`, `/__pxsig/<action>`, `POST /__pxsig/status`';
  assert.deepEqual(
    routeProblems([{ file: 'x.md', md }]).map((p) => p.what),
    ['approve answers POST', 'no route "nope"']
  );
});
