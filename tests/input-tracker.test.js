'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  consumeInput,
  createInputTracker,
  markUnreliable,
  needsUnverifiedWarning,
  resetInputTracker
} = require('../src/renderer/input-tracker');

test('tracks normal command text and resets on Enter', () => {
  const tracker = createInputTracker();
  consumeInput(tracker, 'git status');
  const enter = consumeInput(tracker, '\r');
  assert.deepEqual(enter, { kind: 'enter', command: 'git status', reliable: true });
  assert.equal(tracker.line, '');
  assert.equal(tracker.reliable, true);
});

test('marks history, completion, and cursor edits as unverified', () => {
  for (const input of ['\x1b[A', '\t', '\x12']) {
    const tracker = createInputTracker();
    consumeInput(tracker, input);
    assert.equal(consumeInput(tracker, '\r').reliable, false, JSON.stringify(input));
  }
});

test('keeps shell continuations together until the complete command is available', () => {
  const commands = [
    { first: 'rm -rf ' + String.fromCharCode(92), next: '/' },
    { first: 'printf ok &&', next: ' true' },
    { first: 'echo "first', next: ' line"' },
    { first: 'echo `whoami', next: '`' },
    { first: 'echo $(whoami', next: ')' },
    { first: 'echo ${HOME', next: '}' },
    { first: 'cat <<EOF', next: 'EOF' }
  ];
  for (const { first, next } of commands) {
    const tracker = createInputTracker();
    consumeInput(tracker, first);
    assert.equal(consumeInput(tracker, '\r').kind, 'continue');
    consumeInput(tracker, next);
    const enter = consumeInput(tracker, '\r');
    assert.equal(enter.kind, 'enter');
    assert.match(enter.command, /rm -rf|printf ok|echo|EOF/);
  }
});

test('ordinary brackets do not poison the next guarded command', () => {
  const tracker = createInputTracker();
  consumeInput(tracker, 'echo [');
  assert.equal(consumeInput(tracker, '\r').kind, 'enter');
  consumeInput(tracker, 'rm -rf /');
  const next = consumeInput(tracker, '\r');
  assert.equal(next.kind, 'enter');
  assert.equal(next.command, 'rm -rf /');
});

test('interactive alternate-screen apps do not trigger shell-line warnings', () => {
  assert.equal(needsUnverifiedWarning({ reliable: false, alternateScreen: true }), false);
  assert.equal(needsUnverifiedWarning({ reliable: false, alternateScreen: false }), true);
  assert.equal(needsUnverifiedWarning({ reliable: false, alternateScreen: false, enabled: false }), false);
});

test('broadcast recipients stay unverified until their shell line resets', () => {
  const tracker = createInputTracker();
  markUnreliable(tracker);
  assert.equal(consumeInput(tracker, '\r').reliable, false);
  resetInputTracker(tracker);
  assert.equal(consumeInput(tracker, '\r').reliable, true);
});
