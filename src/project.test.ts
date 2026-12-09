import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSecretPath, resolveInside, runTool, buildSystemPrompt } from './project.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-proj-'));
fs.mkdirSync(path.join(root, 'src'));
fs.writeFileSync(path.join(root, 'README.md'), '# Demo\nhello world\n');
fs.writeFileSync(path.join(root, 'src', 'app.py'), 'def main():\n    return "needle"\n');
fs.writeFileSync(path.join(root, '.env'), 'TOKEN=abc\n');
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-out-'));
fs.writeFileSync(path.join(outside, 'x.txt'), 'outside\n');
fs.symlinkSync(outside, path.join(root, 'link'));

test('flags secret-looking files', () => {
  for (const p of ['.env', 'a/.env.local', 'id_ed25519', 'server.key', 'aws-credentials.json', '.npmrc']) assert.ok(isSecretPath(p), p);
  for (const p of ['.env.example', 'README.md', 'src/keyboard.ts', 'secretariat.md']) assert.ok(!isSecretPath(p), p);
});

test('refuses paths outside the project, including via symlink', () => {
  assert.throws(() => resolveInside(root, '../'), /outside/);
  assert.throws(() => resolveInside(root, '/etc/passwd'), /outside/);
  assert.throws(() => resolveInside(root, 'link/x.txt'), /outside/);
  assert.throws(() => resolveInside(root, '.env'), /secrets/);
});

test('tools read, list and search inside the project', () => {
  assert.match(runTool(root, 'read_file', '{"path":"src/app.py"}'), /1\tdef main/);
  assert.match(runTool(root, 'list_dir', '{"path":"."}'), /src\//);
  assert.match(runTool(root, 'search', '{"query":"needle"}'), /src\/app\.py:2/);
  assert.doesNotMatch(runTool(root, 'search', '{"query":"TOKEN"}'), /\.env/);
  assert.match(runTool(root, 'read_file', '{"path":"../../etc/passwd"}'), /^Error: .*outside/);
});

test('system prompt includes README and the file list', () => {
  const p = buildSystemPrompt(root, 'demo');
  assert.match(p, /--- README\.md ---\n# Demo/);
  assert.match(p, /src\//);
});
