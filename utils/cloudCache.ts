/**
 * 云端脚本文件名缓存。
 * 列表页只读缓存，避免对每个本地脚本发起一次 GitHub 请求；
 * 登录、同步与自动上传后刷新/更新缓存。
 */

import { chromeStorageGet, chromeStorageSet, chromeStorageRemove } from './chromeApi';
import { getRepoContents, toScriptFileName } from '../services/githubRepo';
import { APP_CONFIG } from '../config/appConfig';

const CLOUD_CACHE_KEY = 'github_cloud_files_cache';
const VALID_EXTENSIONS: readonly string[] = APP_CONFIG.SCRIPT.VALID_EXTENSIONS;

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

/** 登录后拉取一次仓库目录树，刷新云徽标缓存。 */
export async function refreshCloudCache(): Promise<Set<string>> {
  const contents = await getRepoContents('');
  const files = Array.isArray(contents)
    ? contents
        .filter((item) =>
          item.type === 'file' &&
          VALID_EXTENSIONS.some((ext) => item.name.toLowerCase().endsWith(ext))
        )
        .map((item) => item.name)
    : [];
  return setCloudCacheFromFileNames(files);
}

export async function addCloudScriptName(scriptName: string): Promise<void> {
  const names = await loadCloudCache();
  const fileName = toScriptFileName(scriptName);
  if (names.has(fileName)) return;
  await setCloudCacheFromFileNames([...names, fileName]);
}

export async function removeCloudScriptName(scriptName: string): Promise<void> {
  const names = await loadCloudCache();
  const fileName = toScriptFileName(scriptName);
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
