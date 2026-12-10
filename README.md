# FreeLLMAPI for CloudCLI

A [CloudCLI](https://github.com/cloudcli-ai/cloudcli) tab for a self-hosted [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) router. It works in any CloudCLI install, including [HolyClaude](https://github.com/CoderLuii/HolyClaude).

![FreeLLMAPI tab](docs/screenshot-0.3.0.png)

A control panel for the router, switched from a VS Code-style icon bar:

- **Status**: whether the router is up, how many models are ready, which ones are rate-limited right now, and your named profiles.
- **Usage**: requests and tokens this month, by provider, plus any keys with a monthly cap.
- **Client setup**: pick a default model, then one click to point OpenCode in the same container at the router, plus copy-ready snippets for Cline/Continue, Codex CLI and Claude Code.
- **Settings**: router URL and unified key.

To chat, use CloudCLI's own chat: after **Configure OpenCode**, pick a `freellmapi/…` model there. (Versions up to 0.2.x had a separate chat in this tab; it was removed in 0.3.0 because it duplicated that. CloudCLI plugins can only add tabs, not panels beside the main chat.)

## Install

In CloudCLI, open **Settings → Plugins**, paste this repository's URL and install. CloudCLI runs `npm install` and `npm run build` for you.

Open the **FreeLLMAPI** tab, click the gear icon and enter:

- **Router URL**: the router's base URL without `/v1`, for example `http://192.168.1.10:3001`.
- **Unified API key**: the `freellmapi-…` key from the router dashboard's Keys page.

**Test & save** checks both before saving.

## Where things are stored

- The URL and key live on the CloudCLI server in `~/.config/cloudcli-freellmapi/` (`config.json` and `key`, both mode 600). The key is never sent to the browser.
- You can set `FREELLMAPI_URL` and `FREELLMAPI_KEY` in the CloudCLI server's environment instead; saved settings take precedence.
- **Configure OpenCode** merges a `freellmapi` provider into `~/.config/opencode/opencode.jsonc`, backing up the old file next to it. The config references the key file rather than copying the key, and comments in the old file are not kept.

## What it calls on the router

All with the unified key: `GET /api/ping`, `GET /v1/models` and `GET /v1/usage`. It does not use the router's admin API, so it can't change keys, chains or settings; do that in the router's own dashboard.

## Notes

- Answers come from free-tier models. Claude model names on the router are routing aliases, not Anthropic models.
- Many free tiers may use your prompts for training. Don't send secrets to the router.

## Development

```bash
npm install
npm run build    # tsc → dist/
npm test         # unit tests for config merging and helpers
```

`src/index.ts` is the tab (plain DOM, no framework) and `src/server.ts` the backend CloudCLI starts for the plugin. Both use only Node and browser built-ins.

## License

MIT
