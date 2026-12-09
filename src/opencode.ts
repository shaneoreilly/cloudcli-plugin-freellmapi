/**
 * Merge a FreeLLMAPI provider into an OpenCode config (opencode.jsonc).
 * Comments in the existing file are dropped; the caller keeps a backup.
 */

/** Remove // and /* *\/ comments and trailing commas outside strings. */
export function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') { out += next ?? ''; i++; } else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && next === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export interface OpencodeTarget { baseURL: string; keyFile: string; model: string }

export function mergeOpencodeConfig(existing: string, target: OpencodeTarget): string {
  let config: Record<string, unknown> = {};
  if (existing.trim()) {
    const parsed = JSON.parse(stripJsonComments(existing)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('opencode.jsonc is not a JSON object');
    config = parsed as Record<string, unknown>;
  }
  if (!config.$schema) config.$schema = 'https://opencode.ai/config.json';
  const providers = (config.provider && typeof config.provider === 'object' ? config.provider : {}) as Record<string, unknown>;
  const models: Record<string, unknown> = { auto: { name: 'Auto (router picks)' } };
  if (target.model !== 'auto') models[target.model] = { name: target.model };
  providers.freellmapi = {
    npm: '@ai-sdk/openai-compatible',
    name: 'FreeLLMAPI',
    options: { baseURL: target.baseURL, apiKey: `{file:${target.keyFile}}` },
    models,
  };
  config.provider = providers;
  config.model = `freellmapi/${target.model}`;
  return JSON.stringify(config, null, 2) + '\n';
}
