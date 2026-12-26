/**
 * 云端脚本文件名缓存。
 * 列表页只读缓存，避免对每个本地脚本发起一次 GitHub 请求；
 * 目录树获取与脚本名 → 文件名转换由调用方完成，本模块只负责缓存读写。
 */

import { chromeStorageGet, chromeStorageSet, chromeStorageRemove } from './chromeApi';

const CLOUD_CACHE_KEY = 'github_cloud_files_cache';

let cachedNames: Set<string> | null = null;
let loadPromise: Promise<Set<string>> | null = null;
const listeners = new Set<() => void>();

const notify = (): void => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn('[CloudCache] Listener failed:', error);
    }
  });
};

export function subscribeCloudCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function loadCloudCache(): Promise<Set<string>> {
  if (cachedNames) return cachedNames;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const result = await chromeStorageGet<string[]>([CLOUD_CACHE_KEY]);
        const stored = Array.isArray(result[CLOUD_CACHE_KEY]) ? result[CLOUD_CACHE_KEY] : [];
        cachedNames = new Set(stored.filter((name) => typeof name === 'string'));
        return cachedNames;
      } catch (error) {
        console.warn('[CloudCache] Failed to read cache:', error);
        cachedNames = new Set();
        return cachedNames;
      }
    })().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}

/** 列表页只读缓存；未加载时读取本地持久化的缓存，不访问网络。 */
export async function getCachedCloudFileNames(): Promise<Set<string>> {
  const names = await loadCloudCache();
  return new Set(names);
}

export async function setCloudCacheFromFileNames(fileNames: string[]): Promise<Set<string>> {
  cachedNames = new Set(fileNames);
  try {
    await chromeStorageSet({ [CLOUD_CACHE_KEY]: Array.from(cachedNames) });
  } catch (error) {
    console.warn('[CloudCache] Failed to persist cache:', error);
  }
  notify();
  return new Set(cachedNames);
}

/** 接收已转换好的仓库文件名（见 services/githubRepo 的 toScriptFileName）。 */
export async function addCloudScriptName(fileName: string): Promise<void> {
  const names = await loadCloudCache();
  if (names.has(fileName)) return;
  await setCloudCacheFromFileNames([...names, fileName]);
}

/** 接收已转换好的仓库文件名（见 services/githubRepo 的 toScriptFileName）。 */
export async function removeCloudScriptName(fileName: string): Promise<void> {
  const names = await loadCloudCache();
  if (!names.has(fileName)) return;
  await setCloudCacheFromFileNames([...names].filter((name) => name !== fileName));
}

export async function clearCloudCache(): Promise<void> {
  cachedNames = new Set();
  try {
    await chromeStorageRemove([CLOUD_CACHE_KEY]);
  } catch (error) {
    console.warn('[CloudCache] Failed to clear cache:', error);
  }
  notify();
}
