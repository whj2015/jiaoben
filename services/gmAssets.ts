import { ScriptResource } from '../types';
import type { GmRequireAsset, GmResourceAsset } from '../domain/gmWrapper';

const MAX_ASSET_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const MAX_REQUIRE_ASSETS = 20;
const MAX_RESOURCES = 20;
const ASSET_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 30 * 60 * 1000;

export interface RuntimeAssetBundle {
  requires: GmRequireAsset[];
  resources: GmResourceAsset[];
  warnings: string[];
}

interface TextCacheEntry {
  code: string;
  expiresAt: number;
}

interface ResourceCacheEntry {
  text?: string;
  dataUrl: string;
  expiresAt: number;
}

const requireCache = new Map<string, TextCacheEntry>();
const resourceCache = new Map<string, ResourceCacheEntry>();

export const isRemoteAssetUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const isTextualContentType = (contentType: string): boolean =>
  /^text\/|javascript|json|xml|svg|x-www-form-urlencoded/i.test(contentType);

const guessContentType = (url: string): string => {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith('.js') || pathname.endsWith('.mjs')) return 'application/javascript';
    if (pathname.endsWith('.css')) return 'text/css';
    if (pathname.endsWith('.json')) return 'application/json';
    if (pathname.endsWith('.svg')) return 'image/svg+xml';
    if (pathname.endsWith('.png')) return 'image/png';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'image/jpeg';
    if (pathname.endsWith('.gif')) return 'image/gif';
    if (pathname.endsWith('.webp')) return 'image/webp';
    if (pathname.endsWith('.html') || pathname.endsWith('.htm')) return 'text/html';
  } catch {
    // ignore
  }
  return 'application/octet-stream';
};

interface FetchedBinary {
  buffer: ArrayBuffer;
  contentType: string;
}

const fetchBinary = async (url: string): Promise<FetchedBinary | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASSET_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
    if (!response.ok) return null;

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > MAX_ASSET_BYTES) return null;

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_ASSET_BYTES) return null;

    const headerType = (response.headers.get('content-type') || '').split(';')[0].trim();
    return {
      buffer,
      contentType: headerType || guessContentType(url)
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const fetchRequiredScript = async (url: string): Promise<string | null> => {
  const cached = requireCache.get(url);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.code;

  const fetched = await fetchBinary(url);
  if (!fetched) return null;

  let code = '';
  try {
    code = new TextDecoder().decode(fetched.buffer);
  } catch {
    return null;
  }
  if (!code) return null;

  if (requireCache.size > 100) requireCache.clear();
  requireCache.set(url, { code, expiresAt: now + CACHE_TTL_MS });
  return code;
};

const fetchResource = async (url: string): Promise<ResourceCacheEntry | null> => {
  const cached = resourceCache.get(url);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached;

  const fetched = await fetchBinary(url);
  if (!fetched) return null;

  const entry: ResourceCacheEntry = {
    dataUrl: `data:${fetched.contentType};base64,${arrayBufferToBase64(fetched.buffer)}`,
    expiresAt: now + CACHE_TTL_MS
  };

  if (isTextualContentType(fetched.contentType)) {
    try {
      entry.text = new TextDecoder().decode(fetched.buffer);
    } catch {
      entry.text = undefined;
    }
  }

  if (resourceCache.size > 100) resourceCache.clear();
  resourceCache.set(url, entry);
  return entry;
};

/**
 * 预取 @require / @resource 资产。
 * 内联执行可以避免运行时 eval，因此不会放宽扩展或页面的 CSP。
 */
export const loadRuntimeAssets = async (
  requireUrls: string[],
  resources: ScriptResource[]
): Promise<RuntimeAssetBundle> => {
  const bundle: RuntimeAssetBundle = { requires: [], resources: [], warnings: [] };

  const uniqueRequires = [...new Set(requireUrls.map((url) => url.trim()).filter(Boolean))]
    .slice(0, MAX_REQUIRE_ASSETS);

  const requireResults = await Promise.all(uniqueRequires.map(async (url) => {
    if (!isRemoteAssetUrl(url)) return { url, code: null, reason: '仅支持 http/https' };
    const code = await fetchRequiredScript(url);
    return { url, code, reason: '加载失败' };
  }));

  let requireBytes = 0;
  for (const result of requireResults) {
    if (!result.code) {
      bundle.warnings.push(`@require 已跳过（${result.reason}）: ${result.url}`);
      continue;
    }
    if (requireBytes + result.code.length > MAX_TOTAL_BYTES) {
      bundle.warnings.push('@require 资源总量超过限制，已截断');
      break;
    }
    requireBytes += result.code.length;
    bundle.requires.push({ url: result.url, code: result.code });
  }

  const uniqueResources = resources
    .filter((resource) => resource && resource.name && resource.url)
    .slice(0, MAX_RESOURCES);

  const resourceResults = await Promise.all(uniqueResources.map(async (resource) => {
    if (!isRemoteAssetUrl(resource.url)) {
      return { resource, entry: null, reason: '仅支持 http/https' };
    }
    const entry = await fetchResource(resource.url);
    return { resource, entry, reason: '加载失败' };
  }));

  let resourceBytes = 0;
  for (const result of resourceResults) {
    if (!result.entry) {
      bundle.warnings.push(`@resource 已跳过（${result.reason}）: ${result.resource.name} (${result.resource.url})`);
      bundle.resources.push({ name: result.resource.name, url: result.resource.url });
      continue;
    }
    if (resourceBytes + result.entry.dataUrl.length > MAX_TOTAL_BYTES) {
      bundle.warnings.push(`@resource 总量超过限制，已跳过: ${result.resource.name}`);
      continue;
    }
    resourceBytes += result.entry.dataUrl.length;
    bundle.resources.push({
      name: result.resource.name,
      url: result.resource.url,
      ...(result.entry.text !== undefined ? { text: result.entry.text } : {}),
      dataUrl: result.entry.dataUrl
    });
  }

  return bundle;
};

export const clearRuntimeAssetCache = (): void => {
  requireCache.clear();
  resourceCache.clear();
};
