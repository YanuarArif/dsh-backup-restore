# Backup & Restore for DeepSeek Harness

A sidebar plugin for **DeepSeek Harness** that moves your setup to another PC with one `.zip` file:

- active profile configuration, home-level patch, and `AGENTS.md`;
- **Subagent settings** (recursion depth, parallelism, model selection, and delegation tool rows) plus the files in `$DSH_HOME/.agent-presets`;
- installed plugins (with local plugins vendored so their original local path is not required);
- chat history, attachments, and workspace metadata;
- optionally, **API keys from the `refs` section of `.credentials.yaml`**, encrypted with a backup password.

It restores plugins, merges history without overwriting existing chats, restores API keys through DSH's credential service, and replaces configuration files last. A pre-restore backup is created automatically.

Tested with DSH `0.4.0-rc.1` on DSH Desktop for Windows.

## Install

Open **Plugins → Add plugin** in DSH Desktop or Web and enter:

```text
https://github.com/YanuarArif/dsh-backup-restore
```

Or install the package directory from a local checkout with **Plugins → Add plugin** or the `plugin_manager` tool (`install_bundle`). DSH installs the two runtime dependencies (`fflate` and `yaml`); no build step is required.

After it loads, open **Backup & Restore** in the left sidebar, below **MCP Manager** and above **More**.

The **This PC** section shows the active profile, chat and attachment counts, API-key count, and the number of configured **Agents** (custom `.agent-presets` files) and **Subagents** (enabled delegation tools).

## Backup

1. Open **Backup & Restore**.
2. Choose **Chat history and attachments** and/or **API keys from .credentials.yaml**.
3. If API keys are selected, enter a backup password twice. The password can be as short as **4 characters**—`1234` is accepted.
4. Select **Create backup**. The page prepares `dsh-backup-<timestamp>.zip` and hands it to the browser download flow. In DSH Desktop, finish the **Save As** dialog to save the file; in a regular browser it appears in Downloads. Cancelling Save As writes no file.

### What is included

| Included | Not included |
|---|---|
| Active profile `cordis.patch.yml` | Other DSH profiles |
| `$DSH_HOME/cordis.patch.yml` when it exists | Login/OAuth grants (`records` in `.credentials.yaml`) |
| `$DSH_HOME/AGENTS.md` when it exists | Remote device keys and browser-session grants |
| `$DSH_HOME/.agent-presets` files | Project folder contents |
| Subagent settings snapshot: limits, model selection, delegation tools, and preset filenames | Plugin-private state outside the profile patch and workspace registry |
| Plugin list, installed versions, and local plugin sources | `node_modules`, caches, logs, pnpm stores |
| `$DSH_HOME/sessions` and `$DSH_HOME/attachments/v1` | |
| `$DSH_HOME/storages/workspace.json` | |
| API-key values from `refs` (only when selected and encrypted) | |

**Subagent settings** live in the `subagent` and `subagent-model-selection-settings` rows (plus `tool-subagent*` and `agent-preset-registry` rows) of the profile or home patch. Those patches are copied verbatim and also summarized into `config/subagent.settings.json` for inspection; `null` in that snapshot means the key has no written override in the inspected patches. On restore, the profile/home patches remain the authoritative source; the snapshot is an audit view, not a second restore path.

**This is not an encrypted archive.** Only the API-key payload is encrypted. Settings, chat history, and attachments remain readable inside the ZIP.

## Restore

1. Install DSH and this Backup & Restore plugin on the new PC (the plugin must already run to provide the restore page).
2. Open **Backup & Restore → Choose a .zip backup**.
3. Enter the backup password if the archive contains encrypted API keys, then select **Review backup**.
4. Check the summary and warnings, choose whether to restore history and/or API keys, then select **Restore this backup**.
5. Restart DSH to load the restored configuration and plugins.

Restore behavior:

- **Plugins:** missing bundles are installed through the DSH plugin manager. Registry plugins are pinned to the backed-up installed version (`name@version`); Git/external specs keep their source spec; locally linked plugins are extracted to `$DSH_HOME/local-plugins/` and installed from there. Bundles already installed on the target PC are kept, not replaced. The active Backup & Restore plugin never reinstalls itself.
- **History:** session logs, attachments, and workspace metadata are merged. Existing session files and attachments are kept; missing ones are added. Workspace entries from the backup are added; existing target workspaces stay. Project paths are not rewritten and may need fixing on the new PC.
- **API keys:** restored through DSH's credential service. Keys with the same name are overwritten; other existing keys and all login/session records remain.
- **Configuration:** restarting a PC's active profile patch replaces it with the backup's file; the home patch, `AGENTS.md`, and `.agent-presets` files are restored when present in the backup. Matching `.agent-presets` files are replaced; unrelated preset files on the target stay. Subagent limits, model selection, and delegation tools are restored through the restored profile/home patch. Write a backup before restoring; the plugin automatically saves one in `$DSH_HOME/backups/pre-restore-<timestamp>.zip` (with the same password when API keys are included).
- **Rollback:** if a restore fails, the result message includes the automatic backup path. Use this plugin's Restore page with that file and the same password.

## Security

- Backup/restore endpoints require an authenticated **owner** of the DSH instance; other authenticated peers receive 403.
- API keys are never returned to the browser after preview or written to logs. The preview shows only key names.
- API-key encryption uses **scrypt** (N=32768, r=8, p=1) + **AES-256-GCM** with a fresh salt and IV for each backup. Wrong passwords and tampered payloads fail with one non-specific error.
- The PIN policy is deliberately light for convenience: **minimum 4 characters, and `1234` is accepted**. A short PIN provides weak protection against offline guessing if the ZIP leaks; use a longer password when you can. There is no password recovery.
- Only restore backups you created or trust. Restored configuration can install plugins and contain `!!js` expressions; treated as trusted input by design.
- The password is kept only in memory between review and restore (up to 15 minutes) and is never persisted.

## Limits

- Maximum archive download/upload size: **128 MB**. Maximum expanded size: **512 MB**; maximum files: **20,000**. If history is larger, create a backup without chat history.
- Restores only the active profile and only data under the current `$DSH_HOME`.
- Restoring across DSH versions or operating systems is allowed but warns; schema, plugins, and workspace paths may need manual fixes.
- Plugins requiring install-script approval are not auto-approved; install those manually and restore again.
- Built and verified live on Windows with DSH Desktop `0.4.0-rc.1`; the fresh-PC plugin reinstallation branch is covered by automated tests with a fake plugin manager, not by a second physical PC.

## Development

Requires Node.js 22 or newer.

```sh
pnpm install
pnpm test
```

The suite covers ZIP round-trips and tamper checks, PIN policy, AES-GCM wrong-password/tamper failures, backup collection (config, Subagent settings, `.agent-presets`, local plugins, history, workspace, API keys only), rollback, history merge, skipped options, client registration, EN/zh dictionary parity, and theme-token compliance.

## License

[MIT](LICENSE) © 2026 Yanuar Lukman Arif
