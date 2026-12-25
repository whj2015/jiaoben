import { isConnectAllowed } from './scriptMatch';

export const GM_XHR_MAX_REDIRECTS = 5;

const BODY_HEADERS = new Set([
  'content-type',
  'content-length',
  'content-encoding',
  'content-language',
  'content-location',
  'transfer-encoding'
]);

export const isGmRedirectStatus = (status: number): boolean =>
  status === 301 || status === 302 || status === 303 || status === 307 || status === 308;

export interface GmRedirectContext {
  status: number;
  location: string | null;
  currentUrl: string;
  method: string;
  headers?: Record<string, string>;
  data?: string;
  connect: string[];
  pageUrl: string;
  redirectCount: number;
  maxRedirects?: number;
  opaque?: boolean;
}

export type GmRedirectDecision =
  | {
      action: 'follow';
      url: string;
      method: string;
      headers?: Record<string, string>;
      data?: string;
      redirectCount: number;
    }
  | { action: 'reject'; reason: string };

export const stripGmBodyHeaders = (headers?: Record<string, string>): Record<string, string> | undefined => {
  if (!headers) return undefined;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!BODY_HEADERS.has(key.toLowerCase())) {
      next[key] = value;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
};

/**
 * 逐跳校验重定向：只允许 http(s) 且 @connect 允许的地址，
 * 拒绝 opaque redirect、缺失/非法 Location、超跳数；303/301/302 按规范降级并清理 body 相关头。
 */
export const evaluateGmRedirect = (context: GmRedirectContext): GmRedirectDecision => {
  if (context.opaque) return { action: 'reject', reason: 'opaque-redirect' };

  const maxRedirects = context.maxRedirects ?? GM_XHR_MAX_REDIRECTS;
  if (context.redirectCount >= maxRedirects) {
    return { action: 'reject', reason: 'too-many-redirects' };
  }

  if (!context.location) return { action: 'reject', reason: 'missing-location' };

  let nextUrl: URL;
  try {
    nextUrl = new URL(context.location, context.currentUrl);
  } catch {
    return { action: 'reject', reason: 'invalid-location' };
  }

  if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
    return { action: 'reject', reason: 'unsupported-protocol' };
  }

  const nextUrlString = nextUrl.toString();
  if (!isConnectAllowed(context.connect, nextUrlString, context.pageUrl)) {
    return { action: 'reject', reason: 'connect-denied' };
  }

  const method = context.method.toUpperCase();
  const downgrade =
    (context.status === 303 && method !== 'GET' && method !== 'HEAD') ||
    ((context.status === 301 || context.status === 302) && method === 'POST');

  if (!downgrade) {
    return {
      action: 'follow',
      url: nextUrlString,
      method,
      headers: context.headers,
      data: context.data,
      redirectCount: context.redirectCount + 1
    };
  }

  return {
    action: 'follow',
    url: nextUrlString,
    method: 'GET',
    headers: stripGmBodyHeaders(context.headers),
    data: undefined,
    redirectCount: context.redirectCount + 1
  };
};
