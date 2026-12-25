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

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new TimeoutError(`Request timeout after ${timeoutMs}ms`)), timeoutMs)
    )
  ]);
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

export async function readErrorBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}
