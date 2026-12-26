/**
 * GM 通道桥接：GmRequestGuard 生命周期、token 持久化、鉴权、
 * GM_xmlhttpRequest / abort 与脚本日志接收。
 */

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
} from '../domain/gmAuth';
import { evaluateGmRedirect, GM_XHR_MAX_REDIRECTS, isGmRedirectStatus } from '../domain/gmRedirect';
import {
  grantsGMXmlHttpRequest,
  isConnectAllowed,
  resolveCompatConfig,
  scriptMatchesUrl,
  ScriptCompatConfig
} from '../domain/scriptMatch';
import { getStoredScripts, getUserScriptsApi, isValidHttpUrl, isValidUrl } from './shared';

const GM_XHR_TIMEOUT = 60000;
const GM_XHR_TIMEOUT_MAX = 120000;
const GM_XHR_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const LOG_STORAGE_KEY = 'script_logs';
const MAX_LOGS_PER_SCRIPT = 100;
const MAX_TOTAL_LOGS = 1000;
export const SCRIPT_LOG_ENABLED_KEY = 'script_logs_enabled';
const GM_TOKEN_STORAGE_KEY = 'gm_instance_tokens_v1';
const GM_TOKEN_SAVE_THROTTLE_MS = 500;
const TAB_TOKEN_TTL_MS = 10 * 60 * 1000;
const SCRIPT_LOG_FLUSH_MS = 500;
const MAX_PENDING_SCRIPT_LOGS = 100;

export interface XHRPayload {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  binary?: boolean;
}

export interface GMXhrPayload extends XHRPayload {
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

interface GmXhrAuthorization {
  ok: boolean;
  error?: string;
  statusText?: string;
  config?: ScriptCompatConfig;
}

const gmGuard = new GmRequestGuard();
let gmTokensLoaded = false;
let gmTokenSaveTimer: ReturnType<typeof setTimeout> | null = null;
let gmRuntimeTransportPromise: Promise<boolean> | null = null;
let initialized = false;
const gmXhrControllers = new Map<string, { scriptId: string; tabId?: number; controller: AbortController; abortedByUser: boolean }>();

/** 模块级单例显式初始化（幂等）；token 仍按首次使用时从 session storage 懒恢复。 */
export function initGmBridge(): void {
  if (initialized) return;
  initialized = true;
}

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
export async function ensureGmRuntimeTransport(): Promise<boolean> {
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
export async function rotateInstanceToken(scriptId: string): Promise<string> {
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
export async function getOrCreateTabToken(scriptId: string, tabId: number): Promise<string> {
  await ensureGmTokensLoaded();
  const existing = gmGuard.getTabToken(scriptId, tabId);
  if (existing) return existing;
  const token = generateGmToken();
  gmGuard.registerToken(scriptId, token, { tabId, ttlMs: TAB_TOKEN_TTL_MS });
  schedulePersistGmTokens();
  return token;
}

let scriptLoggingEnabledCache: boolean | null = null;

/** 设置变更时清空日志开关缓存，下次读取重新从 storage.local 判定。 */
export function invalidateScriptLoggingCache(): void {
  scriptLoggingEnabledCache = null;
}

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

export async function handleGmXhrRequest(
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

export async function handleGmXhrAbort(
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

export async function handleScriptLogMessage(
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
