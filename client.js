window.__ModuleLoader__.load({
  id: 'dsh-backup-restore',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'backup-restore'
    const NS = 'backupRestore'
    const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024

    const en = {
      'sidebar.label': 'Backup & Restore',
      'title': 'Backup & Restore',
      'subtitle': 'Move your DSH settings, plugins, chat history, and API keys to another PC in one ZIP file.',
      'security': 'Restore only backups you created or trust. A backup can contain settings that install plugins and global instructions.',
      'info.title': 'This PC',
      'info.profile': 'Profile {profile}',
      'info.loading': 'Reading this PC…',
      'info.error': 'This PC’s data summary could not be read.',
      'info.retry': 'Retry',
      'stat.version': 'DSH version',
      'stat.sessions': 'Chat sessions',
      'stat.attachments': 'Attachments',
      'stat.apiKeys': 'API keys',
      'stat.agents': 'Agents',
      'stat.subagents': 'Subagents',
      'stat.unavailable': 'Unavailable',
      'stat.versionHint': 'Profile {profile}',
      'stat.sessionsHint': '{size} on disk',
      'stat.attachmentsHint': '{size} on disk',
      'stat.apiKeysHint': 'refs in .credentials.yaml',
      'stat.agentsHint': 'custom presets in .agent-presets',
      'stat.subagentsHint': 'delegation tools configured',
      'backup.title': 'Create a backup',
      'backup.description': 'Everything you choose is packed into one ZIP file. Download it and keep it somewhere safe.',
      'backup.subagentIncluded': 'Subagent settings, delegation tools, and .agent-presets files are always included.',
      'backup.history': 'Chat history and attachments',
      'backup.history.help': 'Sessions, images/files, and workspace metadata.',
      'backup.credentials': 'API keys from .credentials.yaml',
      'backup.credentials.help': 'Only the refs section is saved. Login and OAuth grants are never included.',
      'backup.noApiKeys': 'No API keys were found in .credentials.yaml; nothing will be included.',
      'backup.password': 'Backup password',
      'backup.password.placeholder': 'At least 4 characters',
      'backup.password.confirm': 'Confirm password',
      'backup.password.confirmPlaceholder': 'Type it again',
      'backup.password.help': 'Use any password with at least 4 characters—1234 is accepted. A longer password is safer if the ZIP leaks.',
      'backup.password.tooShort': 'Enter a backup password of at least 4 characters.',
      'backup.password.mismatch': 'The two passwords do not match.',
      'backup.submit': 'Create backup',
      'backup.working': 'Packing your backup…',
      'backup.ready': 'ZIP ready: {filename} ({size}). If a Save As dialog appears, finish it to save the file; otherwise check your Downloads folder.',
      'restore.title': 'Restore on this PC',
      'restore.description': 'Choose a backup ZIP, review what it contains, then restore it. The current state is backed up automatically before anything changes.',
      'restore.file': 'Backup file',
      'restore.chooseFile': 'Choose a .zip backup',
      'restore.changeFile': 'Choose another file',
      'restore.noFile': 'No backup selected',
      'restore.limit': 'Maximum backup size: 128 MB.',
      'restore.tooLarge': 'This file is larger than the 128 MB restore limit.',
      'restore.password': 'Backup password (if it contains API keys)',
      'restore.password.placeholder': 'Enter backup password',
      'restore.review': 'Review backup',
      'restore.reviewing': 'Checking backup…',
      'restore.preview.title': 'Backup summary',
      'restore.preview.source': 'From {profile} on {platform}',
      'restore.preview.created': 'Created {date}',
      'restore.preview.sessions': 'Chat sessions',
      'restore.preview.attachments': 'Attachments',
      'restore.preview.plugins': 'Plugins',
      'restore.preview.apiKeys': 'API keys',
      'restore.rules.title': 'What restore will do',
      'restore.rules.settings': 'Settings files present in the backup replace this profile’s settings; matching .agent-presets files are replaced too. Files absent from the backup stay as they are on this PC.',
      'restore.rules.plugins': 'Missing plugins are installed through DSH. Plugins already installed on this PC are kept and are not upgraded.',
      'restore.rules.history': 'Existing chats, attachments, and workspaces are kept. Only missing history files and workspaces are added.',
      'restore.options.title': 'Choose what to restore',
      'restore.options.history': 'Restore chat history, attachments, and workspaces ({sessions} sessions, {attachments} attachments)',
      'restore.options.credentials': 'Restore API keys ({count} keys)',
      'restore.options.none': 'This backup has no chat history or attachments.',
      'restore.options.noCredentials': 'This backup has no API keys.',
      'restore.options.keys': 'Key names (values are never shown):',
      'restore.warnings.title': 'Before you restore',
      'restore.cancel': 'Cancel',
      'restore.apply': 'Restore this backup',
      'restore.applying': 'Restoring…',
      'restore.applyingNote': 'Installing plugins, merging history, and decrypting API keys. Keep DSH open.',
      'restore.result.title': 'Restore complete',
      'restore.result.restart': 'Restart DSH to load the restored settings and plugins.',
      'restore.result.rollback': 'Automatic pre-restore backup: {path}',
      'restore.error.afterFailure': 'Some changes may already have been applied. To roll back, restore the automatic backup below using the same backup password.',
      'restore.result.plugins': 'Plugins: {installed} added, {skipped} already installed or kept',
      'restore.result.history': 'Chat files: {sessions} sessions and {attachments} attachments restored; {skippedSessions} sessions and {skippedAttachments} attachments already existed',
      'restore.result.workspaces': 'Workspaces added: {count}',
      'restore.result.credentials': 'API keys restored: {count}',
      'restore.result.config': 'Settings restored',
      'restore.result.subagentSettings': 'Subagent settings restored',
      'restore.result.agentPresets': 'Agent preset files restored: {count}',
      'restore.result.warnings': 'Notes',
      'restore.result.another': 'Restore another backup',
      'error.generic': 'Something went wrong. Please try again.',
      'error.network': 'Could not reach DSH. Try again.',
      'error.passwordRequired': 'This backup contains encrypted API keys. Enter its backup password to review it.',
      'error.badPassword': 'Wrong password or corrupted API key data. Check the password and try again.',
      'error.passwordTooShort': 'The backup password must be at least 4 characters.',
      'error.tooLarge': 'The backup is too large for the in-browser transfer (limit: 128 MB). Try excluding chat history.',
      'error.previewExpired': 'The backup preview expired. Select and review the file again.',
      'error.invalidArchive': 'This is not a valid DSH Backup & Restore ZIP, or it is damaged.',
      'error.forbidden': 'Only the local owner of this DSH instance can use Backup & Restore.',
      'error.fileRead': 'The selected file could not be read.',
    }

    const zh = {
      'sidebar.label': '备份与恢复',
      'title': '备份与恢复',
      'subtitle': '将 DSH 的设置、插件、聊天记录和 API key 一起打包成一个 ZIP，迁移到另一台电脑。',
      'security': '只恢复你创建或信任的备份。备份中的设置可能会安装插件并写入全局指令。',
      'info.title': '此电脑',
      'info.profile': '配置文件 {profile}',
      'info.loading': '正在读取此电脑…',
      'info.error': '无法读取此电脑的数据摘要。',
      'info.retry': '重试',
      'stat.version': 'DSH 版本',
      'stat.sessions': '聊天会话',
      'stat.attachments': '附件',
      'stat.apiKeys': 'API key',
      'stat.agents': '智能体',
      'stat.subagents': '子代理',
      'stat.unavailable': '不可用',
      'stat.versionHint': '配置文件 {profile}',
      'stat.sessionsHint': '占用 {size}',
      'stat.attachmentsHint': '占用 {size}',
      'stat.apiKeysHint': '.credentials.yaml 中的 refs',
      'stat.agentsHint': '.agent-presets 中的自定义预设',
      'stat.subagentsHint': '已配置的委派工具',
      'backup.title': '创建备份',
      'backup.description': '你选择的内容会打包成一个 ZIP 文件。请下载并妥善保存。',
      'backup.subagentIncluded': '子代理设置、委派工具和 .agent-presets 文件始终包含在备份中。',
      'backup.history': '聊天记录与附件',
      'backup.history.help': '会话、图片/文件以及工作区元数据。',
      'backup.credentials': '.credentials.yaml 中的 API key',
      'backup.credentials.help': '仅保存 refs 部分，不会包含登录或 OAuth 授权凭据。',
      'backup.noApiKeys': '.credentials.yaml 中未找到 API key，因此不会包含任何 key。',
      'backup.password': '备份密码',
      'backup.password.placeholder': '至少 4 个字符',
      'backup.password.confirm': '确认密码',
      'backup.password.confirmPlaceholder': '再次输入',
      'backup.password.help': '可使用任意至少 4 个字符的密码——1234 也可接受。如果 ZIP 泄露，更长的密码更安全。',
      'backup.password.tooShort': '请输入至少 4 个字符的备份密码。',
      'backup.password.mismatch': '两次输入的密码不一致。',
      'backup.submit': '创建备份',
      'backup.working': '正在打包备份…',
      'backup.ready': 'ZIP 已准备好：{filename}（{size}）。如果出现“另存为”对话框，请完成保存；否则请查看“下载”文件夹。',
      'restore.title': '在此电脑上恢复',
      'restore.description': '选择备份 ZIP，检查内容后再恢复。恢复前会自动备份当前状态。',
      'restore.file': '备份文件',
      'restore.chooseFile': '选择 .zip 备份',
      'restore.changeFile': '更换文件',
      'restore.noFile': '尚未选择备份',
      'restore.limit': '最大备份大小：128 MB。',
      'restore.tooLarge': '该文件超过 128 MB 的恢复限制。',
      'restore.password': '备份密码（如果包含 API key）',
      'restore.password.placeholder': '输入备份密码',
      'restore.review': '检查备份',
      'restore.reviewing': '正在检查备份…',
      'restore.preview.title': '备份摘要',
      'restore.preview.source': '来自 {profile}（{platform}）',
      'restore.preview.created': '创建于 {date}',
      'restore.preview.sessions': '聊天会话',
      'restore.preview.attachments': '附件',
      'restore.preview.plugins': '插件',
      'restore.preview.apiKeys': 'API key',
      'restore.rules.title': '恢复会做什么',
      'restore.rules.settings': '备份中存在的设置文件会替换此配置文件的设置；.agent-presets 中的同名文件也会被替换。备份中没有的文件保持此电脑现状。',
      'restore.rules.plugins': '缺少的插件会通过 DSH 安装；此电脑上已安装的插件会保留，不会升级。',
      'restore.rules.history': '已有的聊天、附件和工作区会保留；只添加缺少的聊天文件和工作区。',
      'restore.options.title': '选择要恢复的内容',
      'restore.options.history': '恢复聊天记录、附件和工作区（{sessions} 个会话，{attachments} 个附件）',
      'restore.options.credentials': '恢复 API key（{count} 个 key）',
      'restore.options.none': '此备份不包含聊天记录或附件。',
      'restore.options.noCredentials': '此备份不包含 API key。',
      'restore.options.keys': 'Key 名称（值不会显示）：',
      'restore.warnings.title': '恢复前请注意',
      'restore.cancel': '取消',
      'restore.apply': '恢复此备份',
      'restore.applying': '正在恢复…',
      'restore.applyingNote': '正在安装插件、合并聊天记录并解密 API key。请保持 DSH 打开。',
      'restore.result.title': '恢复完成',
      'restore.result.restart': '请重启 DSH 以加载恢复后的设置和插件。',
      'restore.result.rollback': '自动恢复前备份：{path}',
      'restore.error.afterFailure': '部分更改可能已经生效。如需回滚，请使用同一备份密码恢复下面的自动备份。',
      'restore.result.plugins': '插件：新增 {installed} 个，已有或保留 {skipped} 个',
      'restore.result.history': '聊天文件：已恢复 {sessions} 个会话、{attachments} 个附件；已有 {skippedSessions} 个会话、{skippedAttachments} 个附件保持不变',
      'restore.result.workspaces': '新增工作区：{count}',
      'restore.result.credentials': '已恢复 API key：{count} 个',
      'restore.result.config': '设置已恢复',
      'restore.result.subagentSettings': '子代理设置已恢复',
      'restore.result.agentPresets': '已恢复 {count} 个智能体预设文件',
      'restore.result.warnings': '说明',
      'restore.result.another': '恢复另一个备份',
      'error.generic': '出了点问题，请重试。',
      'error.network': '无法连接到 DSH，请重试。',
      'error.passwordRequired': '此备份包含加密的 API key。请输入备份密码后检查。',
      'error.badPassword': '密码错误或 API key 数据损坏。请检查密码后重试。',
      'error.passwordTooShort': '备份密码至少需要 4 个字符。',
      'error.tooLarge': '备份太大，无法通过浏览器传输（上限 128 MB）。请尝试不包含聊天记录。',
      'error.previewExpired': '备份预览已过期。请重新选择并检查文件。',
      'error.invalidArchive': '这不是有效的 DSH 备份 ZIP，或文件已损坏。',
      'error.forbidden': '只有此 DSH 实例的本地所有者可以使用备份与恢复。',
      'error.fileRead': '无法读取所选文件。',
    }

    const CSS = `
.dbr-page {
  height: 100%;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 28px 36px 56px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
html[data-platform='darwin'] .dbr-page {
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
}
.dbr-page *, .dbr-page *::before, .dbr-page *::after { box-sizing: border-box; }
.dbr-inner {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.dbr-title {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 500;
  letter-spacing: 0;
}
.dbr-subtitle {
  margin: 7px 0 0;
  max-width: 680px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13.5px;
  line-height: 1.55;
}
.dbr-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dbr-card__head { display: flex; flex-direction: column; gap: 5px; }
.dbr-card__title {
  margin: 0;
  font-size: 15px;
  line-height: 1.4;
  font-weight: 600;
}
.dbr-card__desc {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.55;
}
.dbr-info-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.dbr-info-title { margin: 0; font-size: 13px; line-height: 1.4; font-weight: 600; }
.dbr-info-profile { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dbr-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.dbr-stat {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 11px;
  background: var(--dsw-alias-bg-base);
}
.dbr-stat__label {
  display: block;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.4;
}
.dbr-stat__value {
  display: block;
  margin-top: 4px;
  font-size: 18px;
  line-height: 1.25;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dbr-stat__hint {
  display: block;
  margin-top: 3px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.dbr-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}
.dbr-form { display: flex; flex-direction: column; gap: 14px; }
.dbr-check {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
}
.dbr-check input {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 3px 0 0;
  accent-color: var(--dsw-alias-brand-primary);
  cursor: pointer;
}
.dbr-check input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dbr-check__body { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dbr-check__title { font-size: 13px; line-height: 1.45; font-weight: 550; }
.dbr-check__help { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.dbr-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.dbr-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dbr-field__label { color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 1.4; font-weight: 550; }
.dbr-input {
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 1.4;
}
.dbr-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.8; }
.dbr-input:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
  border-color: var(--dsw-alias-brand-primary);
}
.dbr-input:disabled { opacity: 0.55; }
.dbr-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.dbr-hint--warn { color: var(--dsw-alias-state-warn-primary); }
.dbr-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.dbr-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}
.dbr-btn--primary {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-brand-primary);
}
.dbr-btn:hover:not(:disabled):not([aria-disabled='true']) {
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l2);
}
.dbr-btn--primary:hover:not(:disabled):not([aria-disabled='true']) {
  border-color: var(--dsw-alias-brand-primary);
}
.dbr-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dbr-btn:disabled, .dbr-btn[aria-disabled='true'] { opacity: 0.55; cursor: default; }
.dbr-alert {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.dbr-alert--error { border-color: var(--dsw-alias-state-error-primary); }
.dbr-alert--error .dbr-alert__title { color: var(--dsw-alias-state-error-primary); }
.dbr-alert--success { border-color: var(--dsw-alias-state-success-primary); }
.dbr-alert--success .dbr-alert__title { color: var(--dsw-alias-state-success-primary); }
.dbr-alert__title { font-weight: 600; }
.dbr-alert__text { color: var(--dsw-alias-label-secondary); }
.dbr-file { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.dbr-file__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dbr-file__name { font-size: 12.5px; line-height: 1.45; overflow-wrap: anywhere; }
.dbr-file__meta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.4; }
.dbr-preview {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
}
.dbr-preview__head { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px; }
.dbr-preview__title { margin: 0; font-size: 14px; line-height: 1.4; font-weight: 600; }
.dbr-preview__meta { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; margin: 4px 0 0; }
.dbr-preview__stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.dbr-preview__stat {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1);
}
.dbr-preview__stat-label { display: block; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; }
.dbr-preview__stat-value { display: block; margin-top: 2px; font-size: 16px; line-height: 1.3; font-weight: 600; font-variant-numeric: tabular-nums; }
.dbr-options { display: flex; flex-direction: column; gap: 10px; }
.dbr-options__title { margin: 0; font-size: 12.5px; line-height: 1.4; font-weight: 600; }
.dbr-keys { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 0 25px; }
.dbr-key {
  padding: 2px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.dbr-rules {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 11px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
}
.dbr-rules__title { margin: 0; font-size: 12.5px; line-height: 1.4; font-weight: 600; }
.dbr-rules__list { margin: 0; padding-left: 17px; display: flex; flex-direction: column; gap: 4px; }
.dbr-rules__list li { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.dbr-warnings { display: flex; flex-direction: column; gap: 8px; }
.dbr-warnings__title { margin: 0; font-size: 12.5px; line-height: 1.4; font-weight: 600; }
.dbr-warnings__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dbr-warnings__list li {
  position: relative;
  padding-left: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.dbr-warnings__list li::before {
  content: '•';
  position: absolute;
  left: 0;
  color: var(--dsw-alias-state-warn-primary);
}
.dbr-result {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-state-success-primary);
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
}
.dbr-result__title { margin: 0; color: var(--dsw-alias-state-success-primary); font-size: 14px; line-height: 1.4; font-weight: 600; }
.dbr-result__restart { margin: 0; font-size: 13px; line-height: 1.5; font-weight: 550; }
.dbr-result__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dbr-result__list li { color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dbr-result__path {
  display: block;
  margin-top: 2px;
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.dbr-preview__title:focus,
.dbr-result__title:focus,
.dbr-alert:focus {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 3px;
}
.dbr-footnote { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.dbr-spinner {
  display: inline-block;
  flex: none;
  width: 13px;
  height: 13px;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: dbr-spin 0.75s linear infinite;
}
.dbr-spinner--large { width: 18px; height: 18px; border-width: 2px; }
@keyframes dbr-spin { to { transform: rotate(360deg); } }
.dbr-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 760px) {
  .dbr-page { padding: 20px 16px 40px; }
  .dbr-card { padding: 16px; }
  .dbr-stats, .dbr-preview__stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dbr-fields { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .dbr-spinner { animation: none; border-right-color: currentColor; opacity: 0.6; }
  .dbr-btn { transition: none; }
}
`

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return `${bytes} B`
      const units = ['KB', 'MB', 'GB']
      let value = bytes / 1024
      let index = 0
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024
        index += 1
      }
      return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`
    }

    function formatDate(value) {
      if (typeof value !== 'string') return ''
      try {
        return new Date(value).toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      } catch {
        return value
      }
    }

    function formatCount(value) {
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : '—'
    }

    function errorMessage(t, error) {
      const code = error && typeof error === 'object' ? error.code : undefined
      const message = error && typeof error === 'object' && typeof error.message === 'string' ? error.message : ''
      switch (code) {
        case 'password-required': return t('error.passwordRequired')
        case 'bad-password': return t('error.badPassword')
        case 'password-too-short': return t('error.passwordTooShort')
        case 'archive-too-large':
        case 'backup-too-large':
        case 'request-too-large': return t('error.tooLarge')
        case 'preview-expired': return t('error.previewExpired')
        case 'invalid-archive':
        case 'unsupported-archive':
        case 'checksum-mismatch': return t('error.invalidArchive')
        case 'forbidden': return t('error.forbidden')
        case 'plugin-install-failed':
        case 'plugin-manager-unavailable':
        case 'plugin-inventory-failed':
        case 'rollback-failed':
        case 'history-restore-failed':
        case 'credentials-restore-failed':
        case 'credentials-unavailable':
        case 'config-restore-failed': return message || t('error.generic')
        default: return message || t('error.generic')
      }
    }

    function ArchiveMark({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block' },
      },
      h('path', { d: 'M4 8.5h16v9.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8.5Z' }),
      h('path', { d: 'M6.5 8.5V6.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2' }),
      h('path', { d: 'M12 11v5.5' }),
      h('path', { d: 'm9.5 14 2.5 2.5 2.5-2.5' }))
    }

    function SidebarIcon({ size = 16 }) {
      return h(ArchiveMark, { size: typeof size === 'number' ? size : 16 })
    }

    function Spinner({ large = false }) {
      return h('span', { className: large ? 'dbr-spinner dbr-spinner--large' : 'dbr-spinner', 'aria-hidden': true })
    }

    function readFileAsBase64(file, t) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const text = typeof reader.result === 'string' ? reader.result : ''
          const comma = text.indexOf(',')
          if (comma < 0) reject(new Error(t('error.fileRead')))
          else resolve(text.slice(comma + 1))
        }
        reader.onerror = () => reject(new Error(t('error.fileRead')))
        reader.readAsDataURL(file)
      })
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }

    function filenameFromDisposition(value) {
      if (typeof value !== 'string') return null
      const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(value)
      if (!match) return null
      try {
        return decodeURIComponent(match[1])
      } catch {
        return match[1]
      }
    }

    function fallbackFilename() {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      return `dsh-backup-${stamp}.zip`
    }

    async function responseError(response, t) {
      try {
        const data = await response.json()
        return errorMessage(t, data && data.error)
      } catch {
        return t('error.generic')
      }
    }

    function InfoStat({ label, value, hint }) {
      return h('div', { className: 'dbr-stat' },
        h('span', { className: 'dbr-stat__label' }, label),
        h('span', { className: 'dbr-stat__value' }, value),
        hint ? h('span', { className: 'dbr-stat__hint' }, hint) : null)
    }

    function PreviewStat({ label, value }) {
      return h('div', { className: 'dbr-preview__stat' },
        h('span', { className: 'dbr-preview__stat-label' }, label),
        h('span', { className: 'dbr-preview__stat-value' }, value))
    }

    function BackupRestorePanel({ t }) {
      const [info, setInfo] = React.useState({ status: 'loading' })
      const [includeHistory, setIncludeHistory] = React.useState(true)
      const [includeCredentials, setIncludeCredentials] = React.useState(true)
      const [password, setPassword] = React.useState('')
      const [confirmPassword, setConfirmPassword] = React.useState('')
      const [backingUp, setBackingUp] = React.useState(false)
      const [backupError, setBackupError] = React.useState(null)
      const [backupDone, setBackupDone] = React.useState(null)
      const fileInputRef = React.useRef(null)
      const [file, setFile] = React.useState(null)
      const [restorePassword, setRestorePassword] = React.useState('')
      const [reviewing, setReviewing] = React.useState(false)
      const [preview, setPreview] = React.useState(null)
      const [optHistory, setOptHistory] = React.useState(true)
      const [optCredentials, setOptCredentials] = React.useState(true)
      const [applying, setApplying] = React.useState(false)
      const [restoreError, setRestoreError] = React.useState(null)
      const [restoreDone, setRestoreDone] = React.useState(null)
      const previewHeadingRef = React.useRef(null)
      const resultHeadingRef = React.useRef(null)
      const errorAlertRef = React.useRef(null)
      const backupErrorRef = React.useRef(null)
      const knownNoApiKeys = info.status === 'ready' && info.data && info.data.counts && info.data.counts.apiKeys === 0

      async function refreshInfo() {
        setInfo({ status: 'loading' })
        try {
          const response = await fetch('/api/backup-restore/info', { method: 'GET', headers: { Accept: 'application/json' } })
          const data = await response.json().catch(() => null)
          if (!response.ok || !data || !data.ok) {
            setInfo({ status: 'error' })
            return
          }
          setInfo({ status: 'ready', data })
        } catch {
          setInfo({ status: 'error' })
        }
      }

      React.useEffect(() => {
        refreshInfo()
      }, [])

      React.useEffect(() => {
        if (preview && previewHeadingRef.current) previewHeadingRef.current.focus()
      }, [preview ? preview.token : null])

      React.useEffect(() => {
        if (restoreDone && resultHeadingRef.current) resultHeadingRef.current.focus()
      }, [restoreDone])

      React.useEffect(() => {
        if (restoreError && errorAlertRef.current) errorAlertRef.current.focus()
      }, [restoreError])

      React.useEffect(() => {
        if (backupError && backupErrorRef.current) backupErrorRef.current.focus()
      }, [backupError])

      async function cancelPreview(token) {
        if (!token) return
        try {
          await fetch('/api/backup-restore/cancel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          })
        } catch {}
      }

      async function handleBackup() {
        if (backingUp) return
        setBackupError(null)
        setBackupDone(null)
        const needsPassword = includeCredentials && !knownNoApiKeys
        if (needsPassword) {
          if (Array.from(password).length < 4) {
            setBackupError(t('backup.password.tooShort'))
            return
          }
          if (password !== confirmPassword) {
            setBackupError(t('backup.password.mismatch'))
            return
          }
        }
        setBackingUp(true)
        try {
          const response = await fetch('/api/backup-restore/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/zip, application/json' },
            body: JSON.stringify({ includeHistory, includeCredentials, password: needsPassword ? password : undefined }),
          })
          if (!response.ok) throw new Error(await responseError(response, t))
          const blob = await response.blob()
          const filename = filenameFromDisposition(response.headers.get('Content-Disposition')) || fallbackFilename()
          downloadBlob(blob, filename)
          setBackupDone({ filename, size: blob.size })
          setPassword('')
          setConfirmPassword('')
          refreshInfo()
        } catch (error) {
          setBackupError(error instanceof TypeError ? t('error.network') : (error && error.message ? error.message : t('error.generic')))
        } finally {
          setBackingUp(false)
        }
      }

      async function handleFileChange(event) {
        const input = event.target
        const selected = input.files && input.files[0] ? input.files[0] : null
        input.value = ''
        if (preview) {
          await cancelPreview(preview.token)
          setPreview(null)
        }
        setRestoreError(null)
        setRestoreDone(null)
        if (!selected) {
          setFile(null)
          return
        }
        if (selected.size > MAX_ARCHIVE_BYTES) {
          setFile(null)
          setRestoreError({ message: t('restore.tooLarge') })
          return
        }
        setFile({ file: selected, name: selected.name, size: selected.size })
      }

      async function handleReview() {
        if (!file || reviewing || applying) return
        setReviewing(true)
        setRestoreError(null)
        setRestoreDone(null)
        if (preview) {
          await cancelPreview(preview.token)
          setPreview(null)
        }
        try {
          const archiveBase64 = await readFileAsBase64(file.file, t)
          const response = await fetch('/api/backup-restore/preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ archiveBase64, password: restorePassword.length > 0 ? restorePassword : undefined }),
          })
          const data = await response.json().catch(() => null)
          if (!response.ok || !data || !data.ok) throw new Error(errorMessage(t, data && data.error))
          setPreview({ token: data.token, data: data.preview })
          setOptHistory(Boolean(data.preview && data.preview.hasHistory))
          setOptCredentials(Boolean(data.preview && data.preview.hasCredentials))
        } catch (error) {
          setPreview(null)
          setRestoreError({ message: error instanceof TypeError ? t('error.network') : (error && error.message ? error.message : t('error.generic')) })
        } finally {
          setReviewing(false)
        }
      }

      async function handleApply() {
        if (!preview || applying) return
        const current = preview
        setApplying(true)
        setRestoreError(null)
        setRestoreDone(null)
        try {
          const response = await fetch('/api/backup-restore/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: current.token,
              includeHistory: Boolean(optHistory && current.data.hasHistory),
              includeCredentials: Boolean(optCredentials && current.data.hasCredentials),
            }),
          })
          const data = await response.json().catch(() => null)
          if (!response.ok || !data || !data.ok) {
            const serverError = data && data.error
            const failure = new Error(errorMessage(t, serverError))
            failure.rollback = serverError && serverError.details ? serverError.details.rollbackBackup : undefined
            throw failure
          }
          setRestoreDone(data)
          setPreview(null)
          setRestorePassword('')
          setFile(null)
          refreshInfo()
        } catch (error) {
          setPreview(null)
          setRestoreError({
            message: error instanceof TypeError ? t('error.network') : (error && error.message ? error.message : t('error.generic')),
            rollback: error && error.rollback,
          })
        } finally {
          setApplying(false)
        }
      }

      async function handleCancelPreview() {
        if (applying) return
        if (preview) await cancelPreview(preview.token)
        setPreview(null)
        setRestoreError(null)
      }

      function handleAnotherBackup() {
        if (fileInputRef.current) fileInputRef.current.value = ''
        setFile(null)
        setPreview(null)
        setRestoreDone(null)
        setRestoreError(null)
        setRestorePassword('')
      }

      function renderInfo() {
        const data = info.status === 'ready' ? info.data : null
        return h('section', { className: 'dbr-card', 'aria-labelledby': 'dbr-info-title' },
          h('div', { className: 'dbr-info-head' },
            h('h2', { className: 'dbr-info-title', id: 'dbr-info-title' }, t('info.title')),
            data ? h('span', { className: 'dbr-info-profile' }, t('info.profile', { profile: data.profileName || '—' })) : null),
          info.status === 'loading' ? h('div', { className: 'dbr-loading', role: 'status', 'aria-live': 'polite' },
            h(Spinner, { large: true }), t('info.loading'))
            : info.status === 'error' ? h('div', { className: 'dbr-alert dbr-alert--error', role: 'alert' },
              h('span', { className: 'dbr-alert__title' }, t('info.error')),
              h('div', { className: 'dbr-actions' },
                h('button', { type: 'button', className: 'dbr-btn', onClick: () => { refreshInfo() } }, t('info.retry'))))
              : h('div', { className: 'dbr-stats' },
                h(InfoStat, {
                  label: t('stat.version'),
                  value: data.dshVersion || '—',
                  hint: t('stat.versionHint', { profile: data.profileName || '—' }),
                }),
                h(InfoStat, {
                  label: t('stat.sessions'),
                  value: formatCount(data.counts.sessions),
                  hint: t('stat.sessionsHint', { size: formatBytes(data.counts.sessionBytes) }),
                }),
                h(InfoStat, {
                  label: t('stat.attachments'),
                  value: formatCount(data.counts.attachments),
                  hint: t('stat.attachmentsHint', { size: formatBytes(data.counts.attachmentBytes) }),
                }),
                h(InfoStat, {
                  label: t('stat.apiKeys'),
                  value: data.counts.apiKeys === null ? t('stat.unavailable') : formatCount(data.counts.apiKeys),
                  hint: t('stat.apiKeysHint'),
                }),
                h(InfoStat, {
                  label: t('stat.agents'),
                  value: formatCount(data.counts.agentPresets),
                  hint: t('stat.agentsHint'),
                }),
                h(InfoStat, {
                  label: t('stat.subagents'),
                  value: formatCount(data.counts.subagentTools),
                  hint: t('stat.subagentsHint'),
                })))
      }

      function renderBackup() {
        return h('section', { className: 'dbr-card', 'aria-labelledby': 'dbr-backup-title' },
          h('div', { className: 'dbr-card__head' },
            h('h2', { className: 'dbr-card__title', id: 'dbr-backup-title' }, t('backup.title')),
            h('p', { className: 'dbr-card__desc' }, t('backup.description'))),
          h('div', { className: 'dbr-form' },
            h('p', { className: 'dbr-hint' }, t('backup.subagentIncluded')),
            h('label', { className: 'dbr-check' },
              h('input', { type: 'checkbox', checked: includeHistory, onChange: event => { setIncludeHistory(event.target.checked) }, disabled: backingUp }),
              h('span', { className: 'dbr-check__body' },
                h('span', { className: 'dbr-check__title' }, t('backup.history')),
                h('span', { className: 'dbr-check__help' }, t('backup.history.help')))),
            h('label', { className: 'dbr-check' },
              h('input', { type: 'checkbox', checked: includeCredentials, onChange: event => { setIncludeCredentials(event.target.checked) }, disabled: backingUp }),
              h('span', { className: 'dbr-check__body' },
                h('span', { className: 'dbr-check__title' }, t('backup.credentials')),
                h('span', { className: 'dbr-check__help' }, t('backup.credentials.help')))),
            includeCredentials && !knownNoApiKeys ? h('div', { className: 'dbr-fields' },
              h('label', { className: 'dbr-field' },
                h('span', { className: 'dbr-field__label' }, t('backup.password')),
                h('input', {
                  className: 'dbr-input',
                  type: 'password',
                  value: password,
                  onChange: event => { setPassword(event.target.value) },
                  placeholder: t('backup.password.placeholder'),
                  disabled: backingUp,
                  autoComplete: 'new-password',
                  'aria-describedby': 'dbr-backup-password-help',
                })),
              h('label', { className: 'dbr-field' },
                h('span', { className: 'dbr-field__label' }, t('backup.password.confirm')),
                h('input', {
                  className: 'dbr-input',
                  type: 'password',
                  value: confirmPassword,
                  onChange: event => { setConfirmPassword(event.target.value) },
                  placeholder: t('backup.password.confirmPlaceholder'),
                  disabled: backingUp,
                  autoComplete: 'new-password',
                }))) : null,
            includeCredentials && !knownNoApiKeys ? h('p', { className: 'dbr-hint dbr-hint--warn', id: 'dbr-backup-password-help' }, t('backup.password.help')) : null,
            includeCredentials && knownNoApiKeys ? h('p', { className: 'dbr-hint' }, t('backup.noApiKeys')) : null,
            backupError ? h('div', { className: 'dbr-alert dbr-alert--error', role: 'alert', tabIndex: -1, ref: backupErrorRef },
              h('span', { className: 'dbr-alert__title' }, backupError)) : null,
            backupDone ? h('div', { className: 'dbr-alert', role: 'status', 'aria-live': 'polite' },
              h('span', { className: 'dbr-alert__title' }, t('backup.ready', { filename: backupDone.filename, size: formatBytes(backupDone.size) }))) : null,
            h('div', { className: 'dbr-actions' },
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn--primary',
                onClick: handleBackup,
                'aria-disabled': backingUp ? true : undefined,
                'aria-busy': backingUp ? true : undefined,
              }, backingUp ? h(Spinner) : null, t(backingUp ? 'backup.working' : 'backup.submit')))))
      }

      function renderRestore() {
        const pv = preview ? preview.data : null
        const warnings = pv && Array.isArray(pv.warnings) ? pv.warnings : []
        return h('section', { className: 'dbr-card', 'aria-labelledby': 'dbr-restore-title' },
          h('div', { className: 'dbr-card__head' },
            h('h2', { className: 'dbr-card__title', id: 'dbr-restore-title' }, t('restore.title')),
            h('p', { className: 'dbr-card__desc' }, t('restore.description'))),
          h('div', { className: 'dbr-form' },
            h('div', { className: 'dbr-file' },
              h('input', {
                ref: fileInputRef,
                type: 'file',
                accept: '.zip,application/zip',
                onChange: handleFileChange,
                style: { display: 'none' },
              }),
              h('button', {
                type: 'button',
                className: 'dbr-btn',
                onClick: () => { if (!reviewing && !applying && fileInputRef.current) fileInputRef.current.click() },
                'aria-disabled': reviewing || applying ? true : undefined,
              }, file ? t('restore.changeFile') : t('restore.chooseFile')),
              h('div', { className: 'dbr-file__text' },
                h('span', { className: 'dbr-file__name' }, file ? file.name : t('restore.noFile')),
                file ? h('span', { className: 'dbr-file__meta' }, `${formatBytes(file.size)} · ${t('restore.limit')}`) : h('span', { className: 'dbr-file__meta' }, t('restore.limit')))),
            h('label', { className: 'dbr-field' },
              h('span', { className: 'dbr-field__label' }, t('restore.password')),
              h('input', {
                className: 'dbr-input',
                type: 'password',
                value: restorePassword,
                onChange: event => { setRestorePassword(event.target.value) },
                placeholder: t('restore.password.placeholder'),
                disabled: reviewing || applying || Boolean(preview),
                autoComplete: 'off',
              })),
            restoreError ? h('div', { className: 'dbr-alert dbr-alert--error', role: 'alert', tabIndex: -1, ref: errorAlertRef },
              h('span', { className: 'dbr-alert__title' }, restoreError.message),
              restoreError.rollback ? h('span', { className: 'dbr-alert__text' }, t('restore.error.afterFailure')) : null,
              restoreError.rollback ? h('span', { className: 'dbr-alert__text' }, t('restore.result.rollback', { path: restoreError.rollback })) : null) : null,
            !pv && !restoreDone ? h('div', { className: 'dbr-actions' },
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn--primary',
                onClick: handleReview,
                'aria-disabled': !file || reviewing || applying ? true : undefined,
                'aria-busy': reviewing ? true : undefined,
              }, reviewing ? h(Spinner) : null, t(reviewing ? 'restore.reviewing' : 'restore.review'))) : null,
            pv ? h('div', { className: 'dbr-preview' },
              h('div', { className: 'dbr-preview__head' },
                h('div', null,
                  h('h3', { className: 'dbr-preview__title', ref: previewHeadingRef, tabIndex: -1 }, t('restore.preview.title')),
                  h('p', { className: 'dbr-preview__meta' },
                    t('restore.preview.created', { date: formatDate(pv.createdAt) }) + ' · ' + t('restore.preview.source', { profile: pv.profileName || '—', platform: `${pv.platform || '—'}/${pv.arch || '—'}` })))),
              h('div', { className: 'dbr-preview__stats' },
                h(PreviewStat, { label: t('restore.preview.sessions'), value: formatCount(pv.counts.sessions) }),
                h(PreviewStat, { label: t('restore.preview.attachments'), value: formatCount(pv.counts.attachments) }),
                h(PreviewStat, { label: t('restore.preview.plugins'), value: formatCount(pv.plugins ? pv.plugins.length : pv.counts.plugins) }),
                h(PreviewStat, { label: t('restore.preview.apiKeys'), value: formatCount(pv.counts.apiKeys) })),
              h('div', { className: 'dbr-rules' },
                h('h4', { className: 'dbr-rules__title' }, t('restore.rules.title')),
                h('ul', { className: 'dbr-rules__list' },
                  h('li', null, t('restore.rules.settings')),
                  h('li', null, t('restore.rules.plugins')),
                  h('li', null, t('restore.rules.history')))),
              h('div', { className: 'dbr-options' },
                h('h4', { className: 'dbr-options__title' }, t('restore.options.title')),
                pv.hasHistory ? h('label', { className: 'dbr-check' },
                  h('input', { type: 'checkbox', checked: optHistory, onChange: event => { setOptHistory(event.target.checked) }, disabled: applying }),
                  h('span', { className: 'dbr-check__body' }, h('span', { className: 'dbr-check__title' }, t('restore.options.history', { sessions: pv.counts.sessions, attachments: pv.counts.attachments }))))
                  : h('p', { className: 'dbr-hint' }, t('restore.options.none')),
                pv.hasCredentials ? h('div', null,
                  h('label', { className: 'dbr-check' },
                    h('input', { type: 'checkbox', checked: optCredentials, onChange: event => { setOptCredentials(event.target.checked) }, disabled: applying }),
                    h('span', { className: 'dbr-check__body' }, h('span', { className: 'dbr-check__title' }, t('restore.options.credentials', { count: pv.counts.apiKeys })))),
                  h('p', { className: 'dbr-hint', style: { marginLeft: '25px' } }, t('restore.options.keys')),
                  h('div', { className: 'dbr-keys' }, ...pv.apiKeyNames.map(name => h('span', { className: 'dbr-key', key: name }, name))))
                  : h('p', { className: 'dbr-hint' }, t('restore.options.noCredentials'))),
              warnings.length > 0 ? h('div', { className: 'dbr-warnings' },
                h('h4', { className: 'dbr-warnings__title' }, t('restore.warnings.title')),
                h('ul', { className: 'dbr-warnings__list' }, warnings.map((message, index) => h('li', { key: index }, message)))) : null,
              h('div', { className: 'dbr-actions' },
                h('button', {
                  type: 'button',
                  className: 'dbr-btn dbr-btn--primary',
                  onClick: handleApply,
                  'aria-disabled': applying ? true : undefined,
                  'aria-busy': applying ? true : undefined,
                }, applying ? h(Spinner) : null, t(applying ? 'restore.applying' : 'restore.apply')),
                h('button', {
                  type: 'button',
                  className: 'dbr-btn',
                  onClick: handleCancelPreview,
                  'aria-disabled': applying ? true : undefined,
                }, t('restore.cancel'))),
              applying ? h('p', { className: 'dbr-hint', role: 'status', 'aria-live': 'polite' }, t('restore.applyingNote')) : null) : null,
            restoreDone ? h('div', { className: 'dbr-result', role: 'status', 'aria-live': 'polite' },
              h('h3', { className: 'dbr-result__title', ref: resultHeadingRef, tabIndex: -1 }, t('restore.result.title')),
              h('p', { className: 'dbr-result__restart' }, t('restore.result.restart')),
              h('ul', { className: 'dbr-result__list' },
                restoreDone.plugins ? h('li', null, t('restore.result.plugins', {
                  installed: restoreDone.plugins.filter(plugin => plugin.status === 'installed').length,
                  skipped: restoreDone.plugins.filter(plugin => plugin.status !== 'installed').length,
                })) : null,
                restoreDone.history ? h('li', null, t('restore.result.history', {
                  sessions: restoreDone.history.sessionsCopied,
                  attachments: restoreDone.history.attachmentsCopied,
                  skippedSessions: restoreDone.history.sessionsSkipped,
                  skippedAttachments: restoreDone.history.attachmentsSkipped,
                })) : null,
                restoreDone.history && restoreDone.history.workspacesAdded ? h('li', null, t('restore.result.workspaces', { count: restoreDone.history.workspacesAdded })) : null,
                restoreDone.credentials ? h('li', null, t('restore.result.credentials', { count: restoreDone.credentials.restored })) : null,
                restoreDone.config && restoreDone.config.profilePatch ? h('li', null, t('restore.result.config')) : null,
                restoreDone.config && restoreDone.config.subagentSettings ? h('li', null, t('restore.result.subagentSettings')) : null,
                restoreDone.config && restoreDone.config.agentPresets > 0 ? h('li', null, t('restore.result.agentPresets', { count: restoreDone.config.agentPresets })) : null),
              restoreDone.rollbackBackup ? h('span', { className: 'dbr-result__path' }, t('restore.result.rollback', { path: restoreDone.rollbackBackup })) : null,
              restoreDone.warnings && restoreDone.warnings.length > 0 ? h('div', { className: 'dbr-warnings' },
                h('h4', { className: 'dbr-warnings__title' }, t('restore.result.warnings')),
                h('ul', { className: 'dbr-warnings__list' }, restoreDone.warnings.map((message, index) => h('li', { key: index }, message)))) : null,
              h('div', { className: 'dbr-actions' },
                h('button', { type: 'button', className: 'dbr-btn', onClick: handleAnotherBackup }, t('restore.result.another')))) : null))
      }

      return h('div', { className: 'dbr-page', 'data-dbr-page': '' },
        h('style', null, CSS),
        h('div', { className: 'dbr-inner' },
          h('header', null,
            h('h1', { className: 'dbr-title' }, t('title')),
            h('p', { className: 'dbr-subtitle' }, t('subtitle'))),
          renderInfo(),
          renderBackup(),
          renderRestore(),
          h('p', { className: 'dbr-footnote' }, t('security'))))
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'backup-restore: dictionaries')
      const t = ctx.locale.bind(NS)
      ctx.effect(function* () {
        yield ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ t }),
        }, BackupRestorePanel))
        yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 40,
          label: () => t('sidebar.label'),
          locale: NS,
        }, SidebarIcon))
      }, 'backup-restore: sidebar and page slots')
    }

    return { inject, apply }
  },
})
