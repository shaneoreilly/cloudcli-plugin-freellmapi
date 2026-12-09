/**
 * Read-only project access for the chat: a context preamble and three tools
 * (list_dir, read_file, search) confined to the selected project folder.
 */

import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', '__pycache__', '.venv', 'venv', 'target', 'coverage', '.turbo', 'vendor']);
const CONTEXT_FILES = ['CLAUDE.md', 'AGENTS.md', 'README.md'];
const MAX_CONTEXT_FILE = 8_000;
const MAX_READ = 40_000;
const MAX_SEARCH_HITS = 60;
const MAX_SEARCH_FILES = 4_000;

/** Files that commonly hold secrets; never read or searched. */
export function isSecretPath(rel: string): boolean {
  const base = path.basename(rel).toLowerCase();
  return /^\.env(\..*)?$/.test(base) && base !== '.env.example'
    || /\.(pem|key|p12|pfx|kdbx|keystore)$/.test(base)
    || /^id_(rsa|ed25519|ecdsa|dsa)$/.test(base)
    || /(^|[-_.])(secret|secrets|credentials?)([-_.]|$)/.test(base)
    || base === '.npmrc' || base === '.netrc' || base === '.pgpass';
}

/** Resolve `rel` inside `root`, refusing anything that escapes it (including via symlinks). */
export function resolveInside(root: string, rel: string): string {
  const realRoot = fs.realpathSync(root);
  const target = path.resolve(realRoot, rel || '.');
  let real = target;
  try { real = fs.realpathSync(target); } catch { /* may not exist; checked below */ }
  const inside = (p: string) => p === realRoot || p.startsWith(realRoot + path.sep);
  if (!inside(target) || !inside(real)) throw new Error(`"${rel}" is outside the project`);
  if (isSecretPath(path.relative(realRoot, real))) throw new Error(`"${rel}" looks like a secrets file and is not readable`);
  return real;
}

export function validateProject(root: unknown): string {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('No project selected');
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) throw new Error('Project path is not a folder');
  return root;
}

function listDir(root: string, rel: string): string {
  const dir = resolveInside(root, rel);
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => !SKIP_DIRS.has(e.name))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 300)
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  return entries.length ? entries.join('\n') : '(empty)';
}

function readFile(root: string, rel: string, startLine?: number): string {
  const file = resolveInside(root, rel);
  const stat = fs.statSync(file);
  if (stat.isDirectory()) return `"${rel}" is a folder. Use list_dir.`;
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8000).includes(0)) return `"${rel}" is a binary file (${stat.size} bytes).`;
  const lines = buf.toString('utf-8').split('\n');
  const start = Math.max(1, Math.floor(startLine ?? 1));
  let out = '';
  let n = start;
  for (; n <= lines.length; n++) {
    const line = `${n}\t${lines[n - 1]}\n`;
    if (out.length + line.length > MAX_READ) break;
    out += line;
  }
  if (n <= lines.length) out += `… truncated at line ${n - 1} of ${lines.length}. Call read_file again with start_line ${n}.`;
  return out || '(empty file)';
}

function search(root: string, query: string, rel = '.'): string {
  if (!query) return 'Empty query.';
  const base = resolveInside(root, rel);
  const realRoot = fs.realpathSync(root);
  const needle = query.toLowerCase();
  const hits: string[] = [];
  let scanned = 0;
  (function walk(dir: string): void {
    if (hits.length >= MAX_SEARCH_HITS || scanned >= MAX_SEARCH_FILES) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (hits.length >= MAX_SEARCH_HITS || scanned >= MAX_SEARCH_FILES) return;
      const full = path.join(dir, e.name);
      const relPath = path.relative(realRoot, full);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full); continue; }
      if (!e.isFile() || isSecretPath(relPath)) continue;
      scanned++;
      if (relPath.toLowerCase().includes(needle)) hits.push(`${relPath} (file name)`);
      let text: string;
      try {
        const st = fs.statSync(full);
        if (st.size > 1_000_000) continue;
        const buf = fs.readFileSync(full);
        if (buf.subarray(0, 8000).includes(0)) continue;
        text = buf.toString('utf-8');
      } catch { continue; }
      const lines = text.split('\n');
      for (let i = 0; i < lines.length && hits.length < MAX_SEARCH_HITS; i++) {
        if (lines[i].toLowerCase().includes(needle)) hits.push(`${relPath}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
      }
    }
  })(base);
  if (!hits.length) return `No matches for "${query}".`;
  return hits.join('\n') + (hits.length >= MAX_SEARCH_HITS ? `\n… stopped at ${MAX_SEARCH_HITS} matches; narrow the query or path.` : '');
}

export const PROJECT_TOOLS = [
  { type: 'function', function: { name: 'list_dir', description: 'List files and folders in a project folder.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Folder relative to the project root; "." for the root.' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'read_file', description: 'Read a text file in the project. Output has line numbers.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'File path relative to the project root.' }, start_line: { type: 'integer', description: 'Line to start from (default 1).' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'search', description: 'Case-insensitive text search across project files (names and contents).', parameters: { type: 'object', properties: { query: { type: 'string' }, path: { type: 'string', description: 'Folder to search in, relative to the project root (default ".").' } }, required: ['query'] } } },
];

export function runTool(root: string, name: string, rawArgs: string): string {
  let args: Record<string, unknown> = {};
  try { args = JSON.parse(rawArgs || '{}') as Record<string, unknown>; } catch { return 'Arguments were not valid JSON.'; }
  try {
    if (name === 'list_dir') return listDir(root, String(args.path ?? '.'));
    if (name === 'read_file') return readFile(root, String(args.path ?? ''), typeof args.start_line === 'number' ? args.start_line : undefined);
    if (name === 'search') return search(root, String(args.query ?? ''), String(args.path ?? '.'));
    return `Unknown tool "${name}".`;
  } catch (e) {
    return `Error: ${(e as Error).message}`;
  }
}

export function buildSystemPrompt(root: string, name: string): string {
  const parts = [
    `You are a coding assistant working in the project "${name}" at ${root}.`,
    'You can explore it with the read-only tools list_dir, read_file and search; paths are relative to the project root.',
    'Look at the actual files before answering questions about the project, and cite file paths. Read only the files you need: a folder listing already answers questions about which files exist. You cannot edit files or run commands; when a change is needed, show it as a diff or code block.',
  ];
  try { parts.push(`\nTop level of the project:\n${listDir(root, '.')}`); } catch { /* unreadable */ }
  for (const file of CONTEXT_FILES) {
    try {
      const text = fs.readFileSync(resolveInside(root, file), 'utf-8');
      parts.push(`\n--- ${file} ---\n${text.length > MAX_CONTEXT_FILE ? text.slice(0, MAX_CONTEXT_FILE) + '\n… (truncated; use read_file for the rest)' : text}`);
    } catch { /* not present */ }
  }
  return parts.join('\n');
}
