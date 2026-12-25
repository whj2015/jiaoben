import { describe, it, expect, afterEach, vi } from 'vitest';
import { normalizeBackupScripts } from '../services/scriptService';

const createFakeChrome = (quotaBytes: number, initial: Record<string, unknown> = {}) => {
  const store: Record<string, unknown> = { ...initial };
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
  return { chrome: { storage: { local }, runtime: { lastError: null as unknown } }, store };
};

const scriptCode = (name: string, body = "console.log('ok');") => `// ==UserScript==
// @name         ${name}
// @match        *://example.com/*
// ==/UserScript==
${body}`;

const backupFile = (data: unknown, name = 'backup.json') =>
  new File([JSON.stringify(data)], name, { type: 'application/json' });

describe('backup import schema validation', () => {
  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
    vi.resetModules();
  });

  it('fills defaults for missing fields and skips invalid entries with a count', () => {
    const code = scriptCode('Meta Name');
    const result = normalizeBackupScripts([
      { name: 'A', match: ['*://a/*'], code, enabled: false },
      { code },
      { name: 123, code },
      { name: 'No Code' },
      { name: 'Bad Match', match: '*://x/*', code },
      { name: 'Bad Enabled', enabled: 'yes', code },
      { name: 'Bad Code', code: '' },
      null,
      'not-an-object'
    ]);

    expect(result.skipped).toBe(7);
    expect(result.scripts).toHaveLength(2);
    expect(result.scripts[0]).toMatchObject({
      name: 'A',
      match: ['*://a/*'],
      enabled: false
    });
    expect(result.scripts[1]).toMatchObject({
      name: 'Meta Name',
      match: ['*://example.com/*'],
      enabled: true
    });
  });

  it('imports only valid entries and reports the imported count', async () => {
    const fake = createFakeChrome(10 * 1024 * 1024);
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;
    vi.resetModules();
    const { importScripts, getScripts } = await import('../services/scriptService');

    const count = await importScripts(
      backupFile({
        scripts: [
          { name: 'Valid One', match: ['*://a/*'], code: scriptCode('Valid One'), enabled: true },
          { name: 'Broken', code: 42 },
          { name: 'Valid Two', code: scriptCode('Valid Two') }
        ]
      })
    );

    expect(count).toBe(2);
    const stored = await getScripts();
    expect(stored.map((item) => item.name).sort()).toEqual(['Valid One', 'Valid Two']);
  });

  it('fails the whole import before writing when the projected size exceeds quota', async () => {
    const fake = createFakeChrome(400);
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;
    vi.resetModules();
    const { importScripts, getScripts } = await import('../services/scriptService');

    await expect(
      importScripts(
        backupFile({
          scripts: [
            { name: 'Huge', match: ['*://a/*'], code: scriptCode('Huge', 'a'.repeat(800)), enabled: true }
          ]
        })
      )
    ).rejects.toThrow('storageQuotaExceeded');

    expect(fake.store.user_scripts).toBeUndefined();
    expect(await getScripts()).toEqual([]);
  });

  it('fails before writing when existing scripts plus valid imports exceed max count', async () => {
    const existing = Array.from({ length: 499 }, (_, index) => ({
      id: `existing-${index}`,
      name: `Existing ${index}`,
      description: '',
      version: '0.1',
      match: ['*://example.com/*'],
      exclude: [],
      code: scriptCode(`Existing ${index}`),
      enabled: true,
      runAt: 'document-idle',
      updatedAt: 1
    }));
    const fake = createFakeChrome(10 * 1024 * 1024, { user_scripts: existing });
    (globalThis as { chrome?: unknown }).chrome = fake.chrome;
    vi.resetModules();
    const { importScripts, getScripts } = await import('../services/scriptService');

    await expect(
      importScripts(
        backupFile([
          { name: 'New One', code: scriptCode('New One'), match: ['*://a/*'], enabled: true },
          { name: 'New Two', code: scriptCode('New Two'), match: ['*://a/*'], enabled: true }
        ])
      )
    ).rejects.toThrow('Too many scripts');

    expect((await getScripts())).toHaveLength(499);
  });
});
