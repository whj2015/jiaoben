import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFakeChrome, uninstallFakeChrome, type FakeChrome } from './helpers/fakeChrome';

let fake: FakeChrome;

describe('background event registration order', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    uninstallFakeChrome();
  });

  it('registers listeners in the same order as the monolithic background', async () => {
    fake = installFakeChrome({ onUserScriptMessage: true });
    await import('../background');
    expect(fake.listenerOrder).toEqual([
      'storage.onChanged',
      'tabs.onUpdated',
      'tabs.onActivated',
      'tabs.onRemoved',
      'runtime.onMessage',
      'runtime.onUserScriptMessage'
    ]);
  });

  it('skips onUserScriptMessage when the runtime does not support it', async () => {
    fake = installFakeChrome({ onUserScriptMessage: false });
    await import('../background');
    expect(fake.listenerOrder).toEqual([
      'storage.onChanged',
      'tabs.onUpdated',
      'tabs.onActivated',
      'tabs.onRemoved',
      'runtime.onMessage'
    ]);
  });

  it('ignores messages from other extensions and answers status for the same extension', async () => {
    fake = installFakeChrome();
    await import('../background');
    const listener = fake.listeners['runtime.onMessage'][0];
    const sendResponse = vi.fn();

    expect(listener(
      { type: 'AI_GENERATE_STATUS', payload: undefined },
      { id: 'other-extension' },
      sendResponse
    )).toBe(false);

    expect(listener(
      { type: 'AI_GENERATE_STATUS', payload: undefined },
      { id: 'fake-extension-id' },
      sendResponse
    )).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ isGenerating: false }));
  });
});
