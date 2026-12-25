import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFakeChrome, uninstallFakeChrome, type FakeChrome } from './helpers/fakeChrome';

const scriptA = {
  id: 'script-a',
  name: 'Alpha',
  version: '1.0.0',
  code: `// ==UserScript==\n// @name Alpha\n// @match https://example.com/*\n// ==/UserScript==\nconsole.log('a');`,
  enabled: true,
  updatedAt: 100
};

const scriptB = {
  id: 'script-b',
  name: 'Beta',
  version: '1.0.0',
  code: `// ==UserScript==\n// @name Beta\n// @match https://example.com/*\n// ==/UserScript==\nconsole.log('b');`,
  enabled: true,
  updatedAt: 100
};

let fake: FakeChrome;

describe('background userScript registry', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    uninstallFakeChrome();
  });

  it('registers only new/changed scripts and unregisters stale ids in diff mode', async () => {
    fake = installFakeChrome({ local: { user_scripts: [scriptA, scriptB] } });
    const registry = await import('../background/userScriptRegistry');
    registry.initUserScriptRegistry();

    const first = await registry.syncUserScriptsApi();
    expect(first).toEqual({ ok: true, failedIds: [] });
    expect(fake.chrome.userScripts.register).toHaveBeenCalledTimes(1);
    const firstBatch = fake.chrome.userScripts.register.mock.calls[0][0] as Array<{ id: string }>;
    expect(firstBatch.map((item) => item.id).sort()).toEqual(['eg_script-a', 'eg_script-b']);
    expect(Array.from(fake.registeredScripts.keys()).sort()).toEqual(['eg_script-a', 'eg_script-b']);
    const signatures = fake.sessionStore.script_registration_signatures as Record<string, string>;
    expect(Object.keys(signatures).sort()).toEqual(['eg_script-a', 'eg_script-b']);

    const second = await registry.syncUserScriptsApi();
    expect(second).toEqual({ ok: true, failedIds: [] });
    expect(fake.chrome.userScripts.register).toHaveBeenCalledTimes(1);
    expect(fake.chrome.userScripts.unregister).not.toHaveBeenCalled();

    const changedA = { ...scriptA, code: `${scriptA.code}\n// changed`, updatedAt: 200 };
    fake.localStore.user_scripts = [changedA, scriptB];
    const third = await registry.syncUserScriptsApi();
    expect(third).toEqual({ ok: true, failedIds: [] });
    expect(fake.chrome.userScripts.unregister).toHaveBeenCalledWith({ ids: ['eg_script-a'] });
    expect(fake.chrome.userScripts.register).toHaveBeenCalledTimes(2);
    const changedBatch = fake.chrome.userScripts.register.mock.calls[1][0] as Array<{ id: string }>;
    expect(changedBatch.map((item) => item.id)).toEqual(['eg_script-a']);

    fake.localStore.user_scripts = [changedA];
    const fourth = await registry.syncUserScriptsApi();
    expect(fourth).toEqual({ ok: true, failedIds: [] });
    expect(fake.chrome.userScripts.unregister).toHaveBeenLastCalledWith({ ids: ['eg_script-b'] });
    expect(fake.chrome.userScripts.register).toHaveBeenCalledTimes(2);
    expect(Array.from(fake.registeredScripts.keys())).toEqual(['eg_script-a']);
    expect(fake.sessionStore.script_registration_signatures).not.toHaveProperty('eg_script-b');
  });

  it('falls back to full unregister + register when legacy full strategy is enabled', async () => {
    fake = installFakeChrome({ local: { user_scripts: [scriptA, scriptB] } });
    const registry = await import('../background/userScriptRegistry');
    registry.initUserScriptRegistry();
    await registry.syncUserScriptsApi();

    fake.localStore.registration_strategy_full = true;
    fake.chrome.userScripts.register.mockClear();
    fake.chrome.userScripts.unregister.mockClear();

    const full = await registry.syncUserScriptsApi();
    expect(full).toEqual({ ok: true, failedIds: [] });
    const unregisterArg = fake.chrome.userScripts.unregister.mock.calls[0][0] as { ids: string[] };
    expect(unregisterArg.ids.sort()).toEqual(['eg_script-a', 'eg_script-b']);
    const registerBatch = fake.chrome.userScripts.register.mock.calls[0][0] as Array<{ id: string }>;
    expect(registerBatch.map((item) => item.id).sort()).toEqual(['eg_script-a', 'eg_script-b']);
  });

  it('returns ok=false with failedIds and keeps only successful signatures', async () => {
    fake = installFakeChrome({ local: { user_scripts: [scriptA, scriptB] } });
    const registry = await import('../background/userScriptRegistry');
    registry.initUserScriptRegistry();
    const userScripts = fake.chrome.userScripts;
    const originalRegister = userScripts.register.getMockImplementation();
    userScripts.register.mockImplementation(async (scripts: Array<{ id: string }>) => {
      if (scripts.some((script) => script.id === 'eg_script-b')) {
        throw new Error('register failed');
      }
      return originalRegister?.(scripts);
    });

    const result = await registry.syncUserScriptsApi();
    expect(result).toEqual({ ok: false, failedIds: ['eg_script-b'] });
    expect(Array.from(fake.registeredScripts.keys())).toEqual(['eg_script-a']);
    const signatures = fake.sessionStore.script_registration_signatures as Record<string, string>;
    expect(signatures['eg_script-a']).toBeTruthy();
    expect(signatures['eg_script-b']).toBeUndefined();
  });
});
