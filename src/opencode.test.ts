import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeOpencodeConfig, stripJsonComments } from './opencode.js';
import { normalizeUrl } from './server.js';

const target = { baseURL: 'http://router:3001/v1', keyFile: '/k', model: 'auto:coding' };

test('strips comments and trailing commas but not // inside strings', () => {
  const src = '{\n  // c\n  "a": "http://x", /* b */\n  "b": [1,2,],\n}';
  assert.deepEqual(JSON.parse(stripJsonComments(src)), { a: 'http://x', b: [1, 2] });
});

test('creates a config from nothing', () => {
  const out = JSON.parse(mergeOpencodeConfig('', target));
  assert.equal(out.model, 'freellmapi/auto:coding');
  assert.equal(out.provider.freellmapi.options.apiKey, '{file:/k}');
  assert.ok(out.provider.freellmapi.models['auto:coding']);
});

test('keeps other providers and settings', () => {
  const src = '{ "theme": "dark", "provider": { "other": { "name": "x" } } }';
  const out = JSON.parse(mergeOpencodeConfig(src, target));
  assert.equal(out.theme, 'dark');
  assert.equal(out.provider.other.name, 'x');
  assert.ok(out.provider.freellmapi);
});

test('normalizes router URLs', () => {
  assert.equal(normalizeUrl('10.0.0.5:3001/v1/'), 'http://10.0.0.5:3001');
  assert.equal(normalizeUrl('https://llm.example.com/'), 'https://llm.example.com');
});

import { isVirtualModel } from './server.js';
test('treats router aliases as virtual', () => {
  for (const id of ['auto', 'auto:coding', 'auto-route', 'fusion', 'claude-sonnet-4-5']) assert.ok(isVirtualModel(id), id);
  for (const id of ['qwen3.8-27b', 'gemini-3.8-flash', 'autocoder-7b']) assert.ok(!isVirtualModel(id), id);
});
