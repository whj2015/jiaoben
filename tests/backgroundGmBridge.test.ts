import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildGmLogNonce,
  buildGmXhrNonce,
  generateGmToken,
  sanitizeGmHeaders
} from '../domain/gmAuth';
import { installFakeChrome, uninstallFakeChrome, type FakeChrome } from './helpers/fakeChrome';

const baseCode = `// ==UserScript==
// @name Demo
// @match https://example.com/*
// @grant GM_xmlhttpRequest
// @connect api.example.com
// ==/UserScript==
console.log(1);`;

const makeScript = (overrides: Record<string, unknown> = {}) => ({
  id: 'script-1',
  name: 'Demo',
  version: '1.0.0',
  code: baseCode,
  enabled: true,
  ...overrides
});

const sender = (url = 'https://example.com/page', tabId = 7) => ({
  id: 'fake-extension-id',
  url,
  tab: { id: tabId, url }
}) as unknown as chrome.runtime.MessageSender;

const nonceFor = (
  token: string,
  payload: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    data?: string;
    binary?: boolean;
    timeout?: number;
  },
  scriptId: string = 'script-1'
) => buildGmXhrNonce(token, scriptId, {
  method: payload.method || 'GET',
  url: payload.url,
  headers: sanitizeGmHeaders(payload.headers),
  data: payload.data,
  binary: Boolean(payload.binary),
  timeout: typeof payload.timeout === 'number' && Number.isFinite(payload.timeout) ? payload.timeout : 0
});

const makeResponse = () => ({
  status: 200,
  statusText: 'OK',
  type: 'basic',
  url: 'https://api.example.com/data',
  headers: {
    get: (name: string) => {
      if (name.toLowerCase() === 'content-length') return '2';
      if (name.toLowerCase() === 'content-type') return 'text/plain';
      return null;
    },
    entries: () => [['content-type', 'text/plain']]
  },
  text: async () => 'ok',
  arrayBuffer: async () => new ArrayBuffer(0),
  body: null
});

let fake: FakeChrome;

describe('background GM bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    fake = installFakeChrome({ local: { user_scripts: [makeScript()] } });
  });

  afterEach(() => {
    uninstallFakeChrome();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rejects invalid sender, invalid target URL and missing nonce', async () => {
    const bridge = await import('../background/gmBridge');
    bridge.initGmBridge();

    const badSender = await bridge.handleGmXhrRequest(
      { url: 'https://api.example.com/data' },
      sender('chrome://extensions')
    );
    expect(badSender).toMatchObject({ error: 'Unauthorized sender', status: 0, statusText: 'Forbidden' });

    const badUrl = await bridge.handleGmXhrRequest(
      { url: 'javascript:alert(1)' },
      sender()
    );
    expect(badUrl).toMatchObject({ error: 'Invalid URL: javascript:alert(1)', statusText: 'Invalid URL' });

    const missingNonce = await bridge.handleGmXhrRequest(
      { url: 'https://api.example.com/data', scriptId: 'script-1' },
      sender()
    );
    expect(missingNonce).toMatchObject({ error: 'Missing script request nonce', statusText: 'Forbidden' });
  });

  it('rejects forged nonce, disabled script, page mismatch, missing grant and connect denial', async () => {
    const bridge = await import('../background/gmBridge');
    bridge.initGmBridge();
    const token = await bridge.rotateInstanceToken('script-1');
    const payload = { scriptId: 'script-1', url: 'https://api.example.com/data' };

    const forged = await bridge.handleGmXhrRequest(
      { ...payload, nonce: nonceFor(generateGmToken(), payload) },
      sender()
    );
    expect(forged).toMatchObject({ error: 'Invalid request nonce signature', statusText: 'Forbidden' });

    fake.localStore.user_scripts = [makeScript({ enabled: false })];
    const disabled = await bridge.handleGmXhrRequest(
      { ...payload, nonce: nonceFor(token, payload) },
      sender()
    );
    expect(disabled).toMatchObject({ error: 'Script not installed or disabled', statusText: 'Forbidden' });

    fake.localStore.user_scripts = [makeScript()];
    const mismatch = await bridge.handleGmXhrRequest(
      { ...payload, nonce: nonceFor(token, payload) },
      sender('https://other.example/page')
    );
    expect(mismatch).toMatchObject({ error: 'Script does not match the current page', statusText: 'Forbidden' });

    fake.localStore.user_scripts = [makeScript({
      code: `// ==UserScript==\n// @name Demo\n// @match https://example.com/*\n// ==/UserScript==\nconsole.log(1);`
    })];
    const noGrant = await bridge.handleGmXhrRequest(
      { ...payload, nonce: nonceFor(token, payload) },
      sender()
    );
    expect(noGrant).toMatchObject({ error: 'Script does not grant GM_xmlhttpRequest', statusText: 'Forbidden' });

    fake.localStore.user_scripts = [makeScript()];
    const deniedPayload = { scriptId: 'script-1', url: 'https://evil.example/data' };
    const denied = await bridge.handleGmXhrRequest(
      { ...deniedPayload, nonce: nonceFor(token, deniedPayload) },
      sender()
    );
    expect(denied).toMatchObject({ error: 'Target domain is not allowed by @connect', statusText: 'Forbidden' });
  });

  it('authorizes a valid nonce once and rejects replay', async () => {
    const bridge = await import('../background/gmBridge');
    bridge.initGmBridge();
    const token = await bridge.rotateInstanceToken('script-1');
    const payload = { scriptId: 'script-1', url: 'https://api.example.com/data' };
    const nonce = nonceFor(token, payload);
    const fetchMock = vi.fn(async () => makeResponse());
    vi.stubGlobal('fetch', fetchMock);

    const response = await bridge.handleGmXhrRequest({ ...payload, nonce }, sender());
    expect(response).toMatchObject({ status: 200, statusText: 'OK', responseText: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const replay = await bridge.handleGmXhrRequest({ ...payload, nonce }, sender());
    expect(replay).toMatchObject({ error: 'Replayed request nonce', status: 0, statusText: 'Forbidden' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('persists rotated instance tokens to session storage', async () => {
    vi.useFakeTimers();
    const bridge = await import('../background/gmBridge');
    bridge.initGmBridge();
    const token = await bridge.rotateInstanceToken('script-1');
    await vi.advanceTimersByTimeAsync(500);
    await Promise.resolve();

    const stored = fake.sessionStore.gm_instance_tokens_v1 as Record<string, Array<{ token: string }>>;
    expect(stored['script-1'][0].token).toBe(token);
    vi.useRealTimers();
  });

  it('rejects script logs with malformed or forged nonces and accepts valid messages when logging is disabled', async () => {
    const bridge = await import('../background/gmBridge');
    bridge.initGmBridge();
    const token = await bridge.rotateInstanceToken('script-1');
    const senderObj = sender();
    const logParams = {
      level: 'log',
      message: 'hello',
      url: 'https://example.com/page',
      scriptName: 'Demo'
    };
    const payload = {
      scriptId: 'script-1',
      scriptName: 'Demo',
      level: 'log',
      message: 'hello',
      url: 'https://example.com/page'
    };

    expect(await bridge.handleScriptLogMessage({ ...payload, nonce: 'not-a-nonce' }, senderObj)).toBe(false);

    const forged = buildGmLogNonce(generateGmToken(), 'script-1', logParams);
    expect(await bridge.handleScriptLogMessage({ ...payload, nonce: forged }, senderObj)).toBe(false);

    const valid = buildGmLogNonce(token, 'script-1', logParams);
    expect(await bridge.handleScriptLogMessage({ ...payload, nonce: valid }, senderObj)).toBe(true);
  });
});
