import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFakeChrome, uninstallFakeChrome, type FakeChrome } from './helpers/fakeChrome';

const makeScript = () => ({
  id: 'script-1',
  name: 'Demo',
  version: '1.0.0',
  code: `// ==UserScript==\n// @name Demo\n// @match https://example.com/*\n// @run-at document-start\n// ==/UserScript==\nconsole.log(1);`,
  enabled: true
});

const waitFor = async (predicate: () => boolean, timeout = 1000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('waitFor timeout');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

let fake: FakeChrome;

describe('background tab injection', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    uninstallFakeChrome();
  });

  it('injects once per document and dedups SPA/complete navigations until next loading', async () => {
    fake = installFakeChrome({ local: { user_scripts: [makeScript()] }, userScripts: false });
    const injection = await import('../background/tabInjection');
    injection.initTabInjection();
    const tab = { id: 7, url: 'https://example.com/page' } as unknown as chrome.tabs.Tab;

    injection.handleTabUpdated(7, { status: 'loading' }, tab);
    await waitFor(() => fake.chrome.scripting.executeScript.mock.calls.length === 1);
    expect(fake.chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1', tabId: 7 });
    expect(fake.sessionStore.tab_script_counts).toEqual({ '7': 1 });

    const firstCall = fake.chrome.scripting.executeScript.mock.calls[0][0] as {
      target: { tabId: number };
      injectImmediately: boolean;
      world: string;
    };
    expect(firstCall.target).toEqual({ tabId: 7 });
    expect(firstCall.injectImmediately).toBe(true);
    expect(firstCall.world).toBe('MAIN');

    injection.handleTabUpdated(7, { url: 'https://example.com/other' }, { ...tab, url: 'https://example.com/other' } as chrome.tabs.Tab);
    await new Promise((resolve) => setTimeout(resolve, 20));
    injection.handleTabUpdated(7, { status: 'complete' }, { ...tab, url: 'https://example.com/other' } as chrome.tabs.Tab);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.chrome.scripting.executeScript).toHaveBeenCalledTimes(1);

    injection.handleTabUpdated(7, { status: 'loading' }, tab);
    await waitFor(() => fake.chrome.scripting.executeScript.mock.calls.length === 2);
    expect(fake.chrome.scripting.executeScript).toHaveBeenCalledTimes(2);
  });

  it('updates badge on activation and clears tab state on removal', async () => {
    fake = installFakeChrome({ local: { user_scripts: [makeScript()] }, userScripts: false });
    const injection = await import('../background/tabInjection');
    injection.initTabInjection();
    const tab = { id: 7, url: 'https://example.com/page' } as unknown as chrome.tabs.Tab;

    injection.handleTabUpdated(7, { status: 'loading' }, tab);
    await waitFor(() => fake.chrome.scripting.executeScript.mock.calls.length === 1);

    fake.chrome.action.setBadgeText.mockClear();
    injection.handleTabActivated({ tabId: 7 } as chrome.tabs.TabActiveInfo);
    await waitFor(() => fake.chrome.action.setBadgeText.mock.calls.length > 0);
    expect(fake.chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1', tabId: 7 });

    injection.handleTabRemoved(7);
    await waitFor(() => {
      const counts = fake.sessionStore.tab_script_counts as Record<string, number> | undefined;
      return !counts || Object.keys(counts).length === 0;
    });
    await injection.updateBadge(7);
    expect(fake.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '', tabId: 7 });
  });
});
