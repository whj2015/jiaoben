import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

interface FakeChromeOptions {
  local?: Record<string, unknown>;
  sync?: Record<string, unknown>;
}

const createFakeChrome = (options: FakeChromeOptions = {}) => {
  const localData: Record<string, unknown> = { ...(options.local || {}) };
  const syncData: Record<string, unknown> = { ...(options.sync || {}) };
  let localGetCalls = 0;

  const read = (data: Record<string, unknown>, keys: string[]) => {
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      if (key in data) result[key] = data[key];
    }
    return result;
  };

  const storage = {
    local: {
      get(keys: string[], callback?: (result: Record<string, unknown>) => void) {
        localGetCalls += 1;
        const result = read(localData, keys);
        if (callback) callback(result);
        return Promise.resolve(result);
      },
      set(items: Record<string, unknown>, callback?: () => void) {
        Object.assign(localData, items);
        if (callback) callback();
        return Promise.resolve();
      },
      remove(keys: string[], callback?: () => void) {
        for (const key of keys) delete localData[key];
        if (callback) callback();
        return Promise.resolve();
      }
    },
    sync: {
      get(keys: string[], callback?: (result: Record<string, unknown>) => void) {
        const result = read(syncData, keys);
        if (callback) callback(result);
        return Promise.resolve(result);
      },
      set(items: Record<string, unknown>, callback?: () => void) {
        Object.assign(syncData, items);
        if (callback) callback();
        return Promise.resolve();
      }
    }
  };

  return {
    chrome: { storage, runtime: { lastError: null as unknown } },
    localData,
    syncData,
    getLocalGetCalls: () => localGetCalls
  };
};

const LEGACY_KEY = 'edgegenius_device_key';

describe('encryption key single source', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
    localStorage.clear();
    vi.resetModules();
  });

  it('migrates legacy localStorage key to chrome.storage.local once and removes it', async () => {
    const fake = createFakeChrome();
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;
    localStorage.setItem(LEGACY_KEY, 'legacy-key-value');

    const { ensureEncryptionKey } = await import('../utils/encryption');
    const [first, second] = await Promise.all([
      ensureEncryptionKey(),
      ensureEncryptionKey()
    ]);

    expect(first).toBe('legacy-key-value');
    expect(second).toBe('legacy-key-value');
    expect(fake.localData[LEGACY_KEY]).toBe('legacy-key-value');
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    // 并发调用共享同一个 Promise，只读取一次 storage.local
    expect(fake.getLocalGetCalls()).toBe(1);
  });

  it('uses chrome.storage.local as the only source and ignores stale sync values', async () => {
    const fake = createFakeChrome({
      local: {},
      sync: { [LEGACY_KEY]: 'stale-sync-key' }
    });
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;

    const { ensureEncryptionKey } = await import('../utils/encryption');
    const key = await ensureEncryptionKey();

    expect(key).not.toBe('stale-sync-key');
    expect(fake.localData[LEGACY_KEY]).toBe(key);
  });

  it('does not resurrect API credentials from chrome.storage.sync after local clear', async () => {
    const fake = createFakeChrome({ local: {}, sync: {} });
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;

    const { encryptText } = await import('../utils/encryption');
    const encrypted = await encryptText('sk-old-secret');
    fake.syncData.deepseek_api_key = encrypted;
    fake.localData.deepseek_api_key = '';

    const { resolveProviderCredentials } = await import('../services/ai/credentials');
    const credentials = await resolveProviderCredentials();

    expect(credentials.apiKey).toBe('');
  });
});
