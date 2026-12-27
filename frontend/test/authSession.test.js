import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldClearStoredSession } from '../src/auth/authSession.js';

test('only an unauthorized response clears a saved authentication session', () => {
  assert.equal(shouldClearStoredSession({ status: 401 }), true);
  assert.equal(shouldClearStoredSession({ status: 503 }), false);
  assert.equal(shouldClearStoredSession(new TypeError('network unavailable')), false);
});
