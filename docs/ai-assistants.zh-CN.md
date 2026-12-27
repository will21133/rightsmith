# 让 AI 助手使用 Rightsmith

在界面里点 **连接 AI**，复制配置。从源码运行时：

```json
{ "mcpServers": { "rightsmith": { "command": "node", "args": ["/path/to/rightsmith/mcp/main.ts"] } } }
```

然后对它说，例如：

> 用 Rightsmith 检查 ~/Projects/my-game 这个游戏的素材。查不到的问我，然后把记录填好。

| 工具 | 作用 |
|---|---|
| `scan_game`、`release_check` | 总的结论和待办 |
| `list_assets`、`get_asset` | 文件和状态；单个文件的全部线索，也能看图 |
| `licenses` | 某个许可允许什么 |
| `set_game`、`exclude_files` | 是否赚钱、是否开源、哪些不进游戏 |
| `suggest_records`、`list_records`、`withdraw_suggestions` | 建议来源记录，并附依据 |
| `write_credits`、`steam_ai_disclosure` | 致谢文件；AI 申报草稿 |

没有“确认”这个工具。确认只能由你在界面的 **待确认** 里点，或在终端运行 `rightsmith confirm`。会让检查变宽松的设置也在那里等你点头。

如果助手还能改你电脑上的文件或操作浏览器，它有可能直接改 `rightsmith.json` 或替你点按钮。Rightsmith 告诉过它不要这样做，但拦不住。确认前请自己看一眼。

设置 `RIGHTSMITH_LEDGER` 可以把台账放在游戏文件夹以外。
