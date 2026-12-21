// background.ts
// 该文件在 Service Worker 环境中运行

import { decryptText, getDeviceKeyForServiceWorker } from './utils/encryption';
import { stripMarkdownCodeFences } from './utils/aiCode';
import { AIGenerationStatus, AIGenerationTask, CustomAIConfig } from './types';
import { buildWrappedUserScript, sanitizeScriptName } from './utils/gmWrapper';
import {
  buildRegistrationPatterns,
  grantsGMXmlHttpRequest,
  isConnectAllowed,
  resolveCompatConfig,
  scriptMatchesUrl,
  ScriptCompatConfig
} from './utils/scriptMatch';
import { GmRequestGuard, GmTokenRecord, generateGmToken, isValidGmNonce, isValidGmToken } from './utils/gmAuth';
import { loadRuntimeAssets } from './services/gmAssets';
import { APP_CONFIG } from './config/appConfig';

const REQUEST_TIMEOUT = 120000;
const MAX_RESPONSE_LENGTH = 100000;
const MAX_INPUT_LENGTH = 10000;
const MIN_API_KEY_LENGTH = 10;
const MAX_OUTPUT_TOKENS = 8192;
const GM_XHR_TIMEOUT = 60000;
const GM_XHR_TIMEOUT_MAX = 120000;
const GM_XHR_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const SAVE_TASK_THROTTLE_MS = 300;
const LOG_STORAGE_KEY = 'script_logs';
const MAX_LOGS_PER_SCRIPT = 100;
const MAX_TOTAL_LOGS = 1000;
const TAB_COUNTS_SESSION_KEY = 'tab_script_counts';
const GM_TOKEN_STORAGE_KEY = 'gm_instance_tokens_v1';
const GM_TOKEN_SAVE_THROTTLE_MS = 500;
const TAB_TOKEN_TTL_MS = 10 * 60 * 1000;

let currentTask: AIGenerationTask | null = null;
let abortController: AbortController | null = null;
let saveTaskTimer: ReturnType<typeof setTimeout> | null = null;

interface ScriptInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
  code: string;
  enabled: boolean;
  match?: string[];
  exclude?: string[];
  include?: string[];
  excludeMatch?: string[];
  grant?: string[];
  require?: string[];
  resource?: Array<{ name: string; url: string }>;
  connect?: string[];
  noFrames?: boolean;
  runAt?: 'document-start' | 'document-end' | 'document-idle';
  updatedAt?: number;
}

interface XHRPayload {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  binary?: boolean;
}

interface GMXhrPayload extends XHRPayload {
  requestId?: string;
  scriptId?: string;
  token?: string;
  nonce?: string;
  timeout?: number;
}

interface StoredScriptLog {
  id: string;
  scriptId: string;
  scriptName: string;
  timestamp: number;
  level: 'log' | 'warn' | 'error' | 'info';
  message: string;
  url?: string;
}

interface UserScriptsApi {
  register: (scripts: Array<{
    id: string;
    matches: string[];
    excludeMatches?: string[];
    js: Array<{ code: string }>;
    runAt?: 'document_start' | 'document_end' | 'document_idle';
    world?: 'USER_SCRIPT' | 'MAIN';
  }>) => Promise<void>;
  unregister: (filter?: { ids?: string[] }) => Promise<void>;
  getScripts: () => Promise<Array<{ id: string }>>;
}

// Track injected scripts per tab navigation to prevent duplicate injection
const tabScriptCounts: Record<number, number> = {};
const tabInjectedScripts: Record<number, Set<string>> = {};

function getUserScriptsApi(): UserScriptsApi | null {
  if (typeof chrome === 'undefined') return null;
  const api = (chrome as unknown as { userScripts?: UserScriptsApi }).userScripts;
  if (!api || typeof api.register !== 'function' || typeof api.unregister !== 'function') {
    return null;
  }
  return api;
}

function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const allowedProtocols = ['http:', 'https:', 'ftp:', 'file:'];
    return allowedProtocols.includes(parsed.protocol);
  } catch {
    return false;
  }
}

function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const gmGuard = new GmRequestGuard();
let gmTokensLoaded = false;
let gmTokenSaveTimer: ReturnType<typeof setTimeout> | null = null;
const gmXhrControllers = new Map<string, { scriptId: string; controller: AbortController; abortedByUser: boolean }>();

async function ensureGmTokensLoaded(): Promise<void> {
  if (gmTokensLoaded) return;
  gmTokensLoaded = true;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const data = await chrome.storage.session.get([GM_TOKEN_STORAGE_KEY]);
      gmGuard.restore(data[GM_TOKEN_STORAGE_KEY] as Record<string, GmTokenRecord[]> | undefined);
      gmGuard.pruneTokens();
    }
  } catch {
    // Ignore session storage errors
  }
}

async function persistGmTokens(): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.set({ [GM_TOKEN_STORAGE_KEY]: gmGuard.serialize() });
    }
  } catch {
    // Ignore session storage errors
  }
}

function schedulePersistGmTokens(): void {
  if (gmTokenSaveTimer) return;
  gmTokenSaveTimer = setTimeout(() => {
    gmTokenSaveTimer = null;
    void persistGmTokens();
  }, GM_TOKEN_SAVE_THROTTLE_MS);
}

/**
 * 脚本实例 token：注册 user script 时写入包装代码，
 * 页面（USER_SCRIPT world）读不到，用于证明请求来自该脚本实例。
 */
async function getOrCreateInstanceToken(scriptId: string): Promise<string> {
  await ensureGmTokensLoaded();
  const existing = gmGuard.getInstanceToken(scriptId);
  if (existing) return existing;

  const token = generateGmToken();
  gmGuard.registerToken(scriptId, token);
  schedulePersistGmTokens();
  return token;
}

/**
 * executeScript(MAIN) 回退注入时页面可以读到 token，
 * 因此额外绑定 tabId 并设置较短有效期，缩小暴露面。
 */
async function getOrCreateTabToken(scriptId: string, tabId: number): Promise<string> {
  await ensureGmTokensLoaded();
  const token = generateGmToken();
  gmGuard.registerToken(scriptId, token, { tabId, ttlMs: TAB_TOKEN_TTL_MS });
  schedulePersistGmTokens();
  return token;
}

async function getStoredScripts(): Promise<ScriptInfo[]> {
  try {
    const result = await chrome.storage.local.get(['user_scripts']);
    return (result.user_scripts || []) as ScriptInfo[];
  } catch {
    return [];
  }
}

async function persistTabScriptCounts(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
  try {
    await chrome.storage.session.set({ [TAB_COUNTS_SESSION_KEY]: tabScriptCounts });
  } catch {
    // Ignore session storage errors on older environments
  }
}

async function loadTabScriptCount(tabId: number): Promise<number> {
  if (tabScriptCounts[tabId] !== undefined) {
    return tabScriptCounts[tabId];
  }
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const data = await chrome.storage.session.get([TAB_COUNTS_SESSION_KEY]);
      const counts = (data[TAB_COUNTS_SESSION_KEY] || {}) as Record<string, number>;
      Object.entries(counts).forEach(([id, count]) => {
        tabScriptCounts[Number(id)] = count;
      });
    } catch {
      // Ignore
    }
  }
  return tabScriptCounts[tabId] || 0;
}

async function updateBadge(tabId: number) {
  if (typeof chrome === 'undefined' || !chrome.action) return;

  const count = await loadTabScriptCount(tabId);

  if (count > 0) {
    chrome.action.setBadgeText({ text: count.toString(), tabId });
    chrome.action.setBadgeBackgroundColor({ color: '#DC2626', tabId });
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ color: '#FFFFFF', tabId });
    }
  } else {
    chrome.action.setBadgeText({ text: '', tabId });
  }
}

function sanitizeUserInput(input: string): string {
  if (!input) return '';
  return input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .substring(0, MAX_INPUT_LENGTH);
}

function validateApiKey(apiKey: string): boolean {
  if (!apiKey || typeof apiKey !== 'string') return false;
  if (apiKey.trim().length < MIN_API_KEY_LENGTH) return false;
  return true;
}

async function getStoredDeepSeekKey(): Promise<string> {
  try {
    const result = await chrome.storage.local.get(['deepseek_api_key']);
    const encrypted = result.deepseek_api_key || (await chrome.storage.sync.get(['deepseek_api_key'])).deepseek_api_key || '';
    if (encrypted) {
      await getDeviceKeyForServiceWorker();
      return await decryptText(encrypted);
    }
    return '';
  } catch {
    return '';
  }
}

async function getStoredCustomAIConfig(): Promise<CustomAIConfig> {
  try {
    const localResult = await chrome.storage.local.get(['custom_ai_config']);
    const syncResult = localResult.custom_ai_config ? localResult : await chrome.storage.sync.get(['custom_ai_config']);
    const config = (syncResult.custom_ai_config || { apiUrl: '', apiKey: '', model: '' }) as CustomAIConfig;
    if (config.apiKey) {
      await getDeviceKeyForServiceWorker();
      return {
        ...config,
        apiKey: await decryptText(config.apiKey)
      };
    }
    return config;
  } catch {
    return { apiUrl: '', apiKey: '', model: '' };
  }
}

async function getStoredAIProvider(): Promise<string> {
  try {
    const result = await chrome.storage.local.get(['ai_provider']);
    return result.ai_provider || 'GOOGLE';
  } catch {
    return 'GOOGLE';
  }
}

async function appendScriptLog(entry: Omit<StoredScriptLog, 'id'>): Promise<void> {
  try {
    const result = await chrome.storage.local.get([LOG_STORAGE_KEY]);
    let logs: StoredScriptLog[] = Array.isArray(result[LOG_STORAGE_KEY]) ? result[LOG_STORAGE_KEY] : [];
    const newLog: StoredScriptLog = {
      ...entry,
      message: String(entry.message || '').substring(0, 2000),
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    };
    logs.unshift(newLog);

    if (logs.length > MAX_TOTAL_LOGS) {
      const grouped = new Map<string, StoredScriptLog[]>();
      for (const item of logs) {
        const list = grouped.get(item.scriptId) || [];
        if (list.length < MAX_LOGS_PER_SCRIPT) {
          list.push(item);
          grouped.set(item.scriptId, list);
        }
      }
      logs = Array.from(grouped.values()).flat().sort((a, b) => b.timestamp - a.timestamp);
    }

    await chrome.storage.local.set({ [LOG_STORAGE_KEY]: logs });
  } catch (e) {
    console.warn('[Background] Failed to store script log:', e);
  }
}

async function saveGenerationTask(task: AIGenerationTask): Promise<void> {
  if (saveTaskTimer) {
    clearTimeout(saveTaskTimer);
    saveTaskTimer = null;
  }
  try {
    await chrome.storage.local.set({ ai_generation_task: task });
  } catch (e) {
    console.error('[Background] Failed to save generation task:', e);
  }
}

function scheduleSaveGenerationTask(task: AIGenerationTask): void {
  if (saveTaskTimer) return;
  saveTaskTimer = setTimeout(() => {
    saveTaskTimer = null;
    if (currentTask && currentTask.id === task.id) {
      chrome.storage.local.set({ ai_generation_task: currentTask }).catch((e) => {
        console.error('[Background] Failed to save generation task:', e);
      });
    }
  }, SAVE_TASK_THROTTLE_MS);
}

async function loadGenerationTask(): Promise<AIGenerationTask | null> {
  try {
    const result = await chrome.storage.local.get(['ai_generation_task']);
    return result.ai_generation_task || null;
  } catch {
    return null;
  }
}

async function clearGenerationTask(): Promise<void> {
  if (saveTaskTimer) {
    clearTimeout(saveTaskTimer);
    saveTaskTimer = null;
  }
  try {
    await chrome.storage.local.remove(['ai_generation_task']);
  } catch (e) {
    console.error('[Background] Failed to clear generation task:', e);
  }
}

function getTaskStatus(task: AIGenerationTask | null): AIGenerationStatus {
  if (!task) {
    return {
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: '',
      generatedCode: ''
    };
  }
  return {
    isGenerating: task.status === 'generating',
    scriptId: task.scriptId,
    scriptName: task.scriptName,
    progress: task.progress,
    generatedCode: task.generatedCode || '',
    error: task.error
  };
}

async function callGeminiStream(
  systemInstruction: string,
  userContent: string,
  onChunk: (text: string) => void,
  signal: AbortSignal
): Promise<void> {
  const isHttpOrigin =
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:');

  if (!isHttpOrigin) {
    throw new Error('Gemini runs via the EdgeGenius server. Please open the web app or switch to DeepSeek / Custom provider in standalone extension mode.');
  }

  const response = await fetch('/api/gemini/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: userContent,
      systemInstruction
    }),
    signal
  });

  if (!response.ok) {
    let message = `Gemini API Error: ${response.status} ${response.statusText}`;
    try {
      const errJson = await response.json();
      if (errJson?.error) message = String(errJson.error);
    } catch {
      const errText = await response.text().catch(() => '');
      if (errText) message = errText;
    }
    throw new Error(message);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('No response body');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let totalLength = 0;

  while (true) {
    if (signal.aborted) {
      throw new Error('Aborted');
    }
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (!data) continue;
      if (data === '[DONE]') return;

      let parsed: { text?: string; error?: string } | null = null;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      if (parsed?.error) {
        throw new Error(String(parsed.error));
      }

      const text = parsed?.text;
      if (text) {
        if (totalLength + text.length > MAX_RESPONSE_LENGTH) {
          onChunk(text.substring(0, MAX_RESPONSE_LENGTH - totalLength));
          return;
        }
        onChunk(text);
        totalLength += text.length;
      }
    }
  }
}

async function callOpenAICompatibleStream(
  apiUrl: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  userContent: string,
  onChunk: (text: string) => void,
  signal: AbortSignal,
  label: string
): Promise<void> {
  if (!isValidHttpUrl(apiUrl)) {
    throw new Error(`${label} API URL must be http or https`);
  }

  const messages: Array<{ role: string; content: string }> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: userContent });

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      max_tokens: MAX_OUTPUT_TOKENS
    }),
    signal
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`${label} API Error: ${response.status} ${response.statusText} - ${errText}`);
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  if (!reader) {
    throw new Error('No response body');
  }

  let totalLength = 0;
  while (true) {
    if (signal.aborted) {
      throw new Error('Aborted');
    }
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split('\n');

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6);
        if (data === '[DONE]') return;

        try {
          const json = JSON.parse(data);
          const content = json.choices?.[0]?.delta?.content;
          if (content) {
            if (totalLength + content.length > MAX_RESPONSE_LENGTH) {
              onChunk(content.substring(0, MAX_RESPONSE_LENGTH - totalLength));
              break;
            }
            onChunk(content);
            totalLength += content.length;
          }
        } catch {
          // Ignore malformed stream chunk
        }
      }
    }
  }
}

async function executeAIGeneration(task: AIGenerationTask): Promise<void> {
  const provider = await getStoredAIProvider();

  let apiKey = '';
  let customConfig: CustomAIConfig | null = null;
  if (provider === 'CUSTOM') {
    customConfig = await getStoredCustomAIConfig();
    apiKey = customConfig.apiKey;
    if (!customConfig.apiUrl || !isValidHttpUrl(customConfig.apiUrl.trim())) {
      throw new Error('Invalid custom API URL');
    }
    if (!validateApiKey(apiKey)) {
      throw new Error('MISSING_API_KEY');
    }
  } else if (provider !== 'GOOGLE') {
    apiKey = await getStoredDeepSeekKey();
    if (!validateApiKey(apiKey)) {
      throw new Error('MISSING_API_KEY');
    }
  }

  const sanitizedRequirement = sanitizeUserInput(task.requirement);
  if (!sanitizedRequirement) {
    throw new Error('Invalid requirement');
  }

  let systemPrompt = `你是一位精通 UserScript (Tampermonkey/Violentmonkey) 的 JavaScript 开发专家。
    你的任务是根据用户的需求编写完整、有效的 UserScript。

    关键规则：
    1. **元数据**：必须以 // ==UserScript== 代码块开头。
       - 必须设置 @namespace 为 'https://www.acgline.org/'
       - 如果脚本需要发送网络请求，必须添加 @grant GM_xmlhttpRequest
    2. **语言**：**所有的注释和 @description 元数据必须使用中文。**
    3. **纯代码**：仅返回有效的 JavaScript 代码。不要使用 markdown 代码块 (\`\`\`)。
    4. **网络请求 (重要)**：
       - **绝对禁止**使用 fetch() 或 XMLHttpRequest 进行跨域请求，会被 CORS 策略阻止。
       - 必须使用 GM_xmlhttpRequest 进行所有外部网络请求。
       - 如需 Promise 版本，使用 GM.xmlHttpRequest(details) 返回 Promise。
    5. **健壮性**：
       - 现代网站 (SPA, React, Vue) 内容加载是异步的。
       - **绝对不要**假设元素在 'document-end' 时立即存在。
       - 必须使用 'MutationObserver' 或 'setInterval' 等待元素出现后再操作。
       - 始终将逻辑包裹在 try-catch 块中，防止页面崩溃。
    6. **安全性**：将代码包裹在 IIFE (立即调用函数表达式) 中，避免污染全局命名空间。
    `;

  if (task.contextUrl) {
    systemPrompt += `\n
    上下文感知：
    用户正在浏览：${sanitizeUserInput(task.contextUrl)}
    - 设置 @match 以匹配此域名 (例如 *://example.com/*)。
    - 针对此网站的结构编写逻辑。
    `;
  } else {
    systemPrompt += `\n根据需求包含智能的 @match 规则。`;
  }

  let userContent = sanitizedRequirement;

  if (task.currentCode) {
    systemPrompt = `你是一位 UserScript 开发专家。
    你的任务是修改现有的 UserScript 以满足新的需求，同时严格保留现有功能。

    更新模式的关键规则：
    1. **禁止回退 (最重要)**：除非与新需求直接冲突，否则**绝对不要**删除或破坏现有的逻辑。
    2. **增量式方法**：优先添加新函数、变量或事件监听器，而不是重写整个脚本结构。
    3. **命名空间完整性**：确保 @namespace 保持为 'https://www.acgline.org/'。
    4. **元数据保留**：除非明确要求更改，否则保留现有的 @name, @match 和其他元数据。
       - 如果新增网络请求功能，确保添加 @grant GM_xmlhttpRequest
    5. **完整输出**：返回**完整的**更新后脚本代码，而不仅仅是修改部分。
    6. **格式**：仅返回有效的 JavaScript。不要使用 markdown 代码块 (\`\`\`)。
    7. **语言**：**代码中的所有注释和解释必须使用中文。**
    8. **网络请求**：
       - **绝对禁止**使用 fetch() 或 XMLHttpRequest 进行跨域请求。
       - 必须使用 GM_xmlhttpRequest 进行外部网络请求。
    9. **健壮性**：确保新旧逻辑都能优雅地处理动态 DOM 加载 (SPA)。
    10. **版本控制**：根据语义化版本控制自动增加元数据块中的 @version 号。
    `;

    if (task.contextUrl) {
      systemPrompt += `\n上下文 URL: ${sanitizeUserInput(task.contextUrl)}`;
    }

    userContent = `原始代码：\n${task.currentCode}\n\n新需求：\n${sanitizedRequirement}\n\n指令：\n将新需求应用于原始代码，且不丢失现有功能。适当更新 @version。返回完整的更新后代码。`;
  }

  if (!abortController) {
    abortController = new AbortController();
  }
  const signal = abortController.signal;

  const onChunk = (text: string) => {
    if (currentTask) {
      currentTask.generatedCode += text;
      currentTask.progress = `AI 正在生成... (${currentTask.generatedCode.split('\n').length} 行)`;
      scheduleSaveGenerationTask(currentTask);
    }
  };

  if (provider === 'GOOGLE') {
    await callGeminiStream(systemPrompt, userContent, onChunk, signal);
  } else if (provider === 'CUSTOM' && customConfig) {
    await callOpenAICompatibleStream(
      customConfig.apiUrl.trim(),
      customConfig.apiKey,
      customConfig.model || 'gpt-3.5-turbo',
      systemPrompt,
      userContent,
      onChunk,
      signal,
      'Custom'
    );
  } else {
    await callOpenAICompatibleStream(
      'https://api.deepseek.com/chat/completions',
      apiKey,
      'deepseek-chat',
      systemPrompt,
      userContent,
      onChunk,
      signal,
      'DeepSeek'
    );
  }
}

async function startAIGeneration(
  requirement: string,
  scriptId: string | null,
  scriptName: string,
  currentCode?: string,
  contextUrl?: string
): Promise<AIGenerationStatus> {
  if (currentTask && currentTask.status === 'generating') {
    return getTaskStatus(currentTask);
  }

  abortController = new AbortController();

  currentTask = {
    id: Date.now().toString() + Math.random().toString(36).substring(2, 9),
    status: 'generating',
    scriptId,
    scriptName,
    progress: 'AI 正在生成...',
    generatedCode: '',
    startTime: Date.now(),
    requirement,
    currentCode,
    contextUrl
  };

  await saveGenerationTask(currentTask);

  executeAIGeneration(currentTask)
    .then(async () => {
      if (currentTask) {
        currentTask.generatedCode = stripMarkdownCodeFences(currentTask.generatedCode);
        currentTask.status = 'completed';
        currentTask.progress = '生成完成';
        await saveGenerationTask(currentTask);
      }
    })
    .catch(async (error) => {
      if (currentTask) {
        currentTask.status = 'error';
        currentTask.error = error instanceof Error ? (error.message === 'MISSING_API_KEY' ? 'MISSING_API_KEY' : error.message) : String(error);
        currentTask.progress = '生成失败';
        await saveGenerationTask(currentTask);
      }
    });

  return getTaskStatus(currentTask);
}

function cancelAIGeneration(): AIGenerationStatus {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }

  if (currentTask) {
    currentTask.status = 'error';
    currentTask.error = '用户取消';
    currentTask.progress = '已取消';
    saveGenerationTask(currentTask);
  }

  return getTaskStatus(currentTask);
}

async function getAIGenerationStatus(): Promise<AIGenerationStatus> {
  if (!currentTask) {
    currentTask = await loadGenerationTask();

    if (currentTask && currentTask.status === 'generating') {
      const elapsed = Date.now() - currentTask.startTime;
      if (elapsed > REQUEST_TIMEOUT + 30000) {
        currentTask.status = 'error';
        currentTask.error = '生成超时';
        await saveGenerationTask(currentTask);
      }
    }
  }

  return getTaskStatus(currentTask);
}

async function completeAIGeneration(): Promise<AIGenerationStatus> {
  const status = await getAIGenerationStatus();

  if (currentTask && (currentTask.status === 'completed' || currentTask.status === 'error')) {
    const finalStatus = getTaskStatus(currentTask);
    currentTask = null;
    await clearGenerationTask();
    return finalStatus;
  }

  return status;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function toChromeRunAt(runAt?: ScriptInfo['runAt']): 'document_start' | 'document_end' | 'document_idle' {
  if (runAt === 'document-start') return 'document_start';
  if (runAt === 'document-end') return 'document_end';
  return 'document_idle';
}

type UserScriptRegistration = Parameters<UserScriptsApi['register']>[0][number];

let lastRegistrationSignature = '';

function computeRegistrationSignature(scripts: ScriptInfo[]): string {
  return scripts
    .map((script) => `${script.id}:${script.updatedAt || 0}:${script.enabled ? 1 : 0}`)
    .join('|');
}

async function buildUserScriptRegistration(script: ScriptInfo): Promise<UserScriptRegistration | null> {
  const config = resolveCompatConfig(script);
  const patterns = buildRegistrationPatterns(config);
  if (patterns.matches.length === 0) return null;

  const token = await getOrCreateInstanceToken(script.id);
  const assets = await loadRuntimeAssets(config.require, config.resources);
  if (assets.warnings.length > 0) {
    console.warn(`[EdgeGenius] Script "${script.name}" asset warnings:`, assets.warnings);
  }

  return {
    id: `eg_${script.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    matches: patterns.matches,
    ...(patterns.excludeMatches.length > 0 ? { excludeMatches: patterns.excludeMatches } : {}),
    js: [{
      code: buildWrappedUserScript(script, {
        token,
        requires: assets.requires,
        resources: assets.resources,
        appVersion: APP_CONFIG.APP_VERSION
      })
    }],
    runAt: toChromeRunAt(config.runAt),
    world: 'USER_SCRIPT' as const
  };
}

async function syncUserScriptsApi(force: boolean = false): Promise<boolean> {
  const userScriptsApi = getUserScriptsApi();
  if (!userScriptsApi) return false;

  try {
    const scripts = (await getStoredScripts()).filter((script) => script.enabled);
    const existing = await userScriptsApi.getScripts().catch(() => []);
    const signature = computeRegistrationSignature(scripts);

    if (!force && signature === lastRegistrationSignature && existing.length === scripts.length) {
      return true;
    }

    const registrations: UserScriptRegistration[] = [];
    for (const script of scripts) {
      const registration = await buildUserScriptRegistration(script);
      if (registration) registrations.push(registration);
    }

    if (existing.length > 0) {
      await userScriptsApi.unregister({ ids: existing.map((script) => script.id) });
    }

    let registered = 0;
    if (registrations.length > 0) {
      try {
        await userScriptsApi.register(registrations);
        registered = registrations.length;
      } catch (batchError) {
        console.warn('[EdgeGenius] Batch userScripts registration failed, retrying one by one:', batchError);
        for (const registration of registrations) {
          try {
            await userScriptsApi.register([registration]);
            registered += 1;
          } catch (error) {
            console.warn(`[EdgeGenius] Failed to register user script ${registration.id}:`, error);
          }
        }
      }
    }

    lastRegistrationSignature = signature;
    // 全部注册失败时返回 false，让调用方回退到 executeScript 注入
    return registrations.length === 0 || registered > 0;
  } catch (e) {
    console.warn('[EdgeGenius] chrome.userScripts unavailable, falling back to executeScript:', e);
    return false;
  }
}

async function checkAndInjectScripts(tabId: number, url: string, phase: 'loading' | 'complete' | 'spa') {
  try {
    const scripts = await getStoredScripts();

    const matchedScripts = scripts.filter((script) => {
      if (!script.enabled) return false;
      return scriptMatchesUrl(url, resolveCompatConfig(script));
    });

    tabScriptCounts[tabId] = matchedScripts.length;
    await persistTabScriptCounts();
    await updateBadge(tabId);

    // Prefer native chrome.userScripts (bypasses strict CSP, supports exact runAt)
    const userScriptsActive = await syncUserScriptsApi();
    if (userScriptsActive && phase !== 'spa') {
      return;
    }

    if (!tabInjectedScripts[tabId]) {
      tabInjectedScripts[tabId] = new Set();
    }

    for (const script of matchedScripts) {
      const config = resolveCompatConfig(script);
      if (phase === 'loading' && config.runAt !== 'document-start') continue;
      const injectKey = `${script.id}@${url}`;
      if (tabInjectedScripts[tabId].has(injectKey)) continue;
      tabInjectedScripts[tabId].add(injectKey);
      void injectScriptFallback(tabId, script, config);
    }
  } catch (e) {
    console.error('[EdgeGenius] Injection failed:', e);
  }
}

async function injectScriptFallback(tabId: number, script: ScriptInfo, config: ScriptCompatConfig) {
  const sanitizedName = sanitizeScriptName(script.name);
  const injectImmediately = config.runAt === 'document-start';

  try {
    const token = await getOrCreateTabToken(script.id, tabId);
    const assets = await loadRuntimeAssets(config.require, config.resources);
    const wrappedCode = buildWrappedUserScript(script, {
      token,
      requires: assets.requires,
      resources: assets.resources,
      appVersion: APP_CONFIG.APP_VERSION
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      injectImmediately,
      world: 'MAIN',
      func: (code: string, name: string) => {
        try {
          const scriptEl = document.createElement('script');
          scriptEl.textContent = code;
          (document.head || document.documentElement).appendChild(scriptEl);
          scriptEl.remove();
        } catch (e) {
          console.error(`[GM:${name}] Injection failed (may be blocked by page CSP; enable User Scripts permission in edge://extensions):`, e);
        }
      },
      args: [wrappedCode, sanitizedName]
    });
  } catch (err) {
    console.error(`[EdgeGenius] Failed to inject script ${sanitizedName}:`, err);
  }
}

interface GmXhrAuthorization {
  ok: boolean;
  error?: string;
  statusText?: string;
}

/**
 * GM_xmlhttpRequest 的授权判定：
 * token（脚本实例凭据）→ 一次性 nonce → 脚本启用且匹配当前页面
 * → @grant GM_xmlhttpRequest → @connect 目标域白名单。
 */
async function authorizeGmXhrRequest(
  payload: GMXhrPayload,
  sender: chrome.runtime.MessageSender
): Promise<GmXhrAuthorization> {
  const senderTabUrl = sender.tab?.url;
  const senderTabId = sender.tab?.id;

  if (!senderTabUrl || !isValidUrl(senderTabUrl)) {
    return { ok: false, error: 'Unauthorized sender', statusText: 'Forbidden' };
  }

  if (!payload.url || !isValidHttpUrl(payload.url)) {
    return { ok: false, error: `Invalid URL: ${payload.url}`, statusText: 'Invalid URL' };
  }

  if (!payload.scriptId || !isValidGmToken(payload.token) || !isValidGmNonce(payload.nonce)) {
    return { ok: false, error: 'Missing script instance credentials', statusText: 'Forbidden' };
  }

  await ensureGmTokensLoaded();
  if (!gmGuard.verify(payload.scriptId, payload.token, senderTabId)) {
    return { ok: false, error: 'Invalid or expired script instance token', statusText: 'Forbidden' };
  }
  if (!gmGuard.consumeNonce(payload.scriptId, payload.nonce)) {
    return { ok: false, error: 'Replayed request nonce', statusText: 'Forbidden' };
  }

  const scripts = await getStoredScripts();
  const script = scripts.find((item) => item.id === payload.scriptId);
  if (!script || !script.enabled) {
    return { ok: false, error: 'Script not installed or disabled', statusText: 'Forbidden' };
  }

  const config = resolveCompatConfig(script);
  if (!scriptMatchesUrl(senderTabUrl, config)) {
    return { ok: false, error: 'Script does not match the current page', statusText: 'Forbidden' };
  }
  if (!grantsGMXmlHttpRequest(config.grant)) {
    return { ok: false, error: 'Script does not grant GM_xmlhttpRequest', statusText: 'Forbidden' };
  }
  if (!isConnectAllowed(config.connect, payload.url, senderTabUrl)) {
    return { ok: false, error: 'Target domain is not allowed by @connect', statusText: 'Forbidden' };
  }

  return { ok: true };
}

const GM_XHR_RESPONSE_TOO_LARGE = 'Response Too Large';

async function handleGmXhrRequest(
  payload: GMXhrPayload,
  sender: chrome.runtime.MessageSender
): Promise<Record<string, unknown>> {
  const nonce = payload.nonce;
  const authorization = await authorizeGmXhrRequest(payload, sender);
  if (!authorization.ok) {
    return {
      nonce,
      error: authorization.error,
      status: 0,
      statusText: authorization.statusText || 'Forbidden'
    };
  }

  const requestId = payload.requestId || `anon_${Date.now()}`;
  const requestedTimeout = Number(payload.timeout);
  const timeout = Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? Math.min(Math.max(requestedTimeout, 1000), GM_XHR_TIMEOUT_MAX)
    : GM_XHR_TIMEOUT;

  const controller = new AbortController();
  const entry = { scriptId: payload.scriptId as string, controller, abortedByUser: false };
  gmXhrControllers.set(requestId, entry);
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  const method = (payload.method || 'GET').toUpperCase();

  try {
    const response = await fetch(payload.url, {
      method,
      headers: payload.headers,
      body: ['GET', 'HEAD'].includes(method) ? undefined : payload.data,
      credentials: 'omit',
      redirect: 'follow',
      signal: controller.signal
    });

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > GM_XHR_MAX_RESPONSE_BYTES) {
      return { nonce, error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
    }

    const responseHeaders = Array.from(response.headers.entries())
      .map(([key, value]) => `${key}: ${value}`)
      .join('\r\n');

    if (payload.binary) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > GM_XHR_MAX_RESPONSE_BYTES) {
        return { nonce, error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
      }
      return {
        nonce,
        status: response.status,
        statusText: response.statusText,
        responseHeaders,
        responseText: '',
        responseBase64: arrayBufferToBase64(buffer),
        finalUrl: response.url
      };
    }

    const text = await response.text();
    if (text.length > GM_XHR_MAX_RESPONSE_BYTES) {
      return { nonce, error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
    }

    return {
      nonce,
      status: response.status,
      statusText: response.statusText,
      responseHeaders,
      responseText: text,
      finalUrl: response.url
    };
  } catch (error) {
    if (entry.abortedByUser) {
      return { nonce, status: 0, statusText: 'Abort', error: 'Aborted' };
    }
    const timedOut = controller.signal.aborted;
    return {
      nonce,
      status: 0,
      statusText: timedOut ? 'Timeout' : 'Network Error',
      timedOut,
      error: timedOut
        ? `Request timeout after ${timeout / 1000}s`
        : (error instanceof Error ? error.message : 'Unknown error')
    };
  } finally {
    clearTimeout(timeoutId);
    gmXhrControllers.delete(requestId);
  }
}

async function handleGmXhrAbort(
  payload: { requestId?: string; scriptId?: string; token?: string },
  sender: chrome.runtime.MessageSender
): Promise<void> {
  if (!payload.requestId || !payload.scriptId || !isValidGmToken(payload.token)) return;

  await ensureGmTokensLoaded();
  if (!gmGuard.verify(payload.scriptId, payload.token, sender.tab?.id)) return;

  const entry = gmXhrControllers.get(payload.requestId);
  if (!entry || entry.scriptId !== payload.scriptId) return;
  entry.abortedByUser = true;
  entry.controller.abort();
}

if (typeof chrome !== 'undefined' && chrome.tabs) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.user_scripts) {
      syncUserScriptsApi(true).catch(() => {});
    }
  });

  chrome.tabs.onUpdated.addListener((tabId: number, changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
    if (changeInfo.status === 'loading') {
      tabScriptCounts[tabId] = 0;
      tabInjectedScripts[tabId] = new Set();
      persistTabScriptCounts();
      updateBadge(tabId);
      if (tab.url && isValidUrl(tab.url)) {
        checkAndInjectScripts(tabId, tab.url, 'loading');
      }
      return;
    }

    if (changeInfo.url && isValidUrl(changeInfo.url)) {
      checkAndInjectScripts(tabId, changeInfo.url, 'spa');
      return;
    }

    if (changeInfo.status === 'complete' && tab.url && isValidUrl(tab.url)) {
      checkAndInjectScripts(tabId, tab.url, 'complete');
    }
  });

  chrome.tabs.onActivated.addListener((activeInfo: chrome.tabs.TabActiveInfo) => {
    updateBadge(activeInfo.tabId);
  });

  chrome.tabs.onRemoved.addListener((tabId: number) => {
    delete tabScriptCounts[tabId];
    delete tabInjectedScripts[tabId];
    persistTabScriptCounts();
  });

  chrome.runtime.onMessage.addListener((message: { type: string; payload: unknown }, sender: chrome.runtime.MessageSender, sendResponse: (response?: unknown) => void) => {
    if (sender.id && sender.id !== chrome.runtime.id) {
      return false;
    }

    if (message.type === 'SCRIPT_LOG') {
      const payload = message.payload as {
        scriptId: string;
        scriptName: string;
        level: 'log' | 'warn' | 'error' | 'info';
        message: string;
        url?: string;
      };
      if (payload?.scriptId && payload?.message) {
        appendScriptLog({
          scriptId: payload.scriptId,
          scriptName: payload.scriptName || 'Unknown',
          level: payload.level || 'log',
          message: payload.message,
          url: payload.url || sender.tab?.url,
          timestamp: Date.now()
        });
      }
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === 'GM_XHR_ABORT') {
      const payload = message.payload as { requestId?: string; scriptId?: string; token?: string };
      void handleGmXhrAbort(payload, sender);
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === 'GM_XHR') {
      const payload = message.payload as GMXhrPayload;
      handleGmXhrRequest(payload, sender)
        .then((response) => {
          sendResponse(response);
        })
        .catch((error) => {
          sendResponse({
            nonce: payload.nonce,
            error: error instanceof Error ? error.message : 'Unknown error',
            status: 0,
            statusText: 'Error'
          });
        });
      return true;
    }

    if (message.type === 'AI_GENERATE_START') {
      const payload = message.payload as {
        requirement: string;
        scriptId: string | null;
        scriptName: string;
        currentCode?: string;
        contextUrl?: string;
      };

      startAIGeneration(
        payload.requirement,
        payload.scriptId,
        payload.scriptName,
        payload.currentCode,
        payload.contextUrl
      ).then((status) => {
        sendResponse(status);
      });

      return true;
    }

    if (message.type === 'AI_GENERATE_STATUS') {
      getAIGenerationStatus().then((status) => {
        sendResponse(status);
      });
      return true;
    }

    if (message.type === 'AI_GENERATE_CANCEL') {
      const status = cancelAIGeneration();
      sendResponse(status);
      return true;
    }

    if (message.type === 'AI_GENERATE_COMPLETE') {
      completeAIGeneration().then((status) => {
        sendResponse(status);
      });
      return true;
    }
  });
}
