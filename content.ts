// content.ts
// 运行在 Isolated World，负责在页面脚本和后台(Background)之间转发消息

const GM_XHR_REQUEST = 'EG_GM_xhr_request';
const GM_XHR_RESPONSE = 'EG_GM_xhr_response';
const SCRIPT_LOG_EVENT = 'EG_SCRIPT_LOG';

interface GMXhrRequestMessage {
  type: string;
  requestId: string;
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  binary?: boolean;
}

interface ScriptLogMessage {
  type: string;
  scriptId: string;
  scriptName: string;
  level: 'log' | 'warn' | 'error' | 'info';
  message: string;
  url?: string;
}

const isHttpUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const handleMessage = async (event: MessageEvent) => {
  if (event.source !== window) return;
  if (window.location.origin !== 'null' && event.origin !== window.location.origin) return;

  if (event.data?.type === SCRIPT_LOG_EVENT) {
    const payload = event.data as ScriptLogMessage;
    try {
      await chrome.runtime.sendMessage({
        type: 'SCRIPT_LOG',
        payload: {
          scriptId: payload.scriptId,
          scriptName: payload.scriptName,
          level: payload.level,
          message: payload.message,
          url: payload.url
        }
      });
    } catch {
      // Ignore logging errors
    }
    return;
  }

  if (event.data?.type !== GM_XHR_REQUEST) return;

  const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
  const { requestId, ...requestDetails } = event.data as GMXhrRequestMessage;

  try {
    if (!requestDetails.url || typeof requestDetails.url !== 'string' || !isHttpUrl(requestDetails.url)) {
      throw new Error('Invalid URL');
    }

    const response = await chrome.runtime.sendMessage({
      type: 'GM_XHR',
      payload: requestDetails
    });

    window.postMessage({
      type: GM_XHR_RESPONSE,
      requestId,
      ...response
    }, targetOrigin);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown Error';
    window.postMessage({
      type: GM_XHR_RESPONSE,
      requestId,
      error: errorMessage,
      status: 0,
      statusText: 'Exception'
    }, targetOrigin);
  }
};

window.addEventListener('message', handleMessage);

window.addEventListener('pagehide', () => {
  window.removeEventListener('message', handleMessage);
});
