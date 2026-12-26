/**
 * AI 请求共用的 HTTP 小工具。
 */

import { MIN_API_KEY_LENGTH } from './constants';

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

function createAbortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

/**
 * 给 Promise 加超时；settle 后清理定时器，并支持通过外部 AbortSignal 取消。
 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const settle = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };

    const onAbort = () => settle(() => reject(createAbortError()));

    timer = setTimeout(() => {
      settle(() => reject(new TimeoutError(`Request timeout after ${timeoutMs}ms`)));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => settle(() => resolve(value)),
      (error) => settle(() => reject(error))
    );
  });
}

export function validateApiKey(apiKey: string | undefined | null): boolean {
  if (!apiKey || typeof apiKey !== 'string') return false;
  return apiKey.trim().length >= MIN_API_KEY_LENGTH;
}

export function isHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const LOCAL_CUSTOM_API_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * 自定义 provider 默认只允许 https；http 仅对 localhost / 127.0.0.1 / ::1 / *.localhost 例外。
 */
export function isAllowedCustomApiUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase();
  return LOCAL_CUSTOM_API_HOSTS.has(host) || host.endsWith('.localhost');
}

export async function readErrorBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}
