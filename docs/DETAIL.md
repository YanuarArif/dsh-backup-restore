# Backup & Restore

Backup & Restore adds a sidebar page for moving a DeepSeek Harness setup to another PC with one ZIP file.

## What it backs up

- The active profile's `cordis.patch.yml`, the home-level DSH patch when present, and `AGENTS.md`. Subagent limits, model-selection settings, delegation tool rows, and the default agent preset live in these patches and are restored with them.
- Files under `$DSH_HOME/.agent-presets`, packaged recursively as `config/agent-presets/...`.
- An audit snapshot at `config/subagent.settings.json` summarizing the written Subagent limits, model-selection routes, delegation tools, and preset filenames. The profile/home patches remain the authoritative restore source.
- The profile's plugin list and installed versions. Locally linked plugins (including this one and MCP Manager) are packaged so they can be reinstalled without the original local path.
- Chat history from `$DSH_HOME/sessions`, attachment objects from `$DSH_HOME/attachments/v1`, and the workspace registry from `$DSH_HOME/storages/workspace.json`.
- Optionally, API keys from the `refs` section of `$DSH_HOME/.credentials.yaml`, encrypted with a password.

## What it does not back up

- Login/OAuth grants and remote device keys (the `records` section of `.credentials.yaml`, `ds-harness-remote` device keys, and browser/session grants). Sign in again on the new PC.
- Project folder contents, caches, logs, `node_modules`, plugin-store caches, or other DSH profiles.
- Plugin-private state stored outside the profile patch and workspace registry.

## Backup password

The API-key payload is encrypted with AES-256-GCM using a scrypt-derived key. The password can be as short as four characters—even `1234` is accepted by design—so treat the ZIP as sensitive: a short PIN is easy to guess offline. The rest of the archive (settings, chat history, attachments) is not encrypted. The password is never stored in the ZIP or by DSH.

## Restore flow

1. Choose a `.zip`, enter its password when required, then select **Review backup**.
2. Review the summary and choose whether to restore history and/or API keys. Settings and plugins are always restored.
3. Select **Restore this backup**. The page saves an automatic pre-restore backup in `$DSH_HOME/backups`, installs missing plugins through the DSH plugin manager, merges history and attachments without overwriting existing files, merges the workspace registry, restores API keys through DSH's credential service, and finally restores configuration files and `.agent-presets` files. Matching preset files are replaced; unrelated preset files on the target stay.
4. Restart DSH to load the restored state.

The automatic backup uses the same password when API keys are restored, so keep it available for rollback. Restore is limited to the active profile and to backups up to 128 MB (512 MB uncompressed, 20,000 files).

## Compatibility and limits

Built and tested on DSH `0.4.0-rc.1` Desktop for Windows. Restoring into a different DSH version or OS is allowed with warnings; plugin reinstallation, workspace paths, and local plugins may need manual fixes. Plugins requiring install-script approval are not auto-approved. Only the local owner of the DSH instance can use the Host endpoints.
