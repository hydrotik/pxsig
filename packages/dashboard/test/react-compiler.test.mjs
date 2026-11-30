/**
 * The React Compiler compiles every component and hook in src/ (react-compiler.mjs), as the
 * shipped build does, without a build: a bail-out (an eslint-disable of a React rule, a try/catch
 * around a conditional value, …) fails here, naming the file, line and reason. Fix the cause; never
 * suppress the rule.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { SOURCES, compileFile, compiles, describe } from '../react-compiler.mjs';

/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );

test('every component and hook in src/ compiles with the React Compiler', async () => {
  const files = walk(SOURCES).filter(compiles);
  let compiled = 0;
  const bailOuts = [];
  for (const f of files) {
    const r = await compileFile(readFileSync(f, 'utf8'), f);
    compiled += r.compiled;
    bailOuts.push(...r.bailOuts);
  }
  assert.deepEqual(bailOuts.map(describe), [], 'functions the React Compiler skipped');
  // The walk found the sources: the dashboard has well over a hundred components and hooks.
  assert.ok(compiled > 100, `only ${compiled} functions compiled`);
});

test('a bail-out is reported with its file, line and reason', async () => {
  const file = path.join(SOURCES, 'Example.tsx');
  const code = [
    "import React from 'react';",
    'export function Example({ a }: { a: number }) {',
    '  React.useEffect(() => {',
    '    console.log(a);',
    '    // eslint-disable-next-line react-hooks/exhaustive-deps',
    '  }, []);',
    '  return <p>{a}</p>;',
    '}',
  ].join('\n');
  const r = await compileFile(code, file);
  assert.equal(r.compiled, 0);
  assert.equal(r.bailOuts.length, 1);
  assert.match(describe(r.bailOuts[0]), /^src\/Example\.tsx:2 \(CompileError\) .*ESLint/);
});
