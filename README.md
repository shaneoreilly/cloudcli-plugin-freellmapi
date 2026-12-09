# FreeLLMAPI for CloudCLI

A [CloudCLI](https://github.com/cloudcli-ai/cloudcli) tab for a self-hosted [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) router. It works in any CloudCLI install, including [HolyClaude](https://github.com/CoderLuii/HolyClaude).

![FreeLLMAPI tab](docs/screenshot.png)

- **Chat** (left): talk to the router with `auto`, a named chain such as `auto:coding`, or a specific model. Each reply shows which provider answered, how long it took, the tokens used, and any files the model looked at.
  - **Project context**: with a project selected in CloudCLI's sidebar (or, if none is, a folder picked in the tab's header from `/workspace`; set `FREELLMAPI_WORKSPACE` for other roots) and the **Project** box ticked, the model gets the project's top-level file list plus its `CLAUDE.md`, `AGENTS.md` and `README.md`, and can explore it with three read-only tools: `list_dir`, `read_file` and `search`. It cannot write files or run commands. Paths outside the project (including through symlinks) and secret-looking files (`.env`, `*.key`, `id_ed25519`, `credentials*`, `.npmrc`…) are refused.
  - **History** is kept per project in your browser (last 60 messages) until you click **New chat**.
- **Side panel** (right), switched from an icon bar:
  - **Status**: whether the router is up, how many models are ready, which ones are rate-limited right now, and your named profiles.
  - **Usage**: requests and tokens this month, by provider, plus any keys with a monthly cap.
  - **Client setup**: one click to point OpenCode in the same container at the router, plus copy-ready snippets for Cline/Continue, Codex CLI and Claude Code.
  - **Settings**: router URL and unified key.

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

All with the unified key: `GET /api/ping`, `GET /v1/models`, `GET /v1/usage` and `POST /v1/chat/completions`. It does not use the router's admin API, so it can't change keys, chains or settings; do that in the router's own dashboard.

## Notes

- Answers come from free-tier models. Claude model names on the router are routing aliases, not Anthropic models.
- Many free tiers may use your prompts for training. Don't send secrets through it.
- With project context on, file contents the model reads are sent to whichever free provider answers. Untick **Project** for anything you wouldn't paste into a public chatbot.
- Free models vary a lot at tool use; if one wanders, pick a stronger model in the header or ask a narrower question.
- Chat is not streamed.

## Development

```bash
npm install
npm run build    # tsc → dist/
npm test         # unit tests for config merging and helpers
```

`src/index.ts` is the tab (plain DOM, no framework) and `src/server.ts` the backend CloudCLI starts for the plugin. Both use only Node and browser built-ins.

## License

MIT
