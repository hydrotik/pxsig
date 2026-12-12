// The sidebar dot and tooltip title for each status the server's statuses() gives a story.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stateText, statusLevel, statusTitle } from '../status-map.mjs';

const states = ['pass', 'drift', 'approved', 'flaky', 'changed', 'new', 'rejected', 'error'];

test('each state maps to its dot', () => {
  assert.deepEqual(
    Object.fromEntries([...states, 'skipped', 'other'].map((s) => [s, statusLevel({ status: s })])),
    {
      pass: 'success',
      drift: 'success',
      approved: 'success',
      flaky: 'warning',
      changed: 'warning',
      new: 'warning',
      rejected: 'error',
      error: 'error',
      skipped: 'pending',
      other: 'unknown',
    }
  );
});

test('masks that block approval make a changed dot an error', () => {
  assert.equal(statusLevel({ status: 'changed', blocked: true }), 'error');
});

test('new and blocked say why in the title; others name the state', () => {
  assert.equal(statusTitle({ status: 'new' }), 'pxsig: new, no baseline yet');
  assert.equal(
    statusTitle({ status: 'changed', blocked: true }),
    'pxsig: changed, blocked by masks, no approval passes'
  );
  assert.equal(statusTitle({ status: 'changed' }), 'pxsig: changed');
  assert.equal(statusTitle({ status: 'error', blocked: true }), 'pxsig: error');
  assert.equal(statusTitle({ status: 'rejected', blocked: true }), 'pxsig: rejected');
  assert.equal(stateText('new'), 'new, no baseline yet');
  assert.equal(stateText('changed', true), 'changed, blocked by masks, no approval passes');
});

test('left out by the last check: a neutral pending dot, and it says so', () => {
  assert.equal(statusLevel({ status: 'skipped' }), 'pending');
  assert.equal(statusTitle({ status: 'skipped' }), 'pxsig: not checked by the last check');
  assert.equal(stateText('skipped'), 'not checked by the last check');
});
