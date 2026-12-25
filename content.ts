// content.ts
// 运行在 Isolated World，负责在页面脚本和后台(Background)之间转发消息
// 页面里任何脚本都能 postMessage，因此这里只做格式校验与白名单转发，
// 真正的授权（脚本实例 token 验签 nonce + 匹配 + @grant/@connect）在 background 完成。
// 请求、abort、日志与响应都不携带 token；响应不回显 nonce。

const GM_XHR_REQUEST = 'EG_GM_xhr_request';
const GM_XHR_RESPONSE = 'EG_GM_xhr_response';
const GM_XHR_ABORT = 'EG_GM_xhr_abort';
const SCRIPT_LOG_EVENT = 'EG_SCRIPT_LOG';

const MAX_REQUEST_BODY_LENGTH = 5 * 1024 * 1024;
const MAX_LOG_LENGTH = 2000;
const MAX_ID_LENGTH = 512;
const MAX_NONCE_LENGTH = 256;
const MAX_HEADER_COUNT = 100;
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const NONCE_PATTERN = /^[a-f0-9]{16,64}\.[a-f0-9]{64}$/i;
const RESPONSE_WHITELIST = [
  'requestId',
  'status',
  'statusText',
  'responseHeaders',
  'responseText',
  'responseBase64',
  'finalUrl',
  'error',
  'timedOut'
] as const;

interface GMXhrRequestMessage {
  type: string;
  requestId: string;
  scriptId?: string;
  nonce?: string;
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  binary?: boolean;
  timeout?: number;
}

interface ScriptLogMessage {
  type: string;
  scriptId: string;
  scriptName: string;
  level: 'log' | 'warn' | 'error' | 'info';
  message: string;
  url?: string;
  nonce?: string;
}

const isHttpUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const isNonEmptyString = (value: unknown, maxLength: number = MAX_ID_LENGTH): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= maxLength;

const isValidNonce = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_NONCE_LENGTH && NONCE_PATTERN.test(value);

const sanitizeHeaders = (headers: unknown): Record<string, string> | undefined => {
  if (!headers || typeof headers !== 'object') return undefined;
  const result: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (count >= MAX_HEADER_COUNT) break;
    if (!isNonEmptyString(key, 256)) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    result[key] = String(value).substring(0, 4096);
    count += 1;
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

const getTargetOrigin = (): string =>
  window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';

const postResponse = (payload: Record<string, unknown>) => {
  const safe: Record<string, unknown> = { type: GM_XHR_RESPONSE };
  for (const key of RESPONSE_WHITELIST) {
    if (payload[key] !== undefined) {
      safe[key] = payload[key];
    }
  }
  window.postMessage(safe, getTargetOrigin());
};

const handleScriptLog = async (payload: Partial<ScriptLogMessage>) => {
  if (!isNonEmptyString(payload.scriptId, MAX_ID_LENGTH)) return;
  if (!isValidNonce(payload.nonce)) return;
  const level = payload.level === 'warn' || payload.level === 'error' || payload.level === 'info' ? payload.level : 'log';
  if (typeof payload.message !== 'string') return;
  const message = payload.message.substring(0, MAX_LOG_LENGTH);
  const scriptName = isNonEmptyString(payload.scriptName, 256) ? payload.scriptName : 'Unknown';
  const url = isNonEmptyString(payload.url, 8192) && isHttpUrl(payload.url) ? payload.url : window.location.href;

  try {
    await chrome.runtime.sendMessage({
      type: 'SCRIPT_LOG',
      payload: {
        scriptId: payload.scriptId,
        scriptName,
        level,
        message,
        url,
        nonce: payload.nonce
      }
    });
  } catch {
    // Ignore logging errors
  }
};

const handleAbort = async (data: Partial<GMXhrRequestMessage>) => {
  if (!isNonEmptyString(data.requestId)) return;
  if (!isNonEmptyString(data.scriptId, MAX_ID_LENGTH)) return;
  if (!isValidNonce(data.nonce)) return;

  try {
    await chrome.runtime.sendMessage({
      type: 'GM_XHR_ABORT',
      payload: {
        requestId: data.requestId,
        scriptId: data.scriptId,
        nonce: data.nonce
      }
    });
  } catch {
    // Ignore abort errors
  }
};

const handleGMXhr = async (data: Partial<GMXhrRequestMessage>) => {
  const requestId = data.requestId;
  const nonce = data.nonce;

  if (!isNonEmptyString(requestId) || !isValidNonce(nonce)) return;
  if (!isNonEmptyString(data.scriptId, MAX_ID_LENGTH)) {
    postResponse({ requestId, error: 'Missing script identity', status: 0, statusText: 'Forbidden' });
    return;
  }

  if (!isNonEmptyString(data.url, 8192) || !isHttpUrl(data.url)) {
    postResponse({ requestId, error: 'Invalid URL', status: 0, statusText: 'Invalid URL' });
    return;
  }

  const method = (typeof data.method === 'string' ? data.method : 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    postResponse({ requestId, error: `Method not allowed: ${method}`, status: 0, statusText: 'Forbidden' });
    return;
  }

  const body = data.data === undefined || data.data === null ? undefined : String(data.data);
  if (body !== undefined && body.length > MAX_REQUEST_BODY_LENGTH) {
    postResponse({ requestId, error: 'Request body too large', status: 0, statusText: 'Payload Too Large' });
    return;
  }

  const timeout = typeof data.timeout === 'number' && Number.isFinite(data.timeout) ? data.timeout : 0;

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'GM_XHR',
      payload: {
        requestId,
        scriptId: data.scriptId,
        nonce,
        method,
        url: data.url,
        headers: sanitizeHeaders(data.headers),
        data: body,
        binary: Boolean(data.binary),
        timeout
      }
    });

    postResponse({ ...(response || {}), requestId });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown Error';
    postResponse({ requestId, error: errorMessage, status: 0, statusText: 'Exception' });
  }
};

const handleMessage = (event: MessageEvent) => {
  if (event.source !== window) return;
  if (window.location.origin !== 'null' && event.origin !== window.location.origin) return;

  const data = event.data;
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

  if (data.type === SCRIPT_LOG_EVENT) {
    void handleScriptLog(data as Partial<ScriptLogMessage>);
    return;
  }

  if (data.type === GM_XHR_ABORT) {
    void handleAbort(data as Partial<GMXhrRequestMessage>);
    return;
  }

  if (data.type !== GM_XHR_REQUEST) return;
  void handleGMXhr(data as Partial<GMXhrRequestMessage>);
};

window.addEventListener('message', handleMessage);

window.addEventListener('pagehide', () => {
  window.removeEventListener('message', handleMessage);
});

// Mark as module for tests; bundled content script remains a standalone IIFE.
export {};
