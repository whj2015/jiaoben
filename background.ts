// background.ts
// 该文件在 Service Worker 环境中运行

import { AIGenerationStatus, AIGenerationTask } from './types';
import { buildWrappedUserScript, sanitizeScriptName } from './domain/gmWrapper';
import {
  buildRegistrationPatterns,
  grantsGMXmlHttpRequest,
  isConnectAllowed,
  resolveCompatConfig,
  scriptMatchesUrl,
  ScriptCompatConfig
} from './domain/scriptMatch';
import {
  GmRequestGuard,
  GmTokenRecord,
  canonicalizeGmAbortParams,
  canonicalizeGmLogParams,
  canonicalizeGmParams,
  generateGmToken,
  isValidGmNonce,
  sanitizeGmHeaders,
  verifyGmNonce
} from './domain/gmAuth';
import { evaluateGmRedirect, GM_XHR_MAX_REDIRECTS, isGmRedirectStatus } from './domain/gmRedirect';
import { decideFallbackInjection, InjectionPhase } from './domain/injectionPolicy';
import { planFallbackInjection } from './domain/injectionPlan';
import { buildRegistrationOutcome, computeScriptRegistrationSignature, planRegistration } from './domain/registrationPlan';
import { createSerialQueue } from './domain/serialQueue';
import { loadRuntimeAssets } from './services/gmAssets';
import { resolveProviderCredentials } from './services/settingsService';
import { runScriptGeneration } from './services/ai/generation';
import {
  appendTaskChunk,
  createGenerationTask,
  isTaskGenerating,
  markTaskCancelled,
  markTaskCompleted,
  markTaskFailed,
  markTaskTimedOut,
  toGenerationStatus
} from './services/ai/task';
import { APP_CONFIG } from './config/appConfig';

/** 生成任务超过该时长仍未结束则判定为超时（请求超时 120s + 30s 缓冲） */
const AI_TASK_STALE_TIMEOUT = 150000;
const GM_XHR_TIMEOUT = 60000;
const GM_XHR_TIMEOUT_MAX = 120000;
const GM_XHR_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const SAVE_TASK_THROTTLE_MS = 300;
const LOG_STORAGE_KEY = 'script_logs';
const MAX_LOGS_PER_SCRIPT = 100;
const MAX_TOTAL_LOGS = 1000;
const TAB_COUNTS_SESSION_KEY = 'tab_script_counts';
const REGISTRATION_SIGNATURES_KEY = 'script_registration_signatures';
const REGISTRATION_STRATEGY_KEY = 'registration_strategy_full';
const SCRIPT_LOG_ENABLED_KEY = 'script_logs_enabled';
const GM_TOKEN_STORAGE_KEY = 'gm_instance_tokens_v1';
const GM_TOKEN_SAVE_THROTTLE_MS = 500;
const TAB_TOKEN_TTL_MS = 10 * 60 * 1000;
const SCRIPT_LOG_FLUSH_MS = 500;
const MAX_PENDING_SCRIPT_LOGS = 100;

let currentTask: AIGenerationTask | null = null;
let currentGenerationId = 0;
let abortController: AbortController | null = null;
let saveTaskTimer: ReturnType<typeof setTimeout> | null = null;

function isActiveGeneration(task: AIGenerationTask, generationId: number): boolean {
  return (
    currentGenerationId === generationId &&
    currentTask === task &&
    isTaskGenerating(task)
  );
}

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
  configureWorld?: (options: { messaging?: boolean }) => Promise<void>;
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
let gmRuntimeTransportPromise: Promise<boolean> | null = null;
const gmXhrControllers = new Map<string, { scriptId: string; tabId?: number; controller: AbortController; abortedByUser: boolean }>();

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
 * 原生 userScripts 直连：配置 USER_SCRIPT world 允许 runtime messaging。
 * 支持且配置成功时包装层走 runtime；否则回退页面 postMessage。
 */
async function ensureGmRuntimeTransport(): Promise<boolean> {
  if (!gmRuntimeTransportPromise) {
    gmRuntimeTransportPromise = (async () => {
      const api = getUserScriptsApi();
      if (!api || typeof api.configureWorld !== 'function') {
        return false;
      }
      try {
        await api.configureWorld({ messaging: true });
        return true;
      } catch (error) {
        console.warn('[EdgeGenius] Failed to configure userScripts messaging; falling back to page bridge:', error);
        return false;
      }
    })();
  }
  return gmRuntimeTransportPromise;
}

/**
 * 脚本实例 token：注册/更新时轮换，每脚本仅保留一个实例 token，
 * 写入包装代码（原生链路下页面读不到），用于证明请求来自该脚本实例。
 */
async function rotateInstanceToken(scriptId: string): Promise<string> {
  await ensureGmTokensLoaded();
  const token = generateGmToken();
  gmGuard.registerToken(scriptId, token);
  schedulePersistGmTokens();
  return token;
}

/**
 * executeScript(MAIN) 回退注入时页面可以读到包装代码和消息，
 * 因此使用绑定 scriptId:tabId 的 tab token（覆盖复用、10 分钟 TTL），缩小暴露面。
 */
async function getOrCreateTabToken(scriptId: string, tabId: number): Promise<string> {
  await ensureGmTokensLoaded();
  const existing = gmGuard.getTabToken(scriptId, tabId);
  if (existing) return existing;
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

let scriptLoggingEnabledCache: boolean | null = null;

/**
 * 脚本日志持久化默认关闭（GM_log 仍然会打到页面控制台）。
 * 需要排查时把 storage.local 的 script_logs_enabled 置为 true 即可，
 * 避免每条日志都全量读写 chrome.storage.local 拖慢注入。
 */
async function isScriptLoggingEnabled(): Promise<boolean> {
  if (scriptLoggingEnabledCache !== null) return scriptLoggingEnabledCache;
  try {
    const result = await chrome.storage.local.get([SCRIPT_LOG_ENABLED_KEY]);
    scriptLoggingEnabledCache = result[SCRIPT_LOG_ENABLED_KEY] === true;
  } catch {
    scriptLoggingEnabledCache = false;
  }
  return scriptLoggingEnabledCache;
}

let pendingScriptLogs: StoredScriptLog[] = [];
let scriptLogFlushTimer: ReturnType<typeof setTimeout> | null = null;

function queueScriptLog(entry: Omit<StoredScriptLog, 'id'>): void {
  const newLog: StoredScriptLog = {
    ...entry,
    message: String(entry.message || '').substring(0, 2000),
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  };
  pendingScriptLogs.push(newLog);
  if (pendingScriptLogs.length > MAX_PENDING_SCRIPT_LOGS) {
    pendingScriptLogs.splice(0, pendingScriptLogs.length - MAX_PENDING_SCRIPT_LOGS);
  }
  if (!scriptLogFlushTimer) {
    scriptLogFlushTimer = setTimeout(() => {
      scriptLogFlushTimer = null;
      void flushPendingScriptLogs();
    }, SCRIPT_LOG_FLUSH_MS);
  }
}

async function flushPendingScriptLogs(): Promise<void> {
  if (scriptLogFlushTimer) {
    clearTimeout(scriptLogFlushTimer);
    scriptLogFlushTimer = null;
  }
  if (pendingScriptLogs.length === 0) return;
  const batch = pendingScriptLogs;
  pendingScriptLogs = [];
  try {
    const result = await chrome.storage.local.get([LOG_STORAGE_KEY]);
    let logs: StoredScriptLog[] = Array.isArray(result[LOG_STORAGE_KEY]) ? result[LOG_STORAGE_KEY] : [];
    logs = [...batch.slice().reverse(), ...logs];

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
    console.warn('[Background] Failed to store script logs:', e);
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

async function executeAIGeneration(
  task: AIGenerationTask,
  generationId: number,
  signal: AbortSignal
): Promise<void> {
  const credentials = await resolveProviderCredentials();
  if (!isActiveGeneration(task, generationId)) return;

  await runScriptGeneration({
    requirement: task.requirement,
    currentCode: task.currentCode,
    contextUrl: task.contextUrl,
    credentials,
    signal,
    onChunk: (text: string) => {
      // 旧任务回调不得影响取消后启动的新任务
      if (!isActiveGeneration(task, generationId)) return;
      appendTaskChunk(task, text);
      scheduleSaveGenerationTask(task);
    }
  });
}

async function startAIGeneration(
  requirement: string,
  scriptId: string | null,
  scriptName: string,
  currentCode?: string,
  contextUrl?: string
): Promise<AIGenerationStatus> {
  if (currentTask && isTaskGenerating(currentTask)) {
    return toGenerationStatus(currentTask);
  }

  const generationId = ++currentGenerationId;
  const controller = new AbortController();
  abortController = controller;

  const task = createGenerationTask({
    scriptId,
    scriptName,
    requirement,
    currentCode,
    contextUrl
  });
  currentTask = task;

  await saveGenerationTask(task);

  executeAIGeneration(task, generationId, controller.signal)
    .then(async () => {
      if (!isActiveGeneration(task, generationId)) return;
      markTaskCompleted(task);
      await saveGenerationTask(task);
    })
    .catch(async (error) => {
      if (!isActiveGeneration(task, generationId)) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      markTaskFailed(task, error);
      await saveGenerationTask(task);
    });

  return toGenerationStatus(task);
}

function cancelAIGeneration(): AIGenerationStatus {
  // 使所有旧回调立即失效
  currentGenerationId += 1;

  if (abortController) {
    abortController.abort();
    abortController = null;
  }

  const task = currentTask;
  if (task && isTaskGenerating(task)) {
    markTaskCancelled(task);
    void saveGenerationTask(task);
  }

  return toGenerationStatus(currentTask);
}

async function getAIGenerationStatus(): Promise<AIGenerationStatus> {
  if (!currentTask) {
    currentTask = await loadGenerationTask();

    if (currentTask && markTaskTimedOut(currentTask, AI_TASK_STALE_TIMEOUT)) {
      await saveGenerationTask(currentTask);
    }
  }

  return toGenerationStatus(currentTask);
}

async function completeAIGeneration(): Promise<AIGenerationStatus> {
  const status = await getAIGenerationStatus();

  if (currentTask && (currentTask.status === 'completed' || currentTask.status === 'error')) {
    const finalStatus = toGenerationStatus(currentTask);
    currentGenerationId += 1;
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

const registrationQueue = createSerialQueue();

/** userScripts 注册 id 与本地脚本 id 的稳定映射 */
function toRegistrationId(scriptId: string): string {
  return `eg_${scriptId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

/**
 * 注册签名持久化在 chrome.storage.session：
 * SW 冷启动后能恢复，不再因为内存丢失而全量重来；也保证已注册代码里的 token 仍然有效。
 */
async function loadRegistrationSignatures(): Promise<Record<string, string>> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return {};
    const data = await chrome.storage.session.get([REGISTRATION_SIGNATURES_KEY]);
    const stored = data[REGISTRATION_SIGNATURES_KEY];
    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function saveRegistrationSignatures(signatures: Record<string, string>): Promise<void> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
    await chrome.storage.session.set({ [REGISTRATION_SIGNATURES_KEY]: signatures });
  } catch {
    // 忽略 session storage 写入失败，下次会按未知签名重新注册
  }
}

/**
 * 回退开关：置为 true 时退回旧的全量 unregister + register 路径，
 * 注册出问题时可在扩展的 storage 里临时切回。
 */
async function isLegacyFullRegistrationEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.local.get([REGISTRATION_STRATEGY_KEY]);
    return result[REGISTRATION_STRATEGY_KEY] === true;
  } catch {
    return false;
  }
}

async function buildUserScriptRegistration(
  script: ScriptInfo,
  transport: 'runtime' | 'page'
): Promise<UserScriptRegistration | null> {
  const config = resolveCompatConfig(script);
  const patterns = buildRegistrationPatterns(config);
  if (patterns.matches.length === 0) return null;

  const token = await rotateInstanceToken(script.id);
  const assets = await loadRuntimeAssets(config.require, config.resources);
  if (assets.warnings.length > 0) {
    console.warn(`[EdgeGenius] Script "${script.name}" asset warnings:`, assets.warnings);
  }

  return {
    id: toRegistrationId(script.id),
    matches: patterns.matches,
    ...(patterns.excludeMatches.length > 0 ? { excludeMatches: patterns.excludeMatches } : {}),
    js: [{
      code: buildWrappedUserScript(script, {
        token,
        transport,
        requires: assets.requires,
        resources: assets.resources,
        appVersion: APP_CONFIG.APP_VERSION
      })
    }],
    runAt: toChromeRunAt(config.runAt),
    world: 'USER_SCRIPT' as const
  };
}

/**
 * 注册入口：所有调用都经过串行队列，避免并发 unregister 把刚注册的批次删掉。
 */
function syncUserScriptsApi(force: boolean = false): Promise<{ ok: boolean; failedIds: string[] }> {
  return registrationQueue(() => syncUserScriptsApiOnce(force));
}

async function syncUserScriptsApiOnce(force: boolean): Promise<{ ok: boolean; failedIds: string[] }> {
  const userScriptsApi = getUserScriptsApi();
  if (!userScriptsApi) return { ok: false, failedIds: [] };

  try {
    const transport: 'runtime' | 'page' = (await ensureGmRuntimeTransport()) ? 'runtime' : 'page';
    const scripts = (await getStoredScripts()).filter((script) => script.enabled);
    const desired = scripts.map((script) => ({
      id: toRegistrationId(script.id),
      signature: computeScriptRegistrationSignature(script, transport),
      script
    }));

    const existing = await userScriptsApi.getScripts().catch(() => []);
    const knownSignatures = await loadRegistrationSignatures();
    const strategy = (await isLegacyFullRegistrationEnabled()) ? 'full' : 'diff';

    const plan = planRegistration({
      desired: desired.map((item) => ({ id: item.id, signature: item.signature })),
      existingIds: existing.map((item) => item.id),
      knownSignatures,
      strategy,
      force
    });

    if (plan.mode === 'skip') return { ok: true, failedIds: [] };

    if (plan.toUnregister.length > 0) {
      await userScriptsApi.unregister({ ids: plan.toUnregister });
    }

    const nextSignatures: Record<string, string> = { ...knownSignatures };
    for (const id of plan.toUnregister) {
      delete nextSignatures[id];
    }

    const desiredById = new Map(desired.map((item) => [item.id, item]));
    const failedIds = new Set<string>();

    // 先尝试批量注册；失败时逐个重试，避免一个脚本拖垮整批
    const pending: UserScriptRegistration[] = [];
    const pendingIds: string[] = [];
    for (const id of plan.toRegister) {
      const target = desiredById.get(id);
      if (!target) continue;
      const registration = await buildUserScriptRegistration(target.script, transport);
      if (!registration) {
        delete nextSignatures[id];
        failedIds.add(id);
        continue;
      }
      pending.push(registration);
      pendingIds.push(id);
    }

    if (pending.length > 0) {
      try {
        await userScriptsApi.register(pending);
        pendingIds.forEach((id) => {
          nextSignatures[id] = desiredById.get(id)?.signature || '';
        });
      } catch (batchError) {
        console.warn('[EdgeGenius] Batch userScripts registration failed, retrying one by one:', batchError);
        for (let index = 0; index < pending.length; index += 1) {
          const registration = pending[index];
          const id = pendingIds[index];
          try {
            await userScriptsApi.register([registration]);
            nextSignatures[id] = desiredById.get(id)?.signature || '';
          } catch (error) {
            delete nextSignatures[id];
            failedIds.add(id);
            console.warn(`[EdgeGenius] Failed to register user script ${registration.id}:`, error);
          }
        }
      }
    }

    // 只保留当前应有的签名，避免残留
    const desiredIds = new Set(desired.map((item) => item.id));
    for (const key of Object.keys(nextSignatures)) {
      if (!desiredIds.has(key)) delete nextSignatures[key];
    }
    await saveRegistrationSignatures(nextSignatures);

    // 只有全部应注册脚本都成功才视为原生可用；失败 id 交给调用方按脚本粒度回退
    return buildRegistrationOutcome(desired.map((item) => item.id), failedIds);
  } catch (e) {
    console.warn('[EdgeGenius] chrome.userScripts unavailable, falling back to executeScript:', e);
    return { ok: false, failedIds: [] };
  }
}

async function checkAndInjectScripts(tabId: number, url: string, phase: InjectionPhase) {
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
    const syncOutcome = await syncUserScriptsApi();
    const userScriptsActive = syncOutcome.ok;
    if (syncOutcome.failedIds.length > 0) {
      console.warn('[EdgeGenius] Some user scripts failed to register; falling back for failed scripts:', syncOutcome.failedIds);
    }
    const decision = decideFallbackInjection(userScriptsActive, phase);
    if (!decision.useFallback) {
      if (decision.reason === 'native-active-spa') {
        console.info(
          '[EdgeGenius] chrome.userScripts is active; skipping inline fallback re-injection for SPA navigation:',
          url
        );
      }
      return;
    }

    if (decision.reason === 'native-unavailable' && phase !== 'loading') {
      console.info(
        `[EdgeGenius] chrome.userScripts unavailable; using executeScript fallback injection (phase: ${phase}). Enable "Allow User Scripts" to avoid page CSP restrictions.`
      );
    }

    if (!tabInjectedScripts[tabId]) {
      tabInjectedScripts[tabId] = new Set();
    }

    // 同一文档内按脚本 id 去重（不再用 scriptId@url，避免 SPA 换 URL 后重复注入）
    const allCandidates = matchedScripts.map((script) => ({
      script,
      config: resolveCompatConfig(script)
    }));
    const failedRegistrationIds = new Set(syncOutcome.failedIds);
    const candidates = failedRegistrationIds.size > 0
      ? allCandidates.filter((item) => failedRegistrationIds.has(toRegistrationId(item.script.id)))
      : allCandidates;
    const injectionPlan = planFallbackInjection(
      candidates.map((item) => ({ id: item.script.id, runAt: item.config.runAt })),
      phase,
      tabInjectedScripts[tabId]
    );
    tabInjectedScripts[tabId] = new Set(injectionPlan.injectedIds);

    for (const candidate of injectionPlan.toInject) {
      const target = candidates.find((item) => item.script.id === candidate.id);
      if (!target) continue;
      void injectScriptFallback(tabId, target.script, target.config);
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
      transport: 'page',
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
  config?: ScriptCompatConfig;
}

async function verifyGmActionNonce(
  scriptId: string,
  canonical: string,
  nonce: string,
  tabId?: number
): Promise<{ ok: boolean; error?: string }> {
  if (!isValidGmNonce(nonce)) {
    return { ok: false, error: 'Invalid request nonce' };
  }
  await ensureGmTokensLoaded();
  const tokens = gmGuard.getValidTokens(scriptId, tabId);
  if (tokens.length === 0) {
    return { ok: false, error: 'Invalid or expired script instance token' };
  }
  const valid = tokens.some((token) => verifyGmNonce(token, scriptId, canonical, nonce));
  if (!valid) {
    return { ok: false, error: 'Invalid request nonce signature' };
  }
  if (!gmGuard.consumeNonce(scriptId, nonce)) {
    return { ok: false, error: 'Replayed request nonce' };
  }
  return { ok: true };
}

/**
 * GM_xmlhttpRequest 的授权判定：
 * 一次性 nonce（用当前有效 token 验签）→ 脚本启用且匹配当前页面
 * → @grant GM_xmlhttpRequest → @connect 目标域白名单。
 * 请求本身不携带 token。
 */
async function authorizeGmXhrRequest(
  payload: GMXhrPayload,
  sender: chrome.runtime.MessageSender
): Promise<GmXhrAuthorization> {
  const senderTabUrl = sender.tab?.url || sender.url;
  const senderTabId = sender.tab?.id;

  if (!senderTabUrl || !isValidUrl(senderTabUrl)) {
    return { ok: false, error: 'Unauthorized sender', statusText: 'Forbidden' };
  }

  if (!payload.url || !isValidHttpUrl(payload.url)) {
    return { ok: false, error: `Invalid URL: ${payload.url}`, statusText: 'Invalid URL' };
  }

  if (!payload.scriptId || !isValidGmNonce(payload.nonce)) {
    return { ok: false, error: 'Missing script request nonce', statusText: 'Forbidden' };
  }

  const headers = sanitizeGmHeaders(payload.headers);
  const timeout = typeof payload.timeout === 'number' && Number.isFinite(payload.timeout) ? payload.timeout : 0;
  const canonical = canonicalizeGmParams({
    method: payload.method || 'GET',
    url: payload.url,
    headers,
    data: payload.data,
    binary: Boolean(payload.binary),
    timeout
  });
  const nonceResult = await verifyGmActionNonce(payload.scriptId, canonical, payload.nonce, senderTabId);
  if (!nonceResult.ok) {
    return { ok: false, error: nonceResult.error, statusText: 'Forbidden' };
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

  return { ok: true, config };
}

const GM_XHR_RESPONSE_TOO_LARGE = 'Response Too Large';

async function handleGmXhrRequest(
  payload: GMXhrPayload,
  sender: chrome.runtime.MessageSender
): Promise<Record<string, unknown>> {
  const authorization = await authorizeGmXhrRequest(payload, sender);
  if (!authorization.ok) {
    return {
      error: authorization.error,
      status: 0,
      statusText: authorization.statusText || 'Forbidden'
    };
  }
  const config = authorization.config as ScriptCompatConfig;
  const senderTabUrl = sender.tab?.url || sender.url || '';

  const requestId = payload.requestId || `anon_${Date.now()}`;
  const requestedTimeout = Number(payload.timeout);
  const timeout = Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? Math.min(Math.max(requestedTimeout, 1000), GM_XHR_TIMEOUT_MAX)
    : GM_XHR_TIMEOUT;

  const controller = new AbortController();
  const entry = {
    scriptId: payload.scriptId as string,
    tabId: sender.tab?.id,
    controller,
    abortedByUser: false
  };
  gmXhrControllers.set(requestId, entry);
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  let currentUrl = payload.url;
  let currentMethod = (payload.method || 'GET').toUpperCase();
  let currentHeaders = sanitizeGmHeaders(payload.headers);
  let currentData = payload.data;
  let redirectCount = 0;

  try {
    let finalResponse: Response | null = null;
    while (true) {
      const response = await fetch(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: ['GET', 'HEAD'].includes(currentMethod) ? undefined : currentData,
        credentials: 'omit',
        redirect: 'manual',
        signal: controller.signal
      });

      if (response.type === 'opaqueredirect' || response.status === 0) {
        return { error: 'Opaque redirect is not allowed', status: 0, statusText: 'Redirect Blocked' };
      }

      if (isGmRedirectStatus(response.status)) {
        const decision = evaluateGmRedirect({
          status: response.status,
          location: response.headers.get('location'),
          currentUrl,
          method: currentMethod,
          headers: currentHeaders,
          data: currentData,
          connect: config.connect,
          pageUrl: senderTabUrl,
          redirectCount,
          maxRedirects: GM_XHR_MAX_REDIRECTS
        });
        if (decision.action === 'reject') {
          return { error: `Redirect blocked: ${decision.reason}`, status: 0, statusText: 'Redirect Blocked' };
        }
        currentUrl = decision.url;
        currentMethod = decision.method;
        currentHeaders = decision.headers;
        currentData = decision.data;
        redirectCount = decision.redirectCount;
        try {
          if (response.body) void response.body.cancel().catch(() => {});
        } catch {
          // Ignore redirect body cancellation errors
        }
        continue;
      }

      finalResponse = response;
      break;
    }

    if (!finalResponse) {
      return { error: 'No response received', status: 0, statusText: 'Network Error' };
    }
    const response = finalResponse;
    const finalUrl = response.url || currentUrl;

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > GM_XHR_MAX_RESPONSE_BYTES) {
      return { error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
    }

    const responseHeaders = Array.from(response.headers.entries())
      .map(([key, value]) => `${key}: ${value}`)
      .join('\r\n');

    if (payload.binary) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > GM_XHR_MAX_RESPONSE_BYTES) {
        return { error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
      }
      return {
        status: response.status,
        statusText: response.statusText,
        responseHeaders,
        responseText: '',
        responseBase64: arrayBufferToBase64(buffer),
        finalUrl
      };
    }

    const text = await response.text();
    if (text.length > GM_XHR_MAX_RESPONSE_BYTES) {
      return { error: 'Response too large', status: 0, statusText: GM_XHR_RESPONSE_TOO_LARGE };
    }

    return {
      status: response.status,
      statusText: response.statusText,
      responseHeaders,
      responseText: text,
      finalUrl
    };
  } catch (error) {
    if (entry.abortedByUser) {
      return { status: 0, statusText: 'Abort', error: 'Aborted' };
    }
    const timedOut = controller.signal.aborted;
    return {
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
  payload: { requestId?: string; scriptId?: string; nonce?: string },
  sender: chrome.runtime.MessageSender
): Promise<void> {
  if (!payload.requestId || !payload.scriptId || !isValidGmNonce(payload.nonce)) return;

  const senderTabId = sender.tab?.id;
  const nonceResult = await verifyGmActionNonce(
    payload.scriptId,
    canonicalizeGmAbortParams(payload.requestId),
    payload.nonce,
    senderTabId
  );
  if (!nonceResult.ok) return;

  const entry = gmXhrControllers.get(payload.requestId);
  if (!entry || entry.scriptId !== payload.scriptId) return;
  if (entry.tabId !== undefined && senderTabId !== undefined && entry.tabId !== senderTabId) return;
  entry.abortedByUser = true;
  entry.controller.abort();
}

async function handleScriptLogMessage(
  payload: {
    scriptId?: string;
    scriptName?: string;
    level?: string;
    message?: string;
    url?: string;
    nonce?: string;
  },
  sender: chrome.runtime.MessageSender
): Promise<boolean> {
  if (!payload || typeof payload.scriptId !== 'string' || payload.scriptId.length === 0 || payload.scriptId.length > 512) {
    return false;
  }
  if (!isValidGmNonce(payload.nonce)) return false;
  if (typeof payload.message !== 'string' || payload.message.length === 0 || payload.message.length > 2000) {
    return false;
  }
  if (
    payload.level !== 'log' &&
    payload.level !== 'warn' &&
    payload.level !== 'error' &&
    payload.level !== 'info'
  ) {
    return false;
  }

  const senderTabUrl = sender.tab?.url || sender.url;
  const senderTabId = sender.tab?.id;
  if (!senderTabUrl || !isValidUrl(senderTabUrl)) return false;

  const scriptName = typeof payload.scriptName === 'string' && payload.scriptName.length > 0 && payload.scriptName.length <= 256
    ? payload.scriptName
    : 'Unknown';
  const url = typeof payload.url === 'string' && payload.url.length > 0 && payload.url.length <= 8192
    ? payload.url
    : senderTabUrl;
  const canonical = canonicalizeGmLogParams({
    level: payload.level,
    message: payload.message,
    url,
    scriptName
  });
  const nonceResult = await verifyGmActionNonce(payload.scriptId, canonical, payload.nonce, senderTabId);
  if (!nonceResult.ok) return false;

  const scripts = await getStoredScripts();
  const script = scripts.find((item) => item.id === payload.scriptId);
  if (!script || !script.enabled) return false;

  const config = resolveCompatConfig(script);
  if (!scriptMatchesUrl(senderTabUrl, config)) return false;

  const enabled = await isScriptLoggingEnabled();
  if (!enabled) return true;

  queueScriptLog({
    scriptId: payload.scriptId,
    scriptName,
    level: payload.level,
    message: payload.message.substring(0, 2000),
    url,
    timestamp: Date.now()
  });
  return true;
}

if (typeof chrome !== 'undefined' && chrome.tabs) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.user_scripts) {
      syncUserScriptsApi().catch(() => {});
    }
    if (changes[SCRIPT_LOG_ENABLED_KEY]) {
      scriptLoggingEnabledCache = null;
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

  const extensionMessageListener = (
    message: { type: string; payload: unknown },
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ) => {
    if (sender.id && sender.id !== chrome.runtime.id) {
      return false;
    }

    if (message.type === 'SCRIPT_LOG') {
      const payload = message.payload as {
        scriptId?: string;
        scriptName?: string;
        level?: string;
        message?: string;
        url?: string;
        nonce?: string;
      };
      void handleScriptLogMessage(payload, sender)
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'GM_XHR_ABORT') {
      const payload = message.payload as { requestId?: string; scriptId?: string; nonce?: string };
      void handleGmXhrAbort(payload, sender)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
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
  };

  chrome.runtime.onMessage.addListener(extensionMessageListener);

  // 原生 userScripts messaging 直连：USER_SCRIPT world 通过 runtime.sendMessage 直达 background
  const runtimeWithUserScriptMessages = chrome.runtime as unknown as {
    onUserScriptMessage?: {
      addListener: (listener: typeof extensionMessageListener) => void;
    };
  };
  if (runtimeWithUserScriptMessages.onUserScriptMessage?.addListener) {
    runtimeWithUserScriptMessages.onUserScriptMessage.addListener(extensionMessageListener);
  }
}
