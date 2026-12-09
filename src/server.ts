/**
 * FreeLLMAPI plugin — backend.
 *
 * Runs inside the CloudCLI container. Holds the router URL and unified key,
 * so the key never reaches the browser, and proxies the few router routes the
 * tab needs. Only Node built-ins, so `npm install --ignore-scripts` is enough.
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeOpencodeConfig, stripJsonComments } from './opencode.js';
import { PROJECT_TOOLS, buildSystemPrompt, runTool, validateProject } from './project.js';

// ── Config ──────────────────────────────────────────────────────────────

const CONFIG_DIR = process.env.FREELLMAPI_PLUGIN_DIR
  || path.join(os.homedir(), '.config', 'cloudcli-freellmapi');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const KEY_FILE = path.join(CONFIG_DIR, 'key');
const OPENCODE_FILE = path.join(os.homedir(), '.config', 'opencode', 'opencode.jsonc');
const TIMEOUT_MS = 20_000;
const CHAT_TIMEOUT_MS = 300_000;

interface Config { url: string; key: string }

function readConfig(): Config {
  let url = process.env.FREELLMAPI_URL ?? '';
  let key = process.env.FREELLMAPI_KEY ?? '';
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) as { url?: string };
    if (saved.url) url = saved.url;
  } catch { /* not configured yet */ }
  try {
    const saved = fs.readFileSync(KEY_FILE, 'utf-8').trim();
    if (saved) key = saved;
  } catch { /* not configured yet */ }
  return { url: normalizeUrl(url), key };
}

export function normalizeUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (url.endsWith('/v1')) url = url.slice(0, -3);
  if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url;
}

function writeConfig(url: string, key: string | undefined): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ url }, null, 2) + '\n', { mode: 0o600 });
  if (key !== undefined && key !== '') fs.writeFileSync(KEY_FILE, key.trim() + '\n', { mode: 0o600 });
}

function keyHint(key: string): string {
  return key ? `${key.slice(0, 12)}…${key.slice(-4)}` : '';
}

// ── Router calls ────────────────────────────────────────────────────────

interface RouterResult { status: number; body: unknown; headers: Headers; ms: number }

async function router(cfg: Config, method: string, route: string, body?: unknown, timeout = TIMEOUT_MS): Promise<RouterResult> {
  if (!cfg.url) throw new HttpError(412, 'Router URL is not set. Open Settings.');
  const started = Date.now();
  const res = await fetch(cfg.url + route, {
    method,
    headers: {
      ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, body: parsed, headers: res.headers, ms: Date.now() - started };
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const err = (body as { error: unknown }).error;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  }
  return `Router returned HTTP ${status}`;
}

interface RouterModel {
  id: string; name?: string; owned_by?: string; available?: boolean;
  unavailable_reason?: string | null; execution_status?: string | null;
  context_window?: number; supported_parameters?: string[];
}

const MAX_TOOL_ROUNDS = 8;
const PLUGIN_VERSION = (() => {
  try { return (JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf-8')) as { version?: string }).version ?? null; } catch { return null; }
})();

interface ToolCall { id: string; type?: string; function: { name: string; arguments: string } }
interface ChatTurn { role: string; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }

function describeStep(name: string, rawArgs: string): string {
  let a: Record<string, unknown> = {};
  try { a = JSON.parse(rawArgs || '{}') as Record<string, unknown>; } catch { /* show raw name only */ }
  if (name === 'read_file') return `read ${a.path ?? '?'}`;
  if (name === 'list_dir') return `listed ${a.path ?? '.'}`;
  if (name === 'search') return `searched "${a.query ?? ''}"`;
  return name;
}

/** Router-level aliases (auto, auto:<profile>, fusion, Claude routing names), not real models. */
export function isVirtualModel(id: string): boolean {
  return id === 'auto' || id.startsWith('auto:') || id.startsWith('auto-') || id === 'fusion' || /^claude-/.test(id);
}

// ── Handlers ────────────────────────────────────────────────────────────

type Handler = (body: Record<string, unknown>, query: URLSearchParams) => Promise<unknown>;

const routes: Record<string, Handler> = {
  'GET /config': async () => {
    const cfg = readConfig();
    return { url: cfg.url, hasKey: Boolean(cfg.key), keyHint: keyHint(cfg.key), version: PLUGIN_VERSION };
  },

  'POST /config': async (body) => {
    const url = normalizeUrl(String(body.url ?? ''));
    if (!url) throw new HttpError(400, 'Enter the router URL, e.g. http://192.168.1.10:3001');
    const key = typeof body.key === 'string' ? body.key : undefined;
    const current = readConfig();
    const test: Config = { url, key: key || current.key };
    // Validate before saving: ping is public, /v1/usage needs the unified key.
    const ping = await router(test, 'GET', '/api/ping').catch((e: Error) => { throw new HttpError(502, `Cannot reach ${url}: ${e.message}`); });
    if (ping.status !== 200) throw new HttpError(502, `${url} answered HTTP ${ping.status}; is this a FreeLLMAPI router?`);
    if (test.key) {
      const auth = await router(test, 'GET', '/v1/usage');
      if (auth.status === 401 || auth.status === 403) throw new HttpError(400, 'The router rejected this key. Use the unified key from the dashboard\'s Keys page.');
    }
    writeConfig(url, key);
    return { ok: true };
  },

  'GET /status': async () => {
    const cfg = readConfig();
    const [ping, models] = await Promise.all([
      router(cfg, 'GET', '/api/ping').catch((e: Error) => ({ status: 0, body: e.message, headers: new Headers(), ms: 0 })),
      router(cfg, 'GET', '/v1/models'),
    ]);
    if (models.status !== 200) throw new HttpError(models.status, errorMessage(models.body, models.status));
    const data = ((models.body as { data?: RouterModel[] }).data ?? []);
    const real = data.filter((m) => !isVirtualModel(m.id));
    const connected = real.filter((m) => m.unavailable_reason !== 'no_key');
    const exhausted = connected.filter((m) => m.execution_status === 'exhausted' || (m.available === false && m.unavailable_reason !== 'no_key'));
    const reasons: Record<string, number> = {};
    for (const m of exhausted) {
      const r = m.execution_status === 'exhausted' ? 'rate-limited' : (m.unavailable_reason ?? 'unavailable');
      reasons[r] = (reasons[r] ?? 0) + 1;
    }
    return {
      online: ping.status === 200,
      latencyMs: ping.ms,
      catalog: real.length,
      connected: connected.length,
      ready: connected.length - exhausted.length,
      paused: exhausted.map((m) => ({ id: m.id, name: m.name ?? m.id, reason: m.execution_status === 'exhausted' ? 'rate-limited' : (m.unavailable_reason ?? 'unavailable') })),
      reasons,
      profiles: data.filter((m) => m.id.startsWith('auto:')).map((m) => m.id),
    };
  },

  'GET /usage': async () => {
    const res = await router(readConfig(), 'GET', '/v1/usage');
    if (res.status !== 200) throw new HttpError(res.status, errorMessage(res.body, res.status));
    return res.body;
  },

  'GET /models': async () => {
    const res = await router(readConfig(), 'GET', '/v1/models?available=true');
    if (res.status !== 200) throw new HttpError(res.status, errorMessage(res.body, res.status));
    const data = ((res.body as { data?: RouterModel[] }).data ?? []);
    return data
      .filter((m) => !/^claude-/.test(m.id))
      .map((m) => ({ id: m.id, name: m.name ?? m.id, tools: m.supported_parameters?.includes('tools') ?? false }));
  },

  'POST /chat': async (body) => {
    const cfg = readConfig();
    const model = String(body.model || 'auto');
    const history = (Array.isArray(body.messages) ? body.messages : []) as ChatTurn[];
    if (!history.length) throw new HttpError(400, 'Nothing to send.');

    // With a project, prepend its context and let the model explore it read-only.
    let root: string | null = null;
    let rootError: string | null = null;
    const project = body.project as { name?: string; path?: string } | null | undefined;
    if (project?.path && body.useProject !== false) {
      try { root = validateProject(project.path); } catch (e) { rootError = (e as Error).message; }
    }
    // Diagnostics only: which project a chat carried, never message content.
    try {
      fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(CONFIG_DIR, 'last-chat.json'), JSON.stringify({
        at: new Date().toISOString(), version: body.clientVersion ?? null, project: project ?? null,
        useProject: body.useProject ?? null, root, rootError, model,
      }, null, 2) + '\n', { mode: 0o600 });
    } catch { /* best effort */ }
    const messages: ChatTurn[] = root
      ? [{ role: 'system', content: buildSystemPrompt(root, project?.name || path.basename(root)) }, ...history]
      : [...history];

    const started = Date.now();
    const steps: string[] = [];
    const routes = new Set<string>();
    let tokens = 0;
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const lastRound = round === MAX_TOOL_ROUNDS;
      if (lastRound && steps.length) {
        messages.push({ role: 'user', content: 'Stop using tools now. Answer my question using what you have already found, and say if anything is still unknown.' });
      }
      const res = await router(cfg, 'POST', '/v1/chat/completions', {
        model, messages, stream: false,
        ...(root && !lastRound ? { tools: PROJECT_TOOLS, tool_choice: 'auto' } : {}),
      }, CHAT_TIMEOUT_MS);
      if (res.status !== 200) throw new HttpError(res.status, errorMessage(res.body, res.status));
      const via = res.headers.get('x-routed-via');
      if (via) routes.add(via);
      const out = res.body as { choices?: { message?: ChatTurn }[]; usage?: { total_tokens?: number } };
      tokens += out.usage?.total_tokens ?? 0;
      const msg = out.choices?.[0]?.message;
      const calls = msg?.tool_calls ?? [];
      if (!root || !calls.length || lastRound) {
        let content = msg?.content ?? '';
        if (!content.trim() && steps.length) content = `The model looked at ${steps.length} things (${steps.slice(-5).join(', ')}) but returned no answer. Try again, ask a narrower question, or pick a specific model.`;
        return { content, routedVia: [...routes].join(' → ') || null, steps, usage: { total_tokens: tokens }, ms: Date.now() - started };
      }
      messages.push({ role: 'assistant', content: msg?.content ?? null, tool_calls: calls });
      for (const call of calls) {
        const result = runTool(root, call.function.name, call.function.arguments);
        steps.push(describeStep(call.function.name, call.function.arguments));
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      }
    }
    throw new HttpError(500, 'Tool loop ended unexpectedly.');
  },

  'GET /folders': async () => {
    const roots = (process.env.FREELLMAPI_WORKSPACE || '/workspace').split(':').filter(Boolean);
    const folders: { name: string; path: string }[] = [];
    for (const root of roots) {
      try {
        for (const e of fs.readdirSync(root, { withFileTypes: true })) {
          if (e.isDirectory() && !e.name.startsWith('.')) folders.push({ name: e.name, path: path.join(root, e.name) });
        }
      } catch { /* root missing */ }
    }
    return folders.sort((a, b) => a.name.localeCompare(b.name));
  },

  'GET /clients': async () => {
    const cfg = readConfig();
    let opencode: 'missing' | 'configured' | 'other' = 'missing';
    try {
      const parsed = JSON.parse(stripJsonComments(fs.readFileSync(OPENCODE_FILE, 'utf-8'))) as { provider?: Record<string, unknown> };
      opencode = parsed.provider?.freellmapi ? 'configured' : 'other';
    } catch { /* no file */ }
    return { url: cfg.url, keyFile: KEY_FILE, opencodeFile: OPENCODE_FILE, opencode };
  },

  'POST /clients/opencode': async (body) => {
    const cfg = readConfig();
    if (!cfg.url || !cfg.key) throw new HttpError(412, 'Save the router URL and key in Settings first.');
    const model = String(body.model || 'auto');
    let existing = '';
    try { existing = fs.readFileSync(OPENCODE_FILE, 'utf-8'); } catch { /* new file */ }
    const merged = mergeOpencodeConfig(existing, { baseURL: `${cfg.url}/v1`, keyFile: KEY_FILE, model });
    fs.mkdirSync(path.dirname(OPENCODE_FILE), { recursive: true });
    if (existing) fs.copyFileSync(OPENCODE_FILE, `${OPENCODE_FILE}.bak-${Date.now()}`);
    fs.writeFileSync(OPENCODE_FILE, merged);
    return { ok: true, file: OPENCODE_FILE, backedUp: Boolean(existing) };
  },
};

// ── HTTP server ─────────────────────────────────────────────────────────

function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c: Buffer) => { raw += c; if (raw.length > 5_000_000) req.destroy(); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw) as Record<string, unknown>); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

export function createServer(): http.Server {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const handler = routes[`${req.method} ${url.pathname.replace(/\/+$/, '') || '/'}`];
    if (!handler) {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    try {
      const body = req.method === 'GET' ? {} : await readBody(req);
      res.end(JSON.stringify(await handler(body, url.searchParams)));
    } catch (err) {
      const e = err as Error & { status?: number };
      const status = e instanceof HttpError ? e.status : (e.name === 'TimeoutError' ? 504 : 502);
      res.writeHead(status >= 400 && status < 600 ? status : 502);
      res.end(JSON.stringify({ error: e.name === 'TimeoutError' ? 'The router took too long to answer.' : e.message }));
    }
  });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const addr = server.address();
    if (addr && typeof addr !== 'string') console.log(JSON.stringify({ ready: true, port: addr.port }));
  });
}
