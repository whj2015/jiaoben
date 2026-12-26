import { describe, it, expect, vi, afterEach } from 'vitest';

const createFakeChrome = (quotaBytes: number) => {
  const store: Record<string, unknown> = {};
  const local = {
    QUOTA_BYTES: quotaBytes,
    get(keys: string[], callback?: (result: Record<string, unknown>) => void) {
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        if (key in store) result[key] = store[key];
      }
      if (callback) callback(result);
      return Promise.resolve(result);
    },
    set(items: Record<string, unknown>, callback?: () => void) {
      Object.assign(store, items);
      if (callback) callback();
      return Promise.resolve();
    },
    remove(keys: string[], callback?: () => void) {
      for (const key of keys) delete store[key];
      if (callback) callback();
      return Promise.resolve();
    }
  };
  return { storage: { local }, runtime: { lastError: null as unknown } };
};

describe('storage quota precheck', () => {
  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
    vi.resetModules();
  });

  it('throws storageQuotaExceeded before writing when user_scripts exceeds quota', async () => {
    vi.resetModules();
    (globalThis as { chrome?: unknown }).chrome = createFakeChrome(300);
    const { saveScript } = await import('../services/scriptService');
    const { createScriptFromCode } = await import('../services/scriptService');
    const script = createScriptFromCode(
      `// ==UserScript==
// @name         Quota Test
// ==/UserScript==
${'a'.repeat(600)}`,
      'quota-1'
    );

    await expect(saveScript(script, true)).rejects.toThrow('storageQuotaExceeded');
    const { getScripts } = await import('../services/scriptService');
    expect(await getScripts()).toEqual([]);
  });

  it('saves normally when within quota', async () => {
    vi.resetModules();
    (globalThis as { chrome?: unknown }).chrome = createFakeChrome(10 * 1024 * 1024);
    const { saveScript, createScriptFromCode, getScripts } = await import('../services/scriptService');
    const script = createScriptFromCode(
      `// ==UserScript==
// @name         Quota OK
// ==/UserScript==
console.log('ok');`,
      'quota-ok'
    );

    await saveScript(script, true);
    const stored = await getScripts();
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe('quota-ok');
  });
});
