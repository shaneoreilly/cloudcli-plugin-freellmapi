/**
 * FreeLLMAPI plugin — tab UI.
 * A control panel for the router: Status, Usage, Client setup and Settings,
 * switched by a VS Code-style icon bar. Chatting happens in CloudCLI's own
 * chat by picking a FreeLLMAPI model there; this tab does not duplicate it.
 */

import type { PluginAPI } from './types.js';

type PanelId = 'status' | 'usage' | 'setup' | 'settings';
interface ConfigInfo { url: string; hasKey: boolean; keyHint: string; version?: string | null }
interface StatusInfo {
  online: boolean; latencyMs: number; catalog: number; connected: number; ready: number;
  paused: { id: string; name: string; reason: string }[]; reasons: Record<string, number>; profiles: string[];
}
interface UsageInfo {
  month: string; resetsAt: string; requests: number; tokens: number;
  byPlatform: { platform: string; requests: number; tokens: number }[];
  byKey: { platform: string; label: string; requests: number; tokens: number; requestCap: number | null; tokenCap: number | null }[];
}
interface ModelInfo { id: string; name: string; tools: boolean }
interface ClientsInfo { url: string; keyFile: string; opencodeFile: string; opencode: 'missing' | 'configured' | 'other' }

const ICONS: Record<PanelId, string> = {
  status: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  usage: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  setup: '<path d="M4 17l6-6-6-6M12 19h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const TITLES: Record<PanelId, string> = { status: 'Status', usage: 'Usage', setup: 'Client setup', settings: 'Settings' };

const CSS = `
.fl{--b:hsl(var(--border,0 0% 85%));--fg:hsl(var(--foreground,0 0% 10%));--mu:hsl(var(--muted-foreground,0 0% 45%));
--cd:hsl(var(--card,0 0% 100%));--bg:hsl(var(--background,0 0% 98%));--ac:hsl(var(--primary,15 58% 43%));--hov:hsl(var(--accent,0 0% 92%));
--ok:#2f9e5b;--warn:#c98a12;--bad:hsl(var(--destructive,4 59% 44%));
display:flex;height:100%;min-height:0;background:var(--bg);color:var(--fg);font:14px/1.5 Geist,ui-sans-serif,system-ui,sans-serif}
.fl *{box-sizing:border-box}
.fl button{font:inherit;color:inherit;cursor:pointer}
.fl-main{flex:1;display:flex;flex-direction:column;min-width:0}
.fl-head{display:flex;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--b)}
.fl-head strong{font-size:14px}
.fl-head span{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--mu)}
.fl-update{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 16px;font-size:13px;background:var(--hov);border-bottom:1px solid var(--b)}
.fl select,.fl input{font:inherit;color:var(--fg);background:var(--cd);border:1px solid var(--b);border-radius:8px;padding:6px 8px}
.fl-btn{border:1px solid var(--b);background:var(--cd);border-radius:8px;padding:6px 12px;align-self:flex-start}
.fl-btn:hover{background:var(--hov)}
.fl-btn.primary{background:var(--ac);border-color:var(--ac);color:#fff}
.fl-btn:disabled{opacity:.5;cursor:default}
.fl-pane{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:12px;max-width:760px;width:100%}
.fl-bar{width:46px;border-right:1px solid var(--b);display:flex;flex-direction:column;align-items:center;padding-top:6px;gap:2px}
.fl-ico{width:38px;height:38px;border:0;background:none;border-radius:8px;display:grid;place-items:center;color:var(--mu);position:relative}
.fl-ico:hover{color:var(--fg);background:var(--hov)}
.fl-ico.on{color:var(--fg)}
.fl-ico.on::before{content:"";position:absolute;left:-4px;top:8px;bottom:8px;width:2px;background:var(--ac);border-radius:2px}
.fl-ico svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.fl-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.fl-stat{border:1px solid var(--b);border-radius:10px;padding:8px 10px;background:var(--cd)}
.fl-stat b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.fl-stat span{font-size:12px;color:var(--mu)}
.fl-row{display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:4px 0;border-bottom:1px dashed var(--b)}
.fl-row span:first-child{overflow-wrap:anywhere}
.fl-row span:last-child{color:var(--mu);font-variant-numeric:tabular-nums;white-space:nowrap}
.fl-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.fl-bars{display:flex;flex-direction:column;gap:6px}
.fl-barrow{font-size:12.5px}
.fl-barrow div{height:6px;border-radius:3px;background:var(--hov);margin-top:3px;overflow:hidden}
.fl-barrow i{display:block;height:100%;background:var(--ac)}
.fl-note{font-size:12.5px;color:var(--mu);margin:0}
.fl-field{display:flex;flex-direction:column;gap:4px;font-size:13px;max-width:420px}
.fl-snip-h{display:flex;align-items:center;justify-content:space-between;gap:8px}
.fl-snip pre{background:var(--cd);border:1px solid var(--b);border-radius:8px;padding:8px;font:12px/1.45 'Geist Mono',ui-monospace,monospace;overflow:auto;margin:4px 0 0;white-space:pre}
.fl-snip-h button{font-size:11px;padding:2px 8px;flex:none;align-self:center}
.fl h4{margin:4px 0 0;font-size:13px}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v; else node.setAttribute(k, v);
  }
  for (const kid of kids) node.append(kid);
  return node;
}

function fmt(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  try { const j = JSON.parse(msg) as { error?: string }; if (j.error) return j.error; } catch { /* plain */ }
  return msg;
}

const VERSION = '0.3.0';
const PREF_KEY = 'freellmapi-plugin';
interface Prefs { panel: PanelId; model: string }
function loadPrefs(): Prefs {
  try { return { panel: 'status', model: 'auto', ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') }; } catch { return { panel: 'status', model: 'auto' }; }
}
function savePrefs(p: Prefs): void {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const cleanups = new WeakMap<HTMLElement, () => void>();

export function mount(container: HTMLElement, api: PluginAPI): void {
  const prefs = loadPrefs();
  if (!(prefs.panel in ICONS)) prefs.panel = 'status';
  let config: ConfigInfo = { url: '', hasKey: false, keyHint: '' };
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => (await api.rpc(method, path, body)) as T;

  // ── Layout: icon bar | panel ──
  const title = el('span');
  const pane = el('div', { class: 'fl-pane' });
  const main = el('section', { class: 'fl-main' }, el('div', { class: 'fl-head' }, el('strong', {}, 'FreeLLMAPI'), title), pane);
  const bar = el('nav', { class: 'fl-bar', 'aria-label': 'FreeLLMAPI panels' });
  const icoButtons = {} as Record<PanelId, HTMLButtonElement>;
  for (const id of Object.keys(ICONS) as PanelId[]) {
    const b = el('button', { class: 'fl-ico', type: 'button', title: TITLES[id], 'aria-label': TITLES[id] });
    b.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`;
    b.addEventListener('click', () => openPanel(id));
    icoButtons[id] = b;
    if (id === 'settings') bar.append(el('div', { style: 'flex:1' }));
    bar.append(b);
  }
  const root = el('div', { class: 'fl' }, el('style', {}, CSS), bar, main);
  container.replaceChildren(root);

  function openPanel(id: PanelId): void {
    prefs.panel = id; savePrefs(prefs);
    for (const [k, b] of Object.entries(icoButtons)) b.classList.toggle('on', k === id);
    void renderPanel();
  }

  function button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = el('button', { class: `fl-btn${primary ? ' primary' : ''}`, type: 'button' }, label);
    b.addEventListener('click', onClick);
    return b;
  }

  function snippet(heading: string, code: string): HTMLElement {
    const copy = el('button', { class: 'fl-btn', type: 'button' }, 'Copy');
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(code).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1200); });
    });
    return el('div', { class: 'fl-snip' }, el('div', { class: 'fl-snip-h' }, el('h4', {}, heading), copy), el('pre', {}, code));
  }

  let renderSeq = 0;
  async function renderPanel(): Promise<void> {
    const id = prefs.panel;
    const seq = ++renderSeq;
    title.textContent = `· ${TITLES[id]}`;
    if (id !== 'settings' && !(config.url && config.hasKey)) {
      pane.replaceChildren(el('p', { class: 'fl-note' }, 'Not connected yet.'), button('Open Settings', () => openPanel('settings'), true));
      return;
    }
    if (id !== 'settings') pane.replaceChildren(el('p', { class: 'fl-note' }, 'Loading…'));
    try {
      const content = await PANELS[id]();
      if (seq === renderSeq) pane.replaceChildren(...content);
    } catch (e) {
      if (seq === renderSeq) pane.replaceChildren(el('p', { class: 'fl-note', style: 'color:var(--bad)' }, errText(e)), button('Retry', () => void renderPanel()));
    }
  }

  const PANELS: Record<PanelId, () => Promise<Node[]>> = {
    status: async () => {
      const s = await call<StatusInfo>('GET', 'status');
      const dot = el('span', { class: 'fl-dot', style: `background:${s.online ? 'var(--ok)' : 'var(--bad)'}` });
      const nodes: Node[] = [
        el('div', {}, dot, s.online ? `Online · ${s.latencyMs} ms · ${config.url}` : 'Router not answering'),
        el('div', { class: 'fl-stats' },
          el('div', { class: 'fl-stat' }, el('b', {}, String(s.ready)), el('span', {}, 'models ready')),
          el('div', { class: 'fl-stat' }, el('b', {}, String(s.paused.length)), el('span', {}, 'paused / limited')),
          el('div', { class: 'fl-stat' }, el('b', {}, String(s.connected)), el('span', {}, 'with a key')),
          el('div', { class: 'fl-stat' }, el('b', {}, String(s.catalog)), el('span', {}, 'in catalog'))),
      ];
      if (s.profiles.length) nodes.push(el('h4', {}, 'Profiles (pick these as the model in CloudCLI\'s chat)'), el('div', { class: 'fl-note' }, s.profiles.join(', ')));
      nodes.push(el('h4', {}, s.paused.length ? 'Paused right now' : 'Nothing paused'));
      for (const p of s.paused.slice(0, 60)) nodes.push(el('div', { class: 'fl-row' }, el('span', {}, p.id), el('span', {}, p.reason)));
      nodes.push(button('Refresh', () => void renderPanel()));
      return nodes;
    },

    usage: async () => {
      const u = await call<UsageInfo>('GET', 'usage');
      const max = Math.max(1, ...u.byPlatform.map((p) => p.tokens));
      const nodes: Node[] = [
        el('div', { class: 'fl-stats' },
          el('div', { class: 'fl-stat' }, el('b', {}, fmt(u.requests)), el('span', {}, `requests · ${u.month}`)),
          el('div', { class: 'fl-stat' }, el('b', {}, fmt(u.tokens)), el('span', {}, 'tokens'))),
        el('h4', {}, 'Tokens by provider'),
        el('div', { class: 'fl-bars' }, ...[...u.byPlatform].sort((a, b) => b.tokens - a.tokens).map((p) => {
          const row = el('div', { class: 'fl-barrow' }, `${p.platform} · ${fmt(p.tokens)} tokens · ${p.requests} req`);
          const track = el('div'); track.append(el('i', { style: `width:${Math.max(2, (p.tokens / max) * 100)}%` }));
          row.append(track); return row;
        })),
      ];
      const capped = (u.byKey ?? []).filter((k) => k.requestCap || k.tokenCap);
      if (capped.length) {
        nodes.push(el('h4', {}, 'Keys with monthly caps'));
        for (const k of capped) nodes.push(el('div', { class: 'fl-row' }, el('span', {}, k.label || k.platform), el('span', {}, k.tokenCap ? `${fmt(k.tokens)} / ${fmt(k.tokenCap)}` : `${k.requests} / ${k.requestCap}`)));
      }
      nodes.push(el('p', { class: 'fl-note' }, `Resets ${new Date(u.resetsAt).toLocaleDateString()}.`), button('Refresh', () => void renderPanel()));
      return nodes;
    },

    setup: async () => {
      const [c, models] = await Promise.all([
        call<ClientsInfo>('GET', 'clients'),
        call<ModelInfo[]>('GET', 'models').catch(() => [] as ModelInfo[]),
      ]);
      const base = `${c.url}/v1`;
      const modelSel = el('select', { 'aria-label': 'Default model' });
      const routers = models.filter((m) => m.id === 'auto' || m.id.startsWith('auto:') || m.id === 'fusion');
      const rest = models.filter((m) => !routers.includes(m)).sort((a, b) => a.id.localeCompare(b.id));
      modelSel.replaceChildren(
        el('optgroup', { label: 'Router' }, ...(routers.length ? routers : [{ id: 'auto' } as ModelInfo]).map((m) => el('option', { value: m.id }, m.id))),
        el('optgroup', { label: 'Models' }, ...rest.map((m) => el('option', { value: m.id }, m.id + (m.tools ? '' : ' (no tools)')))));
      modelSel.value = models.some((m) => m.id === prefs.model) ? prefs.model : 'auto';
      const snips = el('div', { style: 'display:flex;flex-direction:column;gap:12px' });
      const ocStatus = el('p', { class: 'fl-note' }, c.opencode === 'configured' ? 'OpenCode already has a FreeLLMAPI provider.' : 'OpenCode is not pointed at the router yet.');
      const ocBtn = button('', () => {
        ocBtn.disabled = true;
        call<{ file: string; backedUp: boolean }>('POST', 'clients/opencode', { model: modelSel.value })
          .then((r) => { ocStatus.style.color = ''; ocStatus.textContent = `Wrote ${r.file}${r.backedUp ? ' (old file backed up next to it)' : ''}. Pick a freellmapi model in CloudCLI's chat, or run \`opencode\` in the Terminal tab.`; })
          .catch((e) => { ocStatus.textContent = errText(e); ocStatus.style.color = 'var(--bad)'; })
          .finally(() => { ocBtn.disabled = false; });
      }, true);
      const draw = (): void => {
        const model = modelSel.value || 'auto';
        ocBtn.textContent = `${c.opencode === 'configured' ? 'Update' : 'Configure'} OpenCode (default: ${model})`;
        snips.replaceChildren(
          snippet('Any OpenAI-compatible client (Cline, Continue, Roo…)', `Base URL: ${base}\nAPI key:  <unified key from the dashboard>\nModel:    ${model}`),
          snippet('Codex CLI (~/.codex/config.toml, opt-in profile)', `[model_providers.freellmapi]\nname = "FreeLLMAPI"\nbase_url = "${base}"\nenv_key = "FREELLMAPI_KEY"\nwire_api = "responses"\n\n[profiles.free]\nmodel_provider = "freellmapi"\nmodel = "${model}"\n\n# run: FREELLMAPI_KEY=$(cat ${c.keyFile}) codex -p free`),
          snippet('Claude Code (one project only: .claude/settings.local.json)', `{\n  "env": {\n    "ANTHROPIC_BASE_URL": "${c.url}",\n    "ANTHROPIC_AUTH_TOKEN": "<unified key>"\n  }\n}`));
      };
      modelSel.addEventListener('change', () => { prefs.model = modelSel.value; savePrefs(prefs); draw(); });
      draw();
      return [
        el('p', { class: 'fl-note' }, 'Point coding agents at the router. To chat, pick a freellmapi model in CloudCLI\'s own chat once OpenCode is configured.'),
        el('label', { class: 'fl-field' }, 'Default model', modelSel),
        el('h4', {}, 'OpenCode (in this container, used by CloudCLI\'s chat)'), ocStatus, ocBtn,
        el('p', { class: 'fl-note' }, `The key stays in ${c.keyFile}; the config only references that file.`),
        snips,
        el('p', { class: 'fl-note' }, 'Claude model names are routing aliases: a free model answers, and X-Routed-Via shows which.'),
      ];
    },

    settings: async () => {
      const url = el('input', { type: 'url', placeholder: 'http://192.168.1.10:3001', value: config.url });
      const key = el('input', { type: 'password', placeholder: config.hasKey ? `saved (${config.keyHint}) — leave blank to keep` : 'freellmapi-…', autocomplete: 'off' });
      const msg = el('p', { class: 'fl-note' });
      const save = button('Test & save', () => {
        save.disabled = true; msg.style.color = ''; msg.textContent = 'Testing…';
        call('POST', 'config', { url: url.value, key: key.value })
          .then(async () => { msg.textContent = 'Connected and saved.'; key.value = ''; await refreshConfig(); })
          .catch((e) => { msg.style.color = 'var(--bad)'; msg.textContent = errText(e); })
          .finally(() => { save.disabled = false; });
      }, true);
      return [
        el('label', { class: 'fl-field' }, 'Router URL', url),
        el('label', { class: 'fl-field' }, 'Unified API key', key),
        save, msg,
        el('p', { class: 'fl-note' }, 'The key is stored on the CloudCLI server with 0600 permissions and never sent to the browser. Use the router\'s base URL, without /v1.'),
      ];
    },
  };

  async function refreshConfig(): Promise<void> {
    try { config = await call<ConfigInfo>('GET', 'config'); } catch { /* server not ready */ }
    if (config.version && config.version !== VERSION && !root.querySelector('.fl-update')) {
      const reload = el('button', { class: 'fl-btn', type: 'button' }, 'Reload');
      reload.addEventListener('click', () => location.reload());
      main.prepend(el('div', { class: 'fl-update' }, `FreeLLMAPI plugin ${config.version} is installed but this page is still running ${VERSION}. Reload the page to update.`, reload));
    }
  }

  // ── Start ──
  for (const [k, b] of Object.entries(icoButtons)) b.classList.toggle('on', k === prefs.panel);
  void refreshConfig().then(() => openPanel(config.url && config.hasKey ? prefs.panel : 'settings'));
  const timer = setInterval(() => { if (prefs.panel === 'status' && !document.hidden) void renderPanel(); }, 60_000);
  cleanups.set(container, () => { clearInterval(timer); });
}

export function unmount(container: HTMLElement): void {
  cleanups.get(container)?.();
  cleanups.delete(container);
  container.replaceChildren();
}
