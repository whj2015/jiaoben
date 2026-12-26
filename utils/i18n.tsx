import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { Language } from '../types';
import { getStoredLanguage, setStoredLanguage, isSupportedLanguage } from './settingsStorage';
import { AppError, ErrorCodes } from './errors';

export const translations = {
  [Language.EN]: {
    appTitle: 'EdgeGenius - AI Script Manager',
    navMyScripts: 'Scripts',
    navNewScript: 'Create',
    navSettings: 'Settings',
    
    // Script List
    installedScripts: 'Your Scripts',
    noScripts: 'No scripts found.',
    matches: 'Matches',
    edit: 'Edit',
    delete: 'Delete',
    confirmDelete: 'Are you sure you want to delete this script?',
    deleteFromCloud: 'Also delete from cloud',
    cloudScript: 'Cloud Script',
    import: 'Import',
    exportBackup: 'Backup',
    dragDropTip: 'Drag & Drop .js or .json files here',
    importSuccess: 'Successfully imported {{count}} scripts',
    importError: 'Import failed: ',
    deleteError: 'Failed to delete script: ',
    scriptErrEmpty: 'Script content is empty.',
    scriptErrTooLarge: 'Script exceeds the 1MB size limit.',
    scriptErrMetadata: 'Missing a valid UserScript header (// ==UserScript== ... // ==/UserScript==).',
    scriptErrExtension: 'Unsupported file extension; only .js, .ts and .mjs are allowed.',
    scriptErrInvalidCode: 'Script code failed validation.',
    scriptErrDownloadFailed: 'Failed to download file content.',
    scriptErrEmptyFile: 'File content is empty.',
    loadError: 'Failed to load scripts: ',
    toggleError: 'Failed to switch script state: ',
    deletedNamed: 'Deleted "{{name}}"',
    noDescription: 'No description provided',
    loading: 'Loading...',
    searchPlaceholder: 'Search scripts...',
    noSearchResults: 'No matching scripts',
    tryDifferentSearch: 'Try a different keyword',

    // Tab Manager

    // Editor
    editorEdit: 'Edit Script',
    editorNew: 'New Script',
    save: 'Save',
    failedToSave: 'Failed to save.',
    storageQuotaExceeded: 'Storage quota exceeded. Delete old scripts or history and try again.',
    promptPlaceholder: 'Describe functionality...',
    promptUpdatePlaceholder: 'Describe changes...',
    aiError: 'AI Error',
    apiKeyMissing: 'Missing API Key',
    aiGenerating: 'AI Generating...',
    lines: 'lines',
    viewProgress: 'View',
    globalContext: 'Global',
    exportScript: 'Export File',
    untitledScript: 'Untitled Script',
    customScriptDescription: 'User custom script',
    unsaved: 'Unsaved',
    unsavedChangesConfirm: 'You have unsaved changes. Leave anyway?',
    insertHeader: 'Insert Header',
    missingHeaderHint: 'Missing ==UserScript== header',
    copyCode: 'Copy code',
    copied: 'Copied',
    toggleWrap: 'Toggle word wrap',
    securityCheck: 'Security check',
    riskLow: 'Low risk',
    riskMedium: 'Medium risk',
    riskHigh: 'High risk',
    externalDomains: 'External domains',
    noSecurityIssues: 'No risky permissions or operations detected.',
    modeNew: 'New',
    modeUpdate: 'Update',
    aiReviewReady: 'AI code ready',
    aiAcceptSave: 'Apply & Save',
    savedRefreshHint: 'Saved. Refresh the page to apply changes.',
    aiPreviewReadonly: 'Generating · read-only preview',
    syncConflictTitle: 'Cloud scripts differ from local edits',
    syncConflictDesc: 'Continuing will overwrite your local changes with the cloud version.',
    syncConflictMeta: 'local v{{local}} → cloud v{{cloud}} · +{{added}} -{{removed}}',
    syncConflictOverwrite: 'Overwrite with cloud',
    syncConflictSkip: 'Keep local',
    syncConflictCancel: 'Cancel',
    syncConflictSkipped: 'skipped (kept local changes)',
    aiRevert: 'Revert',
    aiDiff: 'Diff',
    aiStop: 'Stop',
    aiGenerate: 'Generate',
    aiShortcutHint: 'Enter to send · Shift+Enter newline · Ctrl+S save',
    presetDarkMode: 'Dark mode',
    presetDarkModePrompt: 'Add a toggleable dark mode button in the bottom-right corner and persist the user preference.',
    presetHideAds: 'Hide ads',
    presetHideAdsPrompt: 'Hide common ad banners, popups, and promoted sidebars on this site, supporting dynamic SPA updates.',
    presetAutoExpand: 'Auto expand',
    presetAutoExpandPrompt: 'Automatically click "Read more / Expand" buttons and remove reading overlays while preserving layout.',
    presetExportData: 'Export CSV',
    presetExportDataPrompt: 'Add an "Export CSV" button in the top-right corner to download table data as a UTF-8 CSV file.',
    
    // History
    history: 'History',
    restoreConfirm: 'Discard changes and restore?',
    noHistory: 'No history.',
    compareChanges: 'Compare',
    restoreThis: 'Restore',
    close: 'Close',
    historyCleared: 'Cleared.',
    clearHistory: 'Clear All',
    confirmClearHistory: 'Clear all history?',
    deleteVersion: 'Delete',
    confirmDeleteVersion: 'Delete this version?',
    onlyChanges: 'Diff Only',
    linesHidden: '{{count}} lines hidden',
    
    // Settings
    settingsTitle: 'Configuration',
    backToEditor: 'Back to editor',
    dataManagement: 'Data Management',
    language: 'Language',
    aiProvider: 'AI Provider',
    apiKeyPlaceholder: 'Paste Key Here',
    deepseekKeyPlaceholder: 'Paste Key Here',
    saveKey: 'Save',
    saved: 'Saved',
    devModeTitle: 'User Scripts Permission',
    devModeDesc: 'Running in compatibility injection mode; scripts may fail on sites with strict CSP. Browsers provide no API for extensions to turn on "Allow User Scripts" programmatically, so it must be enabled manually; this page jumps straight to the extension details page and rechecks automatically when you return.',
    userScriptsRecheck: 'Recheck',
    userScriptsGoEnable: 'Enable now',
    userScriptsEnablePath: 'Extension details → find "Allow User Scripts" → turn it on.',
    userScriptsEnabledToast: 'Enabled. Scripts can now run normally.',
    extensionDebug: 'Extension & Debug',
    extensionIdLabel: 'Extension ID',
    extensionIdUnavailable: 'Unavailable',
    copyExtensionId: 'Copy extension ID',
    extensionIdCopied: 'Extension ID copied',
    openExtensionManagement: 'Open extension management page',
    extensionLinkCopied: 'Link copied. Paste it into the address bar to open.',
    extensionDebugDesc: 'For unpacked installs, the extension ID is derived from the absolute path of the dist folder and may change if you move it; it stays fixed only with a signed package or a fixed key.',
    copyFailed: 'Copy failed, please copy manually.',
    
    customAI: 'Custom',
    customApiUrl: 'API URL',
    customApiKey: 'API Key',
    customModel: 'Model Name',
    getKey: 'Get Key',
    deepseekKeyGuide: 'Visit DeepSeek platform to create an API key for DeepSeek models.',
    providerMigratedHint: 'Google Gemini support was removed. Your provider has been switched to DeepSeek — add a DeepSeek API key to keep generating scripts.',
    deepseekKeyRequiredHint: 'DeepSeek is the default provider. Enter your DeepSeek API key below before generating or rewriting scripts.',
    customAIGuide: 'Enter any OpenAI-compatible API endpoint. Supports GPT, Claude, and other models.',
    customApiUrlInvalid: 'Custom API URL must use https (http is only allowed for localhost).',
    customAIFormat: 'OpenAI Compatible',
    
    goToSettings: 'Settings',
    
    githubRetry: 'Retry',
    
    gitHubSync: 'Sync Scripts',
    gitHubSyncSuccess: 'Sync completed',
    gitHubSyncError: 'Sync failed',
    gitHubCheckingRepo: 'Checking repository...',
    gitHubDownloading: 'Downloading scripts...',
    gitHubUploading: 'Uploading scripts...',
    gitHubImporting: 'Importing scripts...',
    gitHubImported: 'Imported',
    gitHubUploaded: 'Uploaded',
    gitHubSkipped: 'Skipped',
    gitHubErrors: 'Errors',
    gitHubRepoCreated: 'Repository created',
    sync: 'Sync',
    logout: 'Sign out',
    startSync: 'Start Sync',
    syncAgain: 'Sync again',
    profile: 'Profile',
    confirmLogout: 'Are you sure you want to sign out?',
    cancel: 'Cancel',
    confirm: 'Confirm',
    discardChanges: 'Discard unsaved changes',
    
    // GitHub Token
    gitHubTokenRequired: 'GitHub Personal Access Token Required',
    gitHubTokenDesc: 'Token is used to securely access your GitHub repository, permissions are limited to script sync',
    gitHubConnectDesc: 'Connect to automatically create a private repository for script sync',
    gitHubTokenEmpty: 'Please enter Token',
    gitHubTokenInvalid: 'Token validation failed',
    gitHubCreatingRepo: 'Creating repository...',
    gitHubUploadingScripts: 'Uploading local scripts...',
    gitHubDownloadFailed: 'Download failed',
    gitHubNotLoggedIn: 'GitHub is not logged in. Please sign in from Settings.',
    gitHubRateLimited: 'GitHub API rate limit exceeded. Please try again later.',
    gitHubNetworkError: 'Network error. Please check your connection and try again.',
    gitHubRequestTimeout: 'GitHub request timed out. Please try again.',
    cloudDeleteFailed: 'Failed to delete from cloud; the local script was kept. Please retry: ',
    
    // Cloud
    cloud: 'Cloud',
    
    // Security
    securityDangerousScript: 'This script contains potentially dangerous operations',
    securityDangerWarning: 'This script contains potentially dangerous operations: {{descriptions}}. Make sure the source is trustworthy.',
    securityPermissionWarning: 'This script requires the following permissions: {{descriptions}}',
    securityEval: 'Uses eval() to execute code dynamically',
    securityNewFunction: 'Uses the Function constructor to execute code dynamically',
    securityCookie: 'Reads or modifies cookies',
    securityStorage: 'Reads or writes local storage',
    securityNetwork: 'Performs network requests',
    securityGmXhr: 'Uses GM_xmlhttpRequest for cross-origin requests',
    securityDocumentWrite: 'Uses document.write to modify the page',
    securityInnerHtml: 'Assigns innerHTML (possible XSS)',
    securityOuterHtml: 'Assigns outerHTML (possible XSS)',
    securityNotification: 'Requests notification permission',
    securityGeolocation: 'Accesses geolocation',
    securityMedia: 'Accesses camera or microphone',
    securityWebSocket: 'Opens a WebSocket connection',
    securityWindowOpen: 'Opens a new window',
    securityBase64: 'Uses Base64 encoding or decoding',
    saveCancelled: 'Save cancelled',
    
    // Error Boundary
    errorBoundaryTitle: 'Something went wrong',
    errorBoundaryMessage: 'An unexpected error occurred. Please try again.',
    errorBoundaryDetails: 'Error Details',
    errorBoundaryRetry: 'Try Again',
    
    // AI Progress
    aiGeneratingProgress: 'AI is generating...',
    aiGenerateComplete: 'Generation complete',
    aiGenerateFailed: 'Generation failed',
    aiGenerateCancelled: 'Cancelled',
    aiGenerateTimeout: 'Generation timeout',
    aiUserCancelled: 'User cancelled',

    // Accessibility & UI labels
    closeNotification: 'Close notification',
    enableScript: 'Enable script',
    disableScript: 'Disable script',
    scriptCodeEditor: 'Script code editor',
    aiPromptInput: 'AI prompt input',
    cancelAIGeneration: 'Cancel AI generation',
    generateWithAI: 'Generate with AI',
    personalAccessToken: 'Personal Access Token',
    createToken: 'Create Token',
    tokenScopeHint: 'Requires repo and user scopes',
    verifying: 'Verifying...',
    connectGitHub: 'Connect GitHub',

    // Service error messages
    unknownError: 'Unknown error',
    errInvalidScriptName: 'Invalid script name.',
    errInvalidScriptCode: 'Invalid script code or size exceeds limit.',
    errTooManyScripts: 'Too many scripts. Delete some scripts and try again.',
    errDeleteScript: 'Failed to delete script.',
    errToggleScript: 'Failed to switch script state.',
    errClearHistory: 'Failed to clear history.',
    errDeleteVersion: 'Failed to delete version.',
    errExportScript: 'Failed to export script.',
    errExportBackup: 'Failed to export backup.',
    errNoFile: 'No file provided.',
    errFileTooLarge: 'File too large.',
    errInvalidFileContent: 'Invalid file content.',
    errReadFile: 'Failed to read file.',
    errTokenRequired: 'Token is required.',
    errCreateRepo: 'Failed to create repository.',
    errUploadScripts: 'Failed to upload scripts.',
    errBase64: 'Base64 encode/decode failed.',
    errEncryptionFailed: 'Encryption failed.',
    errUnsupportedProvider: 'Unsupported AI provider.',
    errInvalidRequirement: 'Invalid requirement.',
    errInvalidMessage: 'Invalid message.',
    errNoResponseBody: 'No response body.',
    errCustomUrlProtocol: 'Custom API URL must be http or https.',
    errStorage: 'Storage operation failed.',
    errValidation: 'Validation failed.',
    errAiApi: 'AI request failed.',
    errScript: 'Script operation failed.',
    errGitHubApi: 'GitHub request failed.'
  },
  [Language.ZH_CN]: {
    appTitle: 'EdgeGenius - AI脚本管理器',
    navMyScripts: '脚本库',
    navNewScript: '新建',
    navSettings: '设置',
    
    installedScripts: '已安装脚本',
    noScripts: '暂无脚本',
    matches: '匹配',
    edit: '编辑',
    delete: '删除',
    confirmDelete: '确定删除此脚本？',
    deleteFromCloud: '同时删除云端保存的脚本',
    cloudScript: '云端脚本',
    import: '导入',
    exportBackup: '备份',
    dragDropTip: '拖拽 .js 或 .json 文件到此处',
    importSuccess: '成功导入 {{count}} 个脚本',
    importError: '导入失败：',
    deleteError: '删除脚本失败：',
    scriptErrEmpty: '脚本内容不能为空。',
    scriptErrTooLarge: '脚本大小超过 1MB 限制。',
    scriptErrMetadata: '缺少有效的 UserScript 头部（// ==UserScript== ... // ==/UserScript==）。',
    scriptErrExtension: '不支持的文件扩展名，仅允许 .js、.ts、.mjs。',
    scriptErrInvalidCode: '脚本代码未通过校验。',
    scriptErrDownloadFailed: '无法获取文件内容。',
    scriptErrEmptyFile: '文件内容为空。',
    loadError: '加载脚本失败：',
    toggleError: '切换脚本状态失败：',
    deletedNamed: '已删除「{{name}}」',
    noDescription: '暂无描述',
    loading: '加载中...',
    searchPlaceholder: '搜索脚本...',
    noSearchResults: '未找到匹配的脚本',
    tryDifferentSearch: '尝试其他搜索词',

    // Tab Manager

    editorEdit: '编辑脚本',
    editorNew: '新建脚本',
    save: '保存',
    failedToSave: '保存失败',
    storageQuotaExceeded: '存储空间不足，请删除部分脚本或历史记录后重试。',
    promptPlaceholder: '描述脚本功能...',
    promptUpdatePlaceholder: '描述修改需求...',
    aiError: 'AI 错误',
    apiKeyMissing: '缺少 API Key',
    aiGenerating: 'AI 生成中...',
    lines: '行',
    viewProgress: '查看',
    globalContext: '全局',
    exportScript: '导出文件',
    untitledScript: '无标题脚本',
    customScriptDescription: '用户自定义脚本',
    unsaved: '未保存',
    unsavedChangesConfirm: '当前有未保存的更改，确定放弃并离开吗？',
    insertHeader: '插入元数据头',
    missingHeaderHint: '缺少 ==UserScript== 元数据头',
    copyCode: '复制代码',
    copied: '已复制',
    toggleWrap: '切换自动换行',
    securityCheck: '安全检测',
    riskLow: '低风险',
    riskMedium: '中风险',
    riskHigh: '高风险',
    externalDomains: '外部域名',
    noSecurityIssues: '未检测到敏感权限或高风险操作',
    modeNew: '新建模式',
    modeUpdate: '增量更新',
    aiReviewReady: 'AI 已生成修改',
    aiAcceptSave: '应用并保存',
    savedRefreshHint: '已保存，刷新页面后生效',
    aiPreviewReadonly: '生成中 · 只读预览',
    syncConflictTitle: '云端存在同名脚本',
    syncConflictDesc: '以下脚本在云端与本地都有改动，继续将用云端版本覆盖本地内容。',
    syncConflictMeta: '本地 v{{local}} → 云端 v{{cloud}} · +{{added}} -{{removed}}',
    syncConflictOverwrite: '用云端覆盖',
    syncConflictSkip: '保留本地',
    syncConflictCancel: '取消同步',
    syncConflictSkipped: '已跳过（保留本地修改）',
    aiRevert: '撤销',
    aiDiff: '对比',
    aiStop: '停止',
    aiGenerate: '生成',
    aiShortcutHint: 'Enter 发送 · Shift+Enter 换行 · Ctrl+S 保存',
    presetDarkMode: '暗黑模式',
    presetDarkModePrompt: '为当前网页添加右下角可切换的深色护眼模式按钮，并持久化记住开关状态。',
    presetHideAds: '屏蔽广告',
    presetHideAdsPrompt: '自动识别并隐藏当前网页常见的广告横幅、弹窗和推广区域，兼容 SPA 动态加载。',
    presetAutoExpand: '自动展开',
    presetAutoExpandPrompt: '自动点击“展开全文/阅读更多”按钮并移除阅读遮罩，不破坏页面原有排版。',
    presetExportData: '导出表格',
    presetExportDataPrompt: '在页面右上角添加“导出 CSV”按钮，将页面表格数据导出为 UTF-8 CSV 文件下载。',
    
    history: '历史记录',
    restoreConfirm: '丢弃更改并恢复？',
    noHistory: '无记录',
    compareChanges: '对比',
    restoreThis: '恢复此版',
    close: '关闭',
    historyCleared: '已清空',
    clearHistory: '清空历史',
    confirmClearHistory: '确定清空所有历史？',
    deleteVersion: '删除',
    confirmDeleteVersion: '删除此版本？',
    onlyChanges: '仅差异',
    linesHidden: '隐藏 {{count}} 行',
    
    settingsTitle: '设置',
    backToEditor: '返回编辑器',
    dataManagement: '数据管理',
    language: '界面语言',
    aiProvider: 'AI 模型',
    apiKeyPlaceholder: '在此粘贴 Key',
    deepseekKeyPlaceholder: '在此粘贴 Key',
    saveKey: '保存',
    saved: '已保存',
    devModeTitle: '用户脚本权限',
    devModeDesc: '当前处于兼容注入模式，严格 CSP 的站点可能无法执行脚本。浏览器没有提供用代码直接开启「允许用户脚本」的 API，只能由你手动打开；本页可直达扩展详情页，返回时会自动复检。',
    userScriptsRecheck: '重新检测',
    userScriptsGoEnable: '去开启',
    userScriptsEnablePath: '扩展详情页 → 找到「允许用户脚本」→ 打开它。',
    userScriptsEnabledToast: '已开启，脚本可以正常运行了',
    extensionDebug: '扩展与调试',
    extensionIdLabel: '扩展 ID',
    extensionIdUnavailable: '不可用',
    copyExtensionId: '复制扩展 ID',
    extensionIdCopied: '扩展 ID 已复制',
    openExtensionManagement: '打开扩展管理页',
    extensionLinkCopied: '链接已复制，粘贴到地址栏打开',
    extensionDebugDesc: '「加载已解压」安装时，扩展 ID 由 dist 目录的绝对路径决定，移动目录后可能变化；只有打包签名或固定 key 才会永久固定。',
    copyFailed: '复制失败，请手动复制。',
    
    customAI: '自定义',
    customApiUrl: 'API 地址',
    customApiKey: 'API Key',
    customModel: '模型名称',
    getKey: '获取 Key',
    deepseekKeyGuide: '访问 DeepSeek 平台创建 API Key。',
    providerMigratedHint: 'Google Gemini 支持已移除，provider 已切换为 DeepSeek；请先填写 DeepSeek API Key 后再生成脚本。',
    deepseekKeyRequiredHint: 'DeepSeek 是默认 provider，首次使用请先在下方填写 DeepSeek API Key。',
    customAIGuide: '输入任意 OpenAI 兼容的 API 端点，支持 GPT、Claude 等模型。',
    customApiUrlInvalid: '自定义 API 地址必须使用 https（仅 localhost 允许 http）。',
    customAIFormat: 'OpenAI 兼容格式',
    
    goToSettings: '去设置',
    
    githubRetry: '重试',
    
    gitHubSync: '同步脚本',
    gitHubSyncSuccess: '同步完成',
    gitHubSyncError: '同步失败',
    gitHubCheckingRepo: '正在检查仓库...',
    gitHubDownloading: '正在下载脚本...',
    gitHubUploading: '正在上传脚本...',
    gitHubImporting: '正在导入脚本...',
    gitHubImported: '已导入',
    gitHubUploaded: '已上传',
    gitHubSkipped: '已跳过',
    gitHubErrors: '错误',
    gitHubRepoCreated: '仓库已创建',
    sync: '同步',
    logout: '登出',
    startSync: '开始同步',
    syncAgain: '再次同步',
    profile: '主页',
    confirmLogout: '确定要退出登录吗？',
    cancel: '取消',
    confirm: '确定',
    discardChanges: '放弃未保存的修改',
    
    // GitHub Token
    gitHubTokenRequired: '需要 GitHub Personal Access Token',
    gitHubTokenDesc: 'Token 用于安全访问您的 GitHub 仓库，权限仅限于脚本同步',
    gitHubConnectDesc: '连接后可自动创建私有仓库同步脚本',
    gitHubTokenEmpty: '请输入 Token',
    gitHubTokenInvalid: 'Token 验证失败',
    gitHubCreatingRepo: '正在创建仓库...',
    gitHubUploadingScripts: '正在上传本地脚本...',
    gitHubDownloadFailed: '下载失败',
    gitHubNotLoggedIn: 'GitHub 未登录，请先在设置中登录。',
    gitHubRateLimited: 'GitHub API 请求过于频繁，请稍后重试。',
    gitHubNetworkError: '网络请求失败，请检查网络连接后重试。',
    gitHubRequestTimeout: 'GitHub 请求超时，请稍后重试。',
    cloudDeleteFailed: '云端删除失败，本地脚本已保留，请重试：',
    
    // Cloud
    cloud: '云端',
    
    // Security
    securityDangerousScript: '此脚本包含潜在危险操作',
    securityDangerWarning: '此脚本包含潜在危险操作：{{descriptions}}。请确保脚本来源可信。',
    securityPermissionWarning: '此脚本需要以下权限：{{descriptions}}',
    securityEval: '使用 eval() 动态执行代码',
    securityNewFunction: '使用 Function 构造函数动态执行代码',
    securityCookie: '访问或修改 Cookie',
    securityStorage: '访问本地存储',
    securityNetwork: '发起网络请求',
    securityGmXhr: '使用 GM_xmlhttpRequest 发起跨域请求',
    securityDocumentWrite: '使用 document.write 修改页面',
    securityInnerHtml: '使用 innerHTML 可能导致 XSS',
    securityOuterHtml: '使用 outerHTML 可能导致 XSS',
    securityNotification: '请求通知权限',
    securityGeolocation: '访问地理位置',
    securityMedia: '访问摄像头/麦克风',
    securityWebSocket: '建立 WebSocket 连接',
    securityWindowOpen: '打开新窗口',
    securityBase64: '使用 Base64 编解码',
    saveCancelled: '已取消保存',
    
    // Error Boundary
    errorBoundaryTitle: '出错了',
    errorBoundaryMessage: '发生了意外错误，请重试。',
    errorBoundaryDetails: '错误详情',
    errorBoundaryRetry: '重试',
    
    // AI Progress
    aiGeneratingProgress: 'AI 正在生成...',
    aiGenerateComplete: '生成完成',
    aiGenerateFailed: '生成失败',
    aiGenerateCancelled: '已取消',
    aiGenerateTimeout: '生成超时',
    aiUserCancelled: '用户取消',

    // 可访问性与界面文案
    closeNotification: '关闭通知',
    enableScript: '启用脚本',
    disableScript: '禁用脚本',
    scriptCodeEditor: '脚本代码编辑器',
    aiPromptInput: 'AI 需求输入',
    cancelAIGeneration: '取消 AI 生成',
    generateWithAI: '使用 AI 生成',
    personalAccessToken: '个人访问令牌',
    createToken: '创建 Token',
    tokenScopeHint: '需要勾选 repo 和 user 权限',
    verifying: '验证中...',
    connectGitHub: '连接 GitHub',

    // 服务层错误提示
    unknownError: '未知错误',
    errInvalidScriptName: '脚本名称无效。',
    errInvalidScriptCode: '脚本代码无效或大小超过限制。',
    errTooManyScripts: '脚本数量过多，请删除部分脚本后重试。',
    errDeleteScript: '删除脚本失败。',
    errToggleScript: '切换脚本状态失败。',
    errClearHistory: '清空历史记录失败。',
    errDeleteVersion: '删除历史版本失败。',
    errExportScript: '导出脚本失败。',
    errExportBackup: '导出备份失败。',
    errNoFile: '未选择文件。',
    errFileTooLarge: '文件过大。',
    errInvalidFileContent: '文件内容无效。',
    errReadFile: '读取文件失败。',
    errTokenRequired: '请输入 Token。',
    errCreateRepo: '创建仓库失败。',
    errUploadScripts: '上传脚本失败。',
    errBase64: 'Base64 编解码失败。',
    errEncryptionFailed: '加密失败。',
    errUnsupportedProvider: '不支持的 AI 提供商。',
    errInvalidRequirement: '需求内容无效。',
    errInvalidMessage: '消息内容无效。',
    errNoResponseBody: '响应内容为空。',
    errCustomUrlProtocol: '自定义 API 地址必须使用 http 或 https。',
    errStorage: '存储操作失败。',
    errValidation: '校验失败。',
    errAiApi: 'AI 请求失败。',
    errScript: '脚本操作失败。',
    errGitHubApi: 'GitHub 请求失败。'
  },
  [Language.JA]: {
    appTitle: 'EdgeGenius - AIスクリプトマネージャー',
    navMyScripts: '一覧',
    navNewScript: '作成',
    navSettings: '設定',
    
    installedScripts: 'スクリプト',
    noScripts: 'スクリプトなし',
    matches: '適用',
    edit: '編集',
    delete: '削除',
    confirmDelete: '削除しますか？',
    deleteFromCloud: 'クラウドからも削除',
    cloudScript: 'クラウドスクリプト',
    import: 'インポート',
    exportBackup: 'バックアップ',
    dragDropTip: '.js または .json をドロップ',
    importSuccess: '{{count}} 件インポート成功',
    importError: '失敗：',
    deleteError: 'スクリプトの削除に失敗しました：',
    scriptErrEmpty: 'スクリプトの内容が空です。',
    scriptErrTooLarge: 'スクリプトが 1MB の上限を超えています。',
    scriptErrMetadata: '有効な UserScript ヘッダーがありません（// ==UserScript== ... // ==/UserScript==）。',
    scriptErrExtension: '未対応の拡張子です。.js / .ts / .mjs のみ使用できます。',
    scriptErrInvalidCode: 'スクリプトコードの検証に失敗しました。',
    scriptErrDownloadFailed: 'ファイル内容を取得できませんでした。',
    scriptErrEmptyFile: 'ファイルの内容が空です。',
    loadError: 'スクリプトの読み込みに失敗：',
    toggleError: 'スクリプト状態の切替に失敗：',
    deletedNamed: '「{{name}}」を削除しました',
    noDescription: '説明なし',
    loading: '読み込み中...',
    searchPlaceholder: 'スクリプトを検索...',
    noSearchResults: '一致するスクリプトがありません',
    tryDifferentSearch: '別のキーワードをお試しください',

    // Tab Manager

    editorEdit: '編集',
    editorNew: '新規',
    save: '保存',
    failedToSave: '保存失敗',
    storageQuotaExceeded: 'ストレージ容量を超えました。不要なスクリプトや履歴を削除してから再試行してください。',
    promptPlaceholder: '機能を記述...',
    promptUpdatePlaceholder: '変更内容...',
    aiError: 'AIエラー',
    apiKeyMissing: 'キー未設定',
    aiGenerating: 'AI生成中...',
    lines: '行',
    viewProgress: '表示',
    globalContext: '全体',
    exportScript: 'エクスポート',
    untitledScript: '無題のスクリプト',
    customScriptDescription: 'ユーザー定義スクリプト',
    unsaved: '未保存',
    unsavedChangesConfirm: '未保存の変更があります。破棄して閉じますか？',
    insertHeader: 'ヘッダー挿入',
    missingHeaderHint: '==UserScript== ヘッダーがありません',
    copyCode: 'コードをコピー',
    copied: 'コピー済',
    toggleWrap: '折り返し切替',
    securityCheck: 'セキュリティ',
    riskLow: '低リスク',
    riskMedium: '中リスク',
    riskHigh: '高リスク',
    externalDomains: '外部ドメイン',
    noSecurityIssues: '危険な権限や操作は検出されませんでした。',
    modeNew: '新規作成',
    modeUpdate: '差分更新',
    aiReviewReady: 'AI 生成完了',
    aiAcceptSave: '適用して保存',
    savedRefreshHint: '保存しました。ページを再読み込みすると反映されます。',
    aiPreviewReadonly: '生成中 · 読み取り専用プレビュー',
    syncConflictTitle: 'クラウドに同名スクリプトがあります',
    syncConflictDesc: '以下のスクリプトはローカルにも変更があります。続行するとクラウド版で上書きされます。',
    syncConflictMeta: 'ローカル v{{local}} → クラウド v{{cloud}} · +{{added}} -{{removed}}',
    syncConflictOverwrite: 'クラウドで上書き',
    syncConflictSkip: 'ローカルを保持',
    syncConflictCancel: '同期をキャンセル',
    syncConflictSkipped: 'スキップしました（ローカルの変更を保持）',
    aiRevert: '元に戻す',
    aiDiff: '比較',
    aiStop: '停止',
    aiGenerate: '生成',
    aiShortcutHint: 'Enter 送信 · Shift+Enter 改行 · Ctrl+S 保存',
    presetDarkMode: 'ダークモード',
    presetDarkModePrompt: '右下に切替可能なダークモードボタンを追加し、設定を保存する。',
    presetHideAds: '広告非表示',
    presetHideAdsPrompt: 'SPA動的読み込みに対応し、一般的な広告バナーやポップアップを非表示にする。',
    presetAutoExpand: '自動展開',
    presetAutoExpandPrompt: '「続きを読む」ボタンを自動クリックし、レイアウトを崩さず閲覧制限を解除する。',
    presetExportData: 'CSV出力',
    presetExportDataPrompt: '右上に「CSV出力」ボタンを追加し、表データをUTF-8 CSVでダウンロードする。',
    
    history: '履歴',
    restoreConfirm: '変更を破棄して復元？',
    noHistory: 'なし',
    compareChanges: '比較',
    restoreThis: '復元',
    close: '閉じる',
    historyCleared: 'クリア済',
    clearHistory: '全削除',
    confirmClearHistory: '全履歴を削除？',
    deleteVersion: '削除',
    confirmDeleteVersion: '削除しますか？',
    onlyChanges: '差分のみ',
    linesHidden: '{{count}} 行非表示',
    
    settingsTitle: '設定',
    backToEditor: 'エディタに戻る',
    dataManagement: 'データ管理',
    language: '言語',
    aiProvider: 'AIプロバイダー',
    apiKeyPlaceholder: 'キーを入力',
    deepseekKeyPlaceholder: 'キーを入力',
    saveKey: '保存',
    saved: '完了',
    devModeTitle: 'ユーザースクリプト権限',
    devModeDesc: '互換注入モードで動作中のため、厳格な CSP のサイトではスクリプトが実行できない場合があります。ブラウザには「ユーザースクリプトを許可」をコードから直接オンにする API がないため、手動でオンにする必要があります。このページから拡張機能の詳細ページを直接開け、戻ると自動で再確認します。',
    userScriptsRecheck: '再確認',
    userScriptsGoEnable: '今すぐ有効にする',
    userScriptsEnablePath: '拡張機能の詳細 → 「ユーザースクリプトを許可」を探す → オンにします。',
    userScriptsEnabledToast: '有効になりました。スクリプトは正常に実行できます。',
    extensionDebug: '拡張機能とデバッグ',
    extensionIdLabel: '拡張機能 ID',
    extensionIdUnavailable: '利用不可',
    copyExtensionId: '拡張機能 ID をコピー',
    extensionIdCopied: '拡張機能 ID をコピーしました',
    openExtensionManagement: '拡張機能の管理ページを開く',
    extensionLinkCopied: 'リンクをコピーしました。アドレスバーに貼り付けて開いてください',
    extensionDebugDesc: '「展開して読み込み」でインストールした場合、拡張機能 ID は dist フォルダーの絶対パスから決まり、移動すると変わる場合があります。恒久的に固定されるのは署名済みパッケージまたは固定キーの場合のみです。',
    copyFailed: 'コピーに失敗しました。手動でコピーしてください。',
    
    customAI: 'カスタム',
    customApiUrl: 'API URL',
    customApiKey: 'API Key',
    customModel: 'モデル名',
    getKey: 'Key取得',
    deepseekKeyGuide: 'DeepSeek プラットフォームで API Key を作成できます。',
    providerMigratedHint: 'Google Gemini のサポートは終了しました。provider は DeepSeek に切り替わりました。DeepSeek API Key を設定してください。',
    deepseekKeyRequiredHint: 'DeepSeek が既定の provider です。初回利用時は下に API Key を入力してください。',
    customAIGuide: 'OpenAI 互換の API エンドポイントを入力。GPT、Claude などのモデルに対応。',
    customApiUrlInvalid: 'カスタム API URL は https を使用してください（localhost のみ http 可）。',
    customAIFormat: 'OpenAI 互換',
    
    goToSettings: '設定へ',
    
    githubRetry: '再試行',
    
    gitHubSync: '同期',
    gitHubSyncSuccess: '同期完了',
    gitHubSyncError: '同期失敗',
    gitHubCheckingRepo: 'リポジトリ確認中...',
    gitHubDownloading: 'ダウンロード中...',
    gitHubUploading: 'アップロード中...',
    gitHubImporting: 'インポート中...',
    gitHubImported: 'インポート済',
    gitHubUploaded: 'アップロード済',
    gitHubSkipped: 'スキップ',
    gitHubErrors: 'エラー',
    gitHubRepoCreated: 'リポジトリ作成済',
    sync: '同期',
    logout: 'ログアウト',
    startSync: '同期開始',
    syncAgain: '再同期',
    profile: 'プロフィール',
    confirmLogout: 'ログアウトしますか？',
    cancel: 'キャンセル',
    confirm: '確認',
    discardChanges: '未保存の変更を破棄',
    
    // GitHub Token
    gitHubTokenRequired: 'GitHub Personal Access Token が必要です',
    gitHubTokenDesc: 'Token は GitHub リポジトリへの安全なアクセスに使用されます',
    gitHubConnectDesc: '接続すると自動的にプライベートリポジトリが作成されます',
    gitHubTokenEmpty: 'Token を入力してください',
    gitHubTokenInvalid: 'Token 検証に失敗しました',
    gitHubCreatingRepo: 'リポジトリ作成中...',
    gitHubUploadingScripts: 'ローカルスクリプトをアップロード中...',
    gitHubDownloadFailed: 'ダウンロード失敗',
    gitHubNotLoggedIn: 'GitHub にログインしていません。設定からログインしてください。',
    gitHubRateLimited: 'GitHub API のレート制限を超えました。しばらくしてから再試行してください。',
    gitHubNetworkError: 'ネットワークエラーです。接続を確認して再試行してください。',
    gitHubRequestTimeout: 'GitHub リクエストがタイムアウトしました。再試行してください。',
    cloudDeleteFailed: 'クラウドからの削除に失敗しました。ローカルスクリプトは保持されています。再試行してください：',
    
    // Cloud
    cloud: 'クラウド',
    
    // Security
    securityDangerousScript: 'このスクリプトは潜在的に危険な操作を含んでいます',
    securityDangerWarning: 'このスクリプトには危険な操作が含まれています：{{descriptions}}。信頼できるソースか確認してください。',
    securityPermissionWarning: 'このスクリプトは次の権限を必要とします：{{descriptions}}',
    securityEval: 'eval() でコードを動的に実行します',
    securityNewFunction: 'Function コンストラクタでコードを動的に実行します',
    securityCookie: 'Cookie を読み書きします',
    securityStorage: 'ローカルストレージを読み書きします',
    securityNetwork: 'ネットワークリクエストを送信します',
    securityGmXhr: 'GM_xmlhttpRequest でクロスオリジン通信します',
    securityDocumentWrite: 'document.write でページを書き換えます',
    securityInnerHtml: 'innerHTML を使用します（XSS の可能性）',
    securityOuterHtml: 'outerHTML を使用します（XSS の可能性）',
    securityNotification: '通知権限を要求します',
    securityGeolocation: '位置情報にアクセスします',
    securityMedia: 'カメラまたはマイクにアクセスします',
    securityWebSocket: 'WebSocket 接続を開きます',
    securityWindowOpen: '新しいウィンドウを開きます',
    securityBase64: 'Base64 エンコード/デコードを使用します',
    saveCancelled: '保存がキャンセルされました',
    
    // Error Boundary
    errorBoundaryTitle: 'エラーが発生しました',
    errorBoundaryMessage: '予期しないエラーが発生しました。もう一度お試しください。',
    errorBoundaryDetails: 'エラー詳細',
    errorBoundaryRetry: '再試行',
    
    // AI Progress
    aiGeneratingProgress: 'AI 生成中...',
    aiGenerateComplete: '生成完了',
    aiGenerateFailed: '生成失敗',
    aiGenerateCancelled: 'キャンセル済',
    aiGenerateTimeout: '生成タイムアウト',
    aiUserCancelled: 'ユーザーがキャンセル',

    // アクセシビリティと UI ラベル
    closeNotification: '通知を閉じる',
    enableScript: 'スクリプトを有効にする',
    disableScript: 'スクリプトを無効にする',
    scriptCodeEditor: 'スクリプトコードエディター',
    aiPromptInput: 'AI プロンプト入力',
    cancelAIGeneration: 'AI 生成をキャンセル',
    generateWithAI: 'AI で生成',
    personalAccessToken: 'パーソナルアクセストークン',
    createToken: 'トークンを作成',
    tokenScopeHint: 'repo と user 権限が必要です',
    verifying: '確認中...',
    connectGitHub: 'GitHub に接続',

    // サービスエラーメッセージ
    unknownError: '不明なエラー',
    errInvalidScriptName: 'スクリプト名が無効です。',
    errInvalidScriptCode: 'スクリプトコードが無効か、サイズ上限を超えています。',
    errTooManyScripts: 'スクリプトが多すぎます。一部を削除して再試行してください。',
    errDeleteScript: 'スクリプトの削除に失敗しました。',
    errToggleScript: 'スクリプトの状態切り替えに失敗しました。',
    errClearHistory: '履歴のクリアに失敗しました。',
    errDeleteVersion: 'バージョンの削除に失敗しました。',
    errExportScript: 'スクリプトのエクスポートに失敗しました。',
    errExportBackup: 'バックアップのエクスポートに失敗しました。',
    errNoFile: 'ファイルが選択されていません。',
    errFileTooLarge: 'ファイルが大きすぎます。',
    errInvalidFileContent: 'ファイルの内容が無効です。',
    errReadFile: 'ファイルの読み込みに失敗しました。',
    errTokenRequired: 'Token が必要です。',
    errCreateRepo: 'リポジトリの作成に失敗しました。',
    errUploadScripts: 'スクリプトのアップロードに失敗しました。',
    errBase64: 'Base64 のエンコード/デコードに失敗しました。',
    errEncryptionFailed: '暗号化に失敗しました。',
    errUnsupportedProvider: 'サポートされていない AI プロバイダーです。',
    errInvalidRequirement: '要件が無効です。',
    errInvalidMessage: 'メッセージが無効です。',
    errNoResponseBody: 'レスポンスボディがありません。',
    errCustomUrlProtocol: 'カスタム API URL は http または https である必要があります。',
    errStorage: 'ストレージ操作に失敗しました。',
    errValidation: '検証に失敗しました。',
    errAiApi: 'AI リクエストに失敗しました。',
    errScript: 'スクリプト操作に失敗しました。',
    errGitHubApi: 'GitHub リクエストに失敗しました。'
  },
  [Language.ES]: {
    appTitle: 'EdgeGenius - Gestor de Scripts AI',
    navMyScripts: 'Scripts',
    navNewScript: 'Crear',
    navSettings: 'Ajustes',
    
    installedScripts: 'Tus Scripts',
    noScripts: 'Sin scripts.',
    matches: 'Sitios',
    edit: 'Editar',
    delete: 'Borrar',
    confirmDelete: '¿Eliminar script?',
    deleteFromCloud: 'Eliminar también de la nube',
    cloudScript: 'Script en la nube',
    import: 'Importar',
    exportBackup: 'Respaldo',
    dragDropTip: 'Arrastra archivos .js o .json',
    importSuccess: '{{count}} importados',
    importError: 'Error: ',
    deleteError: 'Error al eliminar el script: ',
    scriptErrEmpty: 'El contenido del script está vacío.',
    scriptErrTooLarge: 'El script supera el límite de 1 MB.',
    scriptErrMetadata: 'Falta una cabecera UserScript válida (// ==UserScript== ... // ==/UserScript==).',
    scriptErrExtension: 'Extensión de archivo no compatible; solo se permiten .js, .ts y .mjs.',
    scriptErrInvalidCode: 'El código del script no pasó la validación.',
    scriptErrDownloadFailed: 'No se pudo descargar el contenido del archivo.',
    scriptErrEmptyFile: 'El archivo está vacío.',
    loadError: 'Error al cargar scripts: ',
    toggleError: 'Error al cambiar el estado: ',
    deletedNamed: '「{{name}}」 eliminado',
    noDescription: 'Sin descripción',
    loading: 'Cargando...',
    searchPlaceholder: 'Buscar scripts...',
    noSearchResults: 'No hay scripts coincidentes',
    tryDifferentSearch: 'Prueba con otra búsqueda',

    // Tab Manager

    editorEdit: 'Editar',
    editorNew: 'Nuevo',
    save: 'Guardar',
    failedToSave: 'Error al guardar',
    storageQuotaExceeded: 'Se superó la cuota de almacenamiento. Elimina scripts o historial y vuelve a intentarlo.',
    promptPlaceholder: 'Describe la función...',
    promptUpdatePlaceholder: 'Describe cambios...',
    aiError: 'Error AI',
    apiKeyMissing: 'Falta Key',
    aiGenerating: 'AI Generando...',
    lines: 'líneas',
    viewProgress: 'Ver',
    globalContext: 'Global',
    exportScript: 'Exportar',
    untitledScript: 'Script sin título',
    customScriptDescription: 'Script personalizado del usuario',
    unsaved: 'Sin guardar',
    unsavedChangesConfirm: 'Hay cambios sin guardar. ¿Salir de todos modos?',
    insertHeader: 'Insertar cabecera',
    missingHeaderHint: 'Falta cabecera ==UserScript==',
    copyCode: 'Copiar código',
    copied: 'Copiado',
    toggleWrap: 'Ajuste de línea',
    securityCheck: 'Seguridad',
    riskLow: 'Riesgo bajo',
    riskMedium: 'Riesgo medio',
    riskHigh: 'Riesgo alto',
    externalDomains: 'Dominios externos',
    noSecurityIssues: 'No se detectaron permisos ni operaciones riesgosas.',
    modeNew: 'Nuevo',
    modeUpdate: 'Actualizar',
    aiReviewReady: 'Código AI listo',
    aiAcceptSave: 'Aplicar y guardar',
    savedRefreshHint: 'Guardado. Actualiza la página para aplicar los cambios.',
    aiPreviewReadonly: 'Generando · vista previa de solo lectura',
    syncConflictTitle: 'Hay scripts en la nube con el mismo nombre',
    syncConflictDesc: 'Los siguientes scripts también se modificaron localmente; continuar sobrescribirá tu versión local.',
    syncConflictMeta: 'local v{{local}} → nube v{{cloud}} · +{{added}} -{{removed}}',
    syncConflictOverwrite: 'Sobrescribir con la nube',
    syncConflictSkip: 'Mantener local',
    syncConflictCancel: 'Cancelar sincronización',
    syncConflictSkipped: 'omitido (se mantienen los cambios locales)',
    aiRevert: 'Revertir',
    aiDiff: 'Diff',
    aiStop: 'Detener',
    aiGenerate: 'Generar',
    aiShortcutHint: 'Enter enviar · Shift+Enter salto · Ctrl+S guardar',
    presetDarkMode: 'Modo oscuro',
    presetDarkModePrompt: 'Añade un botón en la esquina inferior derecha para alternar modo oscuro y guardar la preferencia.',
    presetHideAds: 'Ocultar anuncios',
    presetHideAdsPrompt: 'Oculta banners publicitarios y popups comunes compatible con SPA usando MutationObserver.',
    presetAutoExpand: 'Auto expandir',
    presetAutoExpandPrompt: 'Pulsa automáticamente botones de "Leer más" y elimina capas de bloqueo sin romper el diseño.',
    presetExportData: 'Exportar CSV',
    presetExportDataPrompt: 'Añade un botón para descargar las tablas HTML visibles como un archivo CSV UTF-8.',
    
    history: 'Historial',
    restoreConfirm: '¿Descartar cambios y restaurar?',
    noHistory: 'Vacío',
    compareChanges: 'Comparar',
    restoreThis: 'Restaurar',
    close: 'Cerrar',
    historyCleared: 'Borrado',
    clearHistory: 'Borrar Todo',
    confirmClearHistory: '¿Borrar todo el historial?',
    deleteVersion: 'Borrar',
    confirmDeleteVersion: '¿Borrar versión?',
    onlyChanges: 'Solo Dif',
    linesHidden: '{{count}} ocultas',
    
    settingsTitle: 'Ajustes',
    backToEditor: 'Volver al editor',
    dataManagement: 'Gestión de Datos',
    language: 'Idioma',
    aiProvider: 'Proveedor AI',
    apiKeyPlaceholder: 'Pega tu Key',
    deepseekKeyPlaceholder: 'Pega tu Key',
    saveKey: 'Guardar',
    saved: 'Guardado',
    devModeTitle: 'Permiso de scripts de usuario',
    devModeDesc: 'Modo de inyección de compatibilidad activo; los scripts pueden fallar en sitios con CSP estricta. El navegador no ofrece una API para que las extensiones activen «Permitir scripts de usuario» mediante código, así que debe activarse manualmente; esta página abre directamente los detalles de la extensión y vuelve a comprobar al regresar.',
    userScriptsRecheck: 'Volver a comprobar',
    userScriptsGoEnable: 'Activar ahora',
    userScriptsEnablePath: 'Detalles de la extensión → busca «Permitir scripts de usuario» → actívalo.',
    userScriptsEnabledToast: 'Activado. Los scripts ya pueden ejecutarse con normalidad.',
    extensionDebug: 'Extensión y depuración',
    extensionIdLabel: 'ID de la extensión',
    extensionIdUnavailable: 'No disponible',
    copyExtensionId: 'Copiar ID de la extensión',
    extensionIdCopied: 'ID de la extensión copiado',
    openExtensionManagement: 'Abrir página de gestión de extensiones',
    extensionLinkCopied: 'Enlace copiado. Pégalo en la barra de direcciones para abrirlo',
    extensionDebugDesc: 'En instalaciones "Cargar descomprimida", el ID de la extensión se deriva de la ruta absoluta de la carpeta dist y puede cambiar si la mueves; solo permanece fijo con un paquete firmado o una clave fija.',
    copyFailed: 'Error al copiar. Cópialo manualmente.',
    
    customAI: 'Personalizado',
    customApiUrl: 'URL de API',
    customApiKey: 'API Key',
    customModel: 'Nombre del Modelo',
    getKey: 'Obtener Key',
    deepseekKeyGuide: 'Visita la plataforma DeepSeek para crear una API Key.',
    providerMigratedHint: 'Se eliminó la compatibilidad con Google Gemini. El proveedor se cambió a DeepSeek; añade tu API Key de DeepSeek.',
    deepseekKeyRequiredHint: 'DeepSeek es el proveedor predeterminado. Introduce tu API Key de DeepSeek antes de generar.',
    customAIGuide: 'Ingresa cualquier endpoint API compatible con OpenAI. Soporta GPT, Claude y otros modelos.',
    customApiUrlInvalid: 'La URL de API personalizada debe usar https (http solo se permite para localhost).',
    customAIFormat: 'Compatible OpenAI',
    
    goToSettings: 'Ir a Ajustes',
    
    githubRetry: 'Reintentar',
    
    gitHubSync: 'Sincronizar',
    gitHubSyncSuccess: 'Sincronizado',
    gitHubSyncError: 'Error de sincronización',
    gitHubCheckingRepo: 'Verificando repositorio...',
    gitHubDownloading: 'Descargando...',
    gitHubUploading: 'Subiendo...',
    gitHubImporting: 'Importando...',
    gitHubImported: 'Importados',
    gitHubUploaded: 'Subidos',
    gitHubSkipped: 'Omitidos',
    gitHubErrors: 'Errores',
    gitHubRepoCreated: 'Repositorio creado',
    sync: 'Sincronizar',
    logout: 'Cerrar sesión',
    startSync: 'Iniciar sincronización',
    syncAgain: 'Sincronizar de nuevo',
    profile: 'Perfil',
    confirmLogout: '¿Cerrar sesión?',
    cancel: 'Cancelar',
    confirm: 'Confirmar',
    discardChanges: 'Descartar cambios sin guardar',
    
    // GitHub Token
    gitHubTokenRequired: 'Se requiere GitHub Personal Access Token',
    gitHubTokenDesc: 'El Token se usa para acceder de forma segura a tu repositorio de GitHub',
    gitHubConnectDesc: 'Conecta para crear automáticamente un repositorio privado',
    gitHubTokenEmpty: 'Por favor ingresa el Token',
    gitHubTokenInvalid: 'Validación de Token fallida',
    gitHubCreatingRepo: 'Creando repositorio...',
    gitHubUploadingScripts: 'Subiendo scripts locales...',
    gitHubDownloadFailed: 'Descarga fallida',
    gitHubNotLoggedIn: 'No has iniciado sesión en GitHub. Inicia sesión en Configuración.',
    gitHubRateLimited: 'Se superó el límite de solicitudes de la API de GitHub. Inténtalo más tarde.',
    gitHubNetworkError: 'Error de red. Comprueba tu conexión e inténtalo de nuevo.',
    gitHubRequestTimeout: 'La solicitud a GitHub agotó el tiempo de espera. Inténtalo de nuevo.',
    cloudDeleteFailed: 'Error al eliminar en la nube; el script local se conservó. Reintenta: ',
    
    // Cloud
    cloud: 'Nube',
    
    // Security
    securityDangerousScript: 'Este script contiene operaciones potencialmente peligrosas',
    securityDangerWarning: 'Este script contiene operaciones potencialmente peligrosas: {{descriptions}}. Asegúrate de que la fuente sea confiable.',
    securityPermissionWarning: 'Este script requiere los siguientes permisos: {{descriptions}}',
    securityEval: 'Usa eval() para ejecutar código dinámicamente',
    securityNewFunction: 'Usa el constructor Function para ejecutar código dinámicamente',
    securityCookie: 'Lee o modifica cookies',
    securityStorage: 'Lee o escribe en el almacenamiento local',
    securityNetwork: 'Realiza solicitudes de red',
    securityGmXhr: 'Usa GM_xmlhttpRequest para solicitudes entre orígenes',
    securityDocumentWrite: 'Usa document.write para modificar la página',
    securityInnerHtml: 'Asigna innerHTML (posible XSS)',
    securityOuterHtml: 'Asigna outerHTML (posible XSS)',
    securityNotification: 'Solicita permiso de notificaciones',
    securityGeolocation: 'Accede a la geolocalización',
    securityMedia: 'Accede a la cámara o al micrófono',
    securityWebSocket: 'Abre una conexión WebSocket',
    securityWindowOpen: 'Abre una nueva ventana',
    securityBase64: 'Usa codificación o decodificación Base64',
    saveCancelled: 'Guardado cancelado',
    
    // Error Boundary
    errorBoundaryTitle: 'Algo salió mal',
    errorBoundaryMessage: 'Ocurrió un error inesperado. Por favor intenta de nuevo.',
    errorBoundaryDetails: 'Detalles del Error',
    errorBoundaryRetry: 'Intentar de Nuevo',
    
    // AI Progress
    aiGeneratingProgress: 'AI está generando...',
    aiGenerateComplete: 'Generación completa',
    aiGenerateFailed: 'Generación fallida',
    aiGenerateCancelled: 'Cancelado',
    aiGenerateTimeout: 'Tiempo de espera agotado',
    aiUserCancelled: 'Usuario canceló',

    // Accesibilidad y etiquetas de UI
    closeNotification: 'Cerrar notificación',
    enableScript: 'Activar script',
    disableScript: 'Desactivar script',
    scriptCodeEditor: 'Editor de código del script',
    aiPromptInput: 'Entrada de prompt de IA',
    cancelAIGeneration: 'Cancelar generación de IA',
    generateWithAI: 'Generar con IA',
    personalAccessToken: 'Token de acceso personal',
    createToken: 'Crear token',
    tokenScopeHint: 'Requiere los permisos repo y user',
    verifying: 'Verificando...',
    connectGitHub: 'Conectar GitHub',

    // Mensajes de error del servicio
    unknownError: 'Error desconocido',
    errInvalidScriptName: 'Nombre de script no válido.',
    errInvalidScriptCode: 'Código de script no válido o supera el límite de tamaño.',
    errTooManyScripts: 'Demasiados scripts. Elimina algunos e inténtalo de nuevo.',
    errDeleteScript: 'No se pudo eliminar el script.',
    errToggleScript: 'No se pudo cambiar el estado del script.',
    errClearHistory: 'No se pudo borrar el historial.',
    errDeleteVersion: 'No se pudo eliminar la versión.',
    errExportScript: 'No se pudo exportar el script.',
    errExportBackup: 'No se pudo exportar la copia de seguridad.',
    errNoFile: 'No se seleccionó ningún archivo.',
    errFileTooLarge: 'El archivo es demasiado grande.',
    errInvalidFileContent: 'Contenido de archivo no válido.',
    errReadFile: 'No se pudo leer el archivo.',
    errTokenRequired: 'Se requiere un token.',
    errCreateRepo: 'No se pudo crear el repositorio.',
    errUploadScripts: 'No se pudieron subir los scripts.',
    errBase64: 'Error al codificar/decodificar Base64.',
    errEncryptionFailed: 'Error de cifrado.',
    errUnsupportedProvider: 'Proveedor de IA no compatible.',
    errInvalidRequirement: 'Requisito no válido.',
    errInvalidMessage: 'Mensaje no válido.',
    errNoResponseBody: 'La respuesta no tiene cuerpo.',
    errCustomUrlProtocol: 'La URL de API personalizada debe usar http o https.',
    errStorage: 'Error en la operación de almacenamiento.',
    errValidation: 'Error de validación.',
    errAiApi: 'Error en la solicitud de IA.',
    errScript: 'Error en la operación del script.',
    errGitHubApi: 'Error en la solicitud a GitHub.'
  }
};

type Translations = typeof translations[Language.EN];

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: keyof Translations, params?: Record<string, string>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(Language.ZH_CN);

  useEffect(() => {
    let cancelled = false;
    getStoredLanguage().then((lang) => {
      if (!cancelled) setLanguageState(lang);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    const next = isSupportedLanguage(lang) ? lang : Language.ZH_CN;
    setLanguageState(next);
    setStoredLanguage(next);
  }, []);

  const t = useCallback((key: keyof Translations, params?: Record<string, string>): string => {
    const text = translations[language][key] || translations[Language.EN][key] || key;
    return params ? interpolate(text, params) : text;
  }, [language]);

  const contextValue = useMemo(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t]
  );

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  );
};

export const interpolate = (text: string, params?: Record<string, string>): string => {
  if (!params) return text;
  let result = text;
  for (const [key, value] of Object.entries(params)) {
    result = result.split(`{{${key}}}`).join(value);
  }
  return result;
};

export const hasTranslationKey = (key: string): boolean =>
  Object.prototype.hasOwnProperty.call(translations[Language.EN], key);

/** 服务层英文错误文本 → i18n key 的映射，避免把内部报错直接展示给用户。 */
const SERVICE_ERROR_KEY_MAP: Record<string, keyof Translations> = {
  'Invalid script name': 'errInvalidScriptName',
  'Invalid script code or size exceeds limit': 'errInvalidScriptCode',
  'Maximum number of scripts reached': 'errTooManyScripts',
  'Failed to save script': 'failedToSave',
  'Failed to delete script': 'errDeleteScript',
  'Failed to toggle script': 'errToggleScript',
  'Failed to clear history': 'errClearHistory',
  'Failed to delete version': 'errDeleteVersion',
  'Failed to export script': 'errExportScript',
  'Failed to export backup': 'errExportBackup',
  'No file provided': 'errNoFile',
  'File too large': 'errFileTooLarge',
  'Invalid file content': 'errInvalidFileContent',
  'Failed to read file': 'errReadFile',
  'Token is required': 'errTokenRequired',
  'Failed to save GitHub session': 'failedToSave',
  'Failed to encode content to Base64': 'errBase64',
  'Failed to decode content from Base64': 'errBase64',
  'Failed to create repository': 'errCreateRepo',
  'Failed to upload scripts': 'errUploadScripts',
  'Failed to save DeepSeek key': 'failedToSave',
  'Failed to save AI provider': 'failedToSave',
  'Failed to save auto sync setting': 'failedToSave',
  'Failed to save custom AI config': 'failedToSave',
  'Failed to save language': 'failedToSave',
  'Custom API URL must be http or https': 'errCustomUrlProtocol',
  'Custom API URL must use https (http is only allowed for localhost)': 'customApiUrlInvalid',
  'MISSING_API_KEY': 'apiKeyMissing',
  'Unsupported AI provider': 'errUnsupportedProvider',
  'AI request timeout': 'aiGenerateTimeout',
  'Invalid requirement': 'errInvalidRequirement',
  'Invalid message': 'errInvalidMessage',
  'No response body': 'errNoResponseBody',
  'Encryption failed': 'errEncryptionFailed',
  'Unknown error': 'unknownError'
};

const APP_ERROR_CODE_KEYS: Record<string, keyof Translations> = {
  [ErrorCodes.AUTH_ERROR]: 'gitHubNotLoggedIn',
  [ErrorCodes.RATE_LIMIT_ERROR]: 'gitHubRateLimited',
  [ErrorCodes.NETWORK_ERROR]: 'gitHubNetworkError',
  [ErrorCodes.TIMEOUT_ERROR]: 'gitHubRequestTimeout',
  [ErrorCodes.STORAGE_ERROR]: 'errStorage',
  [ErrorCodes.VALIDATION_ERROR]: 'errValidation',
  [ErrorCodes.ENCRYPTION_ERROR]: 'errEncryptionFailed',
  [ErrorCodes.AI_API_ERROR]: 'errAiApi',
  [ErrorCodes.SCRIPT_ERROR]: 'errScript',
  [ErrorCodes.GITHUB_API_ERROR]: 'errGitHubApi',
  [ErrorCodes.UNKNOWN_ERROR]: 'unknownError'
};

/**
 * 服务层返回的可能是 i18n key（如 scriptErrEmpty）、错误码（如 MISSING_API_KEY）
 * 或英文错误文本；表现层用它统一映射到本地化文案。
 */
export const translateMessage = (
  t: (key: any, params?: Record<string, string>) => string,
  value: string
): string => {
  if (!value) return value;
  if (hasTranslationKey(value)) return t(value);
  const mappedKey = SERVICE_ERROR_KEY_MAP[value];
  if (mappedKey) return t(mappedKey);
  if (/^Too many scripts \(max \d+\)$/.test(value)) return t('errTooManyScripts');
  return value;
};

/** 结构化 AppError 按错误码映射，普通错误回退到文本映射。 */
export const translateError = (
  t: (key: any, params?: Record<string, string>) => string,
  error: unknown
): string => {
  if (error instanceof AppError) {
    const mappedKey = APP_ERROR_CODE_KEYS[error.code];
    if (mappedKey) return t(mappedKey);
    return translateMessage(t, error.message);
  }
  const message = error instanceof Error ? error.message : String(error);
  return translateMessage(t, message);
};

/** 把 GitHub 服务层的结构化错误映射为可区分的本地化提示。 */
export const translateGitHubError = (
  t: (key: any, params?: Record<string, string>) => string,
  error: unknown
): string => {
  if (error instanceof AppError) {
    if (error.code === ErrorCodes.AUTH_ERROR) return t('gitHubNotLoggedIn');
    if (error.code === ErrorCodes.RATE_LIMIT_ERROR) return t('gitHubRateLimited');
    if (error.code === ErrorCodes.NETWORK_ERROR) return t('gitHubNetworkError');
    if (error.code === ErrorCodes.TIMEOUT_ERROR) return t('gitHubRequestTimeout');
    return translateMessage(t, error.message);
  }
  const message = error instanceof Error ? error.message : String(error);
  return translateGitHubErrorText(t, message);
};

/** 兼容上传结果里只保留 message 字符串的错误文本。 */
export const translateGitHubErrorText = (
  t: (key: any, params?: Record<string, string>) => string,
  message: string
): string => {
  if (/rate limit/i.test(message)) return t('gitHubRateLimited');
  if (/not authenticated|authentication|bad credentials|invalid or expired token/i.test(message)) {
    return t('gitHubNotLoggedIn');
  }
  if (/timeout|timed out/i.test(message)) return t('gitHubRequestTimeout');
  if (/network|fetch failed/i.test(message)) return t('gitHubNetworkError');
  return translateMessage(t, message);
};

export const useTranslation = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
};

/**
 * 容错版翻译：不依赖 LanguageProvider，供可能渲染在 Provider 外的降级 UI（如 ErrorBoundary）使用。
 */
export const useSafeTranslation = () => {
  const context = useContext(LanguageContext);
  const t = (key: keyof Translations, fallback?: string): string => {
    if (context) return context.t(key);
    return translations[Language.EN][key] || fallback || String(key);
  };
  return { t, language: context?.language ?? Language.EN };
};