import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const dispatchPageMessage = (data: Record<string, unknown>) => {
  window.dispatchEvent(new MessageEvent('message', {
    data,
    origin: window.location.origin,
    source: window
  }));
};

describe('content bridge whitelist and token stripping', () => {
  let sentMessages: Array<Record<string, any>>;
  let postedMessages: Array<Record<string, any>>;
  let postMessageSpy: { mockRestore: () => void };

  beforeEach(async () => {
    vi.resetModules();
    sentMessages = [];
    postedMessages = [];
    (globalThis as unknown as Record<string, unknown>).chrome = {
      runtime: {
        lastError: null,
        sendMessage: vi.fn((message: Record<string, any>) => {
          sentMessages.push(message);
          if (message.type === 'GM_XHR') {
            return Promise.resolve({
              status: 200,
              statusText: 'OK',
              responseText: '{"ok":true}',
              token: 'response-token-leak',
              nonce: 'response-nonce-leak',
              unexpected: 'should-be-stripped'
            });
          }
          return Promise.resolve({ ok: true });
        })
      }
    };
    postMessageSpy = vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
      postedMessages.push(message as Record<string, any>);
    });
    await import('../content');
  });

  afterEach(() => {
    postMessageSpy.mockRestore();
    delete (globalThis as unknown as Record<string, unknown>).chrome;
  });

  it('forwards xhr requests without token and responses without nonce or token', async () => {
    dispatchPageMessage({
      type: 'EG_GM_xhr_request',
      requestId: 'req-1',
      scriptId: 'script-1',
      token: 'page-supplied-token',
      nonce: `${'a'.repeat(32)}.${'b'.repeat(64)}`,
      method: 'POST',
      url: 'https://api.example.com/data',
      headers: { 'X-Test': '1' },
      data: 'body',
      binary: false,
      timeout: 1000
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(sentMessages).toHaveLength(1);
    const forwarded = sentMessages[0];
    expect(forwarded.type).toBe('GM_XHR');
    expect(forwarded.payload.token).toBeUndefined();
    expect(JSON.stringify(forwarded)).not.toContain('page-supplied-token');
    expect(forwarded.payload.nonce).toContain('.');

    const response = postedMessages.find((message) => message.type === 'EG_GM_xhr_response');
    expect(response).toBeTruthy();
    expect(response?.requestId).toBe('req-1');
    expect(response?.responseText).toBe('{"ok":true}');
    expect(response?.token).toBeUndefined();
    expect(response?.nonce).toBeUndefined();
    expect(response?.unexpected).toBeUndefined();
    expect(JSON.stringify(response)).not.toContain('response-token-leak');
  });

  it('forwards abort and truncated logs with nonce but never token', async () => {
    dispatchPageMessage({
      type: 'EG_GM_xhr_abort',
      requestId: 'req-2',
      scriptId: 'script-1',
      token: 'page-supplied-token',
      nonce: `${'c'.repeat(32)}.${'d'.repeat(64)}`
    });
    dispatchPageMessage({
      type: 'EG_SCRIPT_LOG',
      scriptId: 'script-1',
      scriptName: 'Demo',
      level: 'log',
      message: 'x'.repeat(3000),
      url: 'https://example.com/page',
      token: 'page-supplied-token',
      nonce: `${'e'.repeat(32)}.${'f'.repeat(64)}`
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    const abort = sentMessages.find((message) => message.type === 'GM_XHR_ABORT');
    expect(abort).toBeTruthy();
    expect(abort?.payload.token).toBeUndefined();
    expect(abort?.payload.nonce).toContain('.');
    expect(JSON.stringify(abort)).not.toContain('page-supplied-token');

    const log = sentMessages.find((message) => message.type === 'SCRIPT_LOG');
    expect(log).toBeTruthy();
    expect(log?.payload.token).toBeUndefined();
    expect(log?.payload.nonce).toContain('.');
    expect(log?.payload.message).toHaveLength(2000);
    expect(JSON.stringify(log)).not.toContain('page-supplied-token');
  });

  it('drops log/abort messages with missing or malformed nonce', async () => {
    dispatchPageMessage({
      type: 'EG_SCRIPT_LOG',
      scriptId: 'script-1',
      scriptName: 'Demo',
      level: 'log',
      message: 'hello',
      nonce: 'not-a-signed-nonce'
    });
    dispatchPageMessage({
      type: 'EG_GM_xhr_abort',
      requestId: 'req-3',
      scriptId: 'script-1',
      nonce: 'short'
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sentMessages).toHaveLength(0);
  });
});
