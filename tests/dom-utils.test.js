'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { escapeHtml } = require('../src/renderer/dom-utils');

test('escapes untrusted AI and terminal markup', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)"> & `model`'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; `model`'
  );
  assert.equal(escapeHtml(null), '');
});
