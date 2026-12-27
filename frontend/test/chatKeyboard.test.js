import assert from 'node:assert/strict';
import test from 'node:test';
import { handleChatKeyDown } from '../src/matches/chatKeyboard.js';

function createKeyEvent({ key = 'Enter', shiftKey = false } = {}) {
  const calls = { prevented: 0, submitted: 0 };
  return {
    calls,
    event: {
      key,
      shiftKey,
      preventDefault: () => { calls.prevented += 1; },
      currentTarget: { form: { requestSubmit: () => { calls.submitted += 1; } } },
    },
  };
}

test('Enter prevents a newline and submits the chat form once', () => {
  const { event, calls } = createKeyEvent();
  handleChatKeyDown(event);
  assert.deepEqual(calls, { prevented: 1, submitted: 1 });
});

test('Shift+Enter keeps the textarea newline behavior', () => {
  const { event, calls } = createKeyEvent({ shiftKey: true });
  handleChatKeyDown(event);
  assert.deepEqual(calls, { prevented: 0, submitted: 0 });
});
