'use strict';

(function exposeInputTracker(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AEGIS_INPUT_TRACKER = api;
})(typeof window === 'undefined' ? globalThis : window, () => {
  function createInputTracker() {
    return { line: '', reliable: true };
  }

  function markUnreliable(tracker) {
    tracker.line = '';
    tracker.reliable = false;
  }

  function resetInputTracker(tracker) {
    tracker.line = '';
    tracker.reliable = true;
  }

  function hasIncompleteShellSyntax(command) {
    const lines = String(command).split('\n');
    const lastLine = lines[lines.length - 1].trim();
    const heredocMatches = [...String(command).matchAll(/<<-?\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/g)];
    const heredocDelimiter = heredocMatches.length
      ? heredocMatches[heredocMatches.length - 1].slice(1).find(Boolean)
      : null;
    if (heredocDelimiter && lastLine !== heredocDelimiter) return true;

    let quote = null;
    let escaped = false;
    const stack = [];
    const pairs = { ')': '(', '}': '{' };
    for (let index = 0; index < command.length; index += 1) {
      const char = command[index];
      const next = command[index + 1];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\' && quote !== "'") {
        escaped = true;
        continue;
      }
      if (quote) {
        if (char === quote) quote = null;
        continue;
      }
      if (char === "'" || char === '"' || char === '`') {
        quote = char;
        continue;
      }
      if (char === '$' && (next === '(' || next === '{')) {
        stack.push(next);
        index += 1;
      } else if (pairs[char] && stack.at(-1) === pairs[char]) {
        stack.pop();
      }
    }

    const trailingBackslashes = command.match(/\\+$/)?.[0].length || 0;
    return Boolean(
      quote ||
      stack.length ||
      trailingBackslashes % 2 === 1 ||
      /(?:\|\||&&|\|)\s*$/.test(command) ||
      /(?:^|\s)(?:do|then|else|elif)\s*$/.test(command)
    );
  }

  function consumeInput(tracker, data) {
    const input = String(data ?? '');

    if (input === '\r') {
      if (hasIncompleteShellSyntax(tracker.line)) {
        const backslash = tracker.line.match(/\\+$/)?.[0].length || 0;
        tracker.line = backslash % 2 === 1
          ? tracker.line.slice(0, -1)
          : `${tracker.line}\n`;
        return { kind: 'continue', command: tracker.line, reliable: tracker.reliable };
      }
      const result = { kind: 'enter', command: tracker.line.trim(), reliable: tracker.reliable };
      resetInputTracker(tracker);
      return result;
    }

    if (input === '\x7f') {
      if (tracker.reliable) tracker.line = tracker.line.slice(0, -1);
      return { kind: 'edit', reliable: tracker.reliable };
    }

    if (input === '\x03' || input === '\x15') {
      resetInputTracker(tracker);
      return { kind: 'reset', reliable: true };
    }

    if (input.startsWith('\x1b') || input.includes('\t') || /[\x00-\x06\x08-\x0C\x0E-\x1F]/.test(input)) {
      markUnreliable(tracker);
      return { kind: 'unknown', reliable: false };
    }

    tracker.line += input;
    return { kind: 'input', reliable: tracker.reliable };
  }

  function needsUnverifiedWarning({ reliable, alternateScreen = false, enabled = true }) {
    return enabled && !reliable && !alternateScreen;
  }

  return {
    consumeInput,
    createInputTracker,
    hasIncompleteShellSyntax,
    markUnreliable,
    needsUnverifiedWarning,
    resetInputTracker
  };
});
