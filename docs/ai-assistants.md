# Using Rightsmith with an AI assistant

In the app, choose **Connect AI** and copy the configuration. From source:

```json
{ "mcpServers": { "rightsmith": { "command": "node", "args": ["/path/to/rightsmith/mcp/main.ts"] } } }
```

Then say, for example:

> Check the assets of the game in ~/Projects/my-game with Rightsmith. Ask me what you cannot find out, and suggest the records.

| Tool | What it does |
|---|---|
| `scan_game`, `release_check` | Overall result and what is open |
| `list_assets`, `get_asset` | Files with their state; every clue about one file, with the picture |
| `licenses` | What a licence allows |
| `set_game`, `exclude_files` | Does it earn money, is it open source, what is not part of it |
| `suggest_records`, `list_records`, `withdraw_suggestions` | Where files come from, with the evidence |
| `write_credits`, `steam_ai_disclosure` | Credits file; draft of the AI statement |

There is no tool to confirm. You do that in the app under **To confirm**, or with `rightsmith confirm` in a terminal. Settings that would make the check milder wait there too, without effect.

An assistant that may also edit files or use a browser on your computer could write into `rightsmith.json` or click for you. Rightsmith tells it not to, but cannot stop it. Look at what you confirm.

`RIGHTSMITH_LEDGER` keeps the records somewhere else than in the game's folder.
