import { describe, it, expect, afterEach } from 'vitest';
import { normalizeRunAt, parseScriptMetadata } from '../domain/metadata';
import {
  buildRegistrationPatterns,
  grantsGMXmlHttpRequest,
  isConnectAllowed,
  matchesUrl,
  resolveCompatConfig,
  scriptMatchesUrl,
  toChromeMatchPattern
} from '../domain/scriptMatch';
import {
  GmRequestGuard,
  buildGmNonceFromCanonical,
  buildGmXhrNonce,
  canonicalizeGmParams,
  generateGmToken,
  isValidGmNonce,
  isValidGmToken,
  sha256Hex,
  verifyGmNonce
} from '../domain/gmAuth';
import { evaluateGmRedirect, GM_XHR_MAX_REDIRECTS } from '../domain/gmRedirect';
import { buildWrappedUserScript } from '../domain/gmWrapper';

const clearGmStorage = () => {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith('GM_')) keys.push(key);
  }
  keys.forEach((key) => localStorage.removeItem(key));
};

afterEach(() => {
  clearGmStorage();
  delete (window as unknown as Record<string, unknown>).__egCompat;
  delete (window as unknown as Record<string, unknown>).__egRequire;
  delete (window as unknown as Record<string, unknown>).__egRequireSeen;
  document.querySelectorAll('style').forEach((node) => node.remove());
});

const executeWrapper = (code: string) => {
  new Function(code)();
};

describe('Tampermonkey metadata compatibility', () => {
  const fullMetadata = `// ==UserScript==
// @name        Comet Helper
// @name:zh-CN  彗星助手
// @namespace   https://example.com/comet
// @version     2.3.4
// @description Helpful tweaks
// @description:zh-CN 页面增强
// @author      Comet
// @match       *://*.example.com/*
// @include     /^https:\\/\\/api\\.example\\.com\\/v\\d+\\//
// @include     https://cdn.example.com/*
// @exclude     *://*.example.com/admin/*
// @exclude-match *://*.example.com/private/*
// @grant       GM_xmlhttpRequest
// @grant       GM_setValue
// @grant       GM.getValue
// @connect     api.example.com
// @connect     *.githubusercontent.com
// @require     https://cdn.example.com/lib.js
// @resource    logo https://cdn.example.com/logo.png
// @noframes
// @run-at      document-body
// @icon        https://cdn.example.com/icon.png
// @homepage    https://example.com/
// @license     MIT
// ==/UserScript==

console.log('run');`;

  it('parses the full Tampermonkey directive set', () => {
    const meta = parseScriptMetadata(fullMetadata);

    expect(meta.name).toBe('彗星助手');
    expect(meta.localizedNames).toEqual({ 'zh-CN': '彗星助手' });
    expect(meta.description).toBe('页面增强');
    expect(meta.namespace).toBe('https://example.com/comet');
    expect(meta.version).toBe('2.3.4');
    expect(meta.match).toEqual(['*://*.example.com/*']);
    expect(meta.include).toHaveLength(2);
    expect(meta.include[0]).toContain('/^https:');
    expect(meta.exclude).toEqual(['*://*.example.com/admin/*']);
    expect(meta.excludeMatch).toEqual(['*://*.example.com/private/*']);
    expect(meta.grant).toEqual(['GM_xmlhttpRequest', 'GM_setValue', 'GM.getValue']);
    expect(meta.connect).toEqual(['api.example.com', '*.githubusercontent.com']);
    expect(meta.require).toEqual(['https://cdn.example.com/lib.js']);
    expect(meta.resource).toEqual([{ name: 'logo', url: 'https://cdn.example.com/logo.png' }]);
    expect(meta.noFrames).toBe(true);
    expect(meta.runAt).toBe('document-body');
    expect(meta.icon).toBe('https://cdn.example.com/icon.png');
    expect(meta.homepage).toBe('https://example.com/');
    expect(meta.license).toBe('MIT');
  });

  it('keeps base name when no localized name exists', () => {
    const meta = parseScriptMetadata(`// ==UserScript==
// @name Base Name
// ==/UserScript==`);
    expect(meta.name).toBe('Base Name');
  });

  it('normalizes @run-at values', () => {
    expect(normalizeRunAt('document-start')).toBe('document-start');
    expect(normalizeRunAt('document-body')).toBe('document-end');
    expect(normalizeRunAt('document-end')).toBe('document-end');
    expect(normalizeRunAt('context-menu')).toBe('document-idle');
    expect(normalizeRunAt('whatever')).toBe('document-idle');
  });
});

describe('URL matching engine', () => {
  it('matches Chrome match patterns, globs and regex rules', () => {
    expect(matchesUrl('https://sub.example.com/a?b=1', '*://*.example.com/*')).toBe(true);
    expect(matchesUrl('https://example.com/a', 'https://example.com/*')).toBe(true);
    expect(matchesUrl('https://example.com/admin', 'https://example.com/*')).toBe(true);
    expect(matchesUrl('https://other.com/a', 'https://example.com/*')).toBe(false);
    expect(matchesUrl('https://example.com/path/x', '*example.com/path*')).toBe(true);
    expect(matchesUrl('https://example.com/api/v2/list', '/^https:\\/\\/example\\.com\\/api\\/v\\d+\\//')).toBe(true);
    expect(matchesUrl('file:///tmp/a.user.js', '<all_urls>')).toBe(true);
  });

  it('honors @include only scripts and @exclude precedence', () => {
    const includeOnly = {
      match: [],
      include: ['https://example.com/app/*'],
      exclude: [],
      excludeMatch: []
    };
    expect(scriptMatchesUrl('https://example.com/app/home', includeOnly)).toBe(true);
    expect(scriptMatchesUrl('https://example.com/other', includeOnly)).toBe(false);

    const withExclude = {
      match: ['*://*/*'],
      include: [],
      exclude: ['*://*/*/admin/*'],
      excludeMatch: ['https://example.com/private/*']
    };
    expect(scriptMatchesUrl('https://example.com/home', withExclude)).toBe(true);
    expect(scriptMatchesUrl('https://example.com/private/data', withExclude)).toBe(false);
  });

  it('falls back to broad registration for non-convertible includes', () => {
    const patterns = buildRegistrationPatterns({
      match: [],
      include: ['*example.com/path*'],
      exclude: ['https://example.com/admin/*'],
      excludeMatch: ['/^https:\\/\\/example\\.com\\/x/']
    });

    expect(patterns.matches).toEqual(['<all_urls>']);
    expect(patterns.usesBroadMatch).toBe(true);
    expect(patterns.excludeMatches).toEqual(['https://example.com/admin/*']);
  });

  it('converts only valid rules to chrome match patterns', () => {
    expect(toChromeMatchPattern('*://*/*')).toBe('*://*/*');
    expect(toChromeMatchPattern('https://example.com/*')).toBe('https://example.com/*');
    expect(toChromeMatchPattern('https://example.com')).toBe('https://example.com/*');
    expect(toChromeMatchPattern('*example.com*')).toBeNull();
    expect(toChromeMatchPattern('/regex/')).toBeNull();
    expect(toChromeMatchPattern('file:///*')).toBe('file:///*');
  });

  it('enforces @connect for cross-origin targets', () => {
    expect(isConnectAllowed([], 'https://api.other.com/x', 'https://site.com/')).toBe(true);
    expect(isConnectAllowed(['example.com'], 'https://example.com/x', 'https://site.com/')).toBe(true);
    expect(isConnectAllowed(['*.example.com'], 'https://api.example.com/x', 'https://site.com/')).toBe(true);
    expect(isConnectAllowed(['example.com'], 'https://api.other.com/x', 'https://site.com/')).toBe(false);
    expect(isConnectAllowed(['example.com'], 'https://site.com/same', 'https://site.com/page')).toBe(true);
    expect(isConnectAllowed(['self'], 'https://site.com/same', 'https://site.com/page')).toBe(true);
  });

  it('uses only header directives when a valid UserScript header exists', () => {
    const config = resolveCompatConfig({
      code: `// ==UserScript==
// @name Meta Name
// @include https://example.com/app/*
// @grant GM_xmlhttpRequest
// ==/UserScript==`,
      match: ['*://*/*'],
      include: ['https://stale.example.com/*'],
      noFrames: true
    });

    expect(config.match).toEqual([]);
    expect(config.include).toEqual(['https://example.com/app/*']);
    expect(config.noFrames).toBe(false);
    expect(grantsGMXmlHttpRequest(config.grant)).toBe(true);
    expect(grantsGMXmlHttpRequest(['GM.getValue'])).toBe(false);
  });

  it('clears stored directives removed from the header (delete directive)', () => {
    const config = resolveCompatConfig({
      code: `// ==UserScript==
// @name Meta Name
// ==/UserScript==`,
      match: ['*://*/*'],
      include: ['https://stale.example.com/*'],
      exclude: ['*://old.example.com/*'],
      excludeMatch: ['*://old2.example.com/*'],
      grant: ['GM_xmlhttpRequest'],
      require: ['https://old.example.com/lib.js'],
      resource: [{ name: 'old', url: 'https://old.example.com/a.png' }],
      connect: ['old.example.com'],
      noFrames: true,
      runAt: 'document-start'
    });

    expect(config.match).toEqual([]);
    expect(config.include).toEqual([]);
    expect(config.exclude).toEqual([]);
    expect(config.excludeMatch).toEqual([]);
    expect(config.grant).toEqual([]);
    expect(config.require).toEqual([]);
    expect(config.resources).toEqual([]);
    expect(config.connect).toEqual([]);
    expect(config.noFrames).toBe(false);
    expect(config.runAt).toBe('document-idle');
  });

  it('falls back to stored fields only for legacy headerless scripts', () => {
    const config = resolveCompatConfig({
      code: 'console.log("legacy")',
      match: ['https://legacy.example.com/*'],
      grant: ['GM_xmlhttpRequest'],
      noFrames: true,
      runAt: 'document-start'
    });

    expect(config.match).toEqual(['https://legacy.example.com/*']);
    expect(grantsGMXmlHttpRequest(config.grant)).toBe(true);
    expect(config.noFrames).toBe(true);
    expect(config.runAt).toBe('document-start');
  });

  it('accepts GM_download grants for GM_xmlhttpRequest authorization', () => {
    expect(grantsGMXmlHttpRequest(['GM_download'])).toBe(true);
    expect(grantsGMXmlHttpRequest(['gm_download'])).toBe(true);
    expect(grantsGMXmlHttpRequest(['GM.download'])).toBe(true);
    expect(grantsGMXmlHttpRequest(['gm.download'])).toBe(true);
    expect(grantsGMXmlHttpRequest(['GM_setValue'])).toBe(false);
  });
});

describe('GM request credential guard', () => {
  it('binds tokens to script instances and tabs', () => {
    const guard = new GmRequestGuard();
    const token = generateGmToken();
    expect(isValidGmToken(token)).toBe(true);

    guard.registerToken('script-a', token);
    expect(guard.verify('script-a', token)).toBe(true);
    expect(guard.verify('script-a', generateGmToken())).toBe(false);
    expect(guard.verify('script-b', token)).toBe(false);

    const tabToken = generateGmToken();
    guard.registerToken('script-a', tabToken, { tabId: 7, ttlMs: 60000 });
    expect(guard.verify('script-a', tabToken, 7)).toBe(true);
    expect(guard.verify('script-a', tabToken, 8)).toBe(false);
  });

  it('rejects expired tokens and replayed nonces', () => {
    const guard = new GmRequestGuard();
    const token = generateGmToken();
    guard.registerToken('script-a', token, { ttlMs: -1000 });
    expect(guard.verify('script-a', token)).toBe(false);

    const nonce = buildGmNonceFromCanonical(token, 'script-a', 'canonical');
    expect(isValidGmNonce(nonce)).toBe(true);
    expect(guard.consumeNonce('script-a', nonce)).toBe(true);
    expect(guard.consumeNonce('script-a', nonce)).toBe(false);
    expect(guard.consumeNonce('script-a', buildGmNonceFromCanonical(token, 'script-a', 'other'))).toBe(true);
  });

  it('rotates the single instance token and keeps tab tokens without eviction', () => {
    const guard = new GmRequestGuard();
    const first = generateGmToken();
    const second = generateGmToken();
    guard.registerToken('script-a', first);
    guard.registerToken('script-a', second);
    expect(guard.verify('script-a', first)).toBe(false);
    expect(guard.verify('script-a', second)).toBe(true);
    expect(guard.getInstanceToken('script-a')).toBe(second);

    const tabTokens: string[] = [];
    for (let tabId = 1; tabId <= 20; tabId += 1) {
      const tabToken = generateGmToken();
      tabTokens.push(tabToken);
      guard.registerToken('script-a', tabToken, { tabId, ttlMs: 60000 });
    }
    expect(guard.verify('script-a', tabTokens[0], 1)).toBe(true);
    expect(guard.verify('script-a', tabTokens[19], 20)).toBe(true);
    expect(guard.getTabToken('script-a', 7)).toBe(tabTokens[6]);

    const replacement = generateGmToken();
    guard.registerToken('script-a', replacement, { tabId: 7, ttlMs: 60000 });
    expect(guard.verify('script-a', tabTokens[6], 7)).toBe(false);
    expect(guard.getTabToken('script-a', 7)).toBe(replacement);
    expect(guard.getValidTokens('script-a', 7)).toContain(second);
  });

  it('restores legacy serialized token arrays without multiple instance tokens', () => {
    const guard = new GmRequestGuard();
    const oldInstance = generateGmToken();
    const newInstance = generateGmToken();
    const tabToken = generateGmToken();
    guard.restore({
      'script-a': [
        { scriptId: 'script-a', token: oldInstance, createdAt: 1 },
        { scriptId: 'script-a', token: newInstance, createdAt: 2 },
        { scriptId: 'script-a', token: tabToken, createdAt: 3, tabId: 9, expiresAt: Date.now() + 60000 }
      ]
    });
    expect(guard.verify('script-a', oldInstance)).toBe(false);
    expect(guard.verify('script-a', newInstance)).toBe(true);
    expect(guard.verify('script-a', tabToken, 9)).toBe(true);
    expect(guard.verify('script-a', tabToken, 10)).toBe(false);
  });
});

describe('GM nonce binding', () => {
  it('verifies token + script + canonical params and rejects tampering', () => {
    const token = generateGmToken();
    const params = {
      method: 'POST',
      url: 'https://api.example.com/data',
      headers: { 'Content-Type': 'application/json', 'X-Test': '1' },
      data: '{"a":1}',
      binary: false,
      timeout: 5000
    };
    const canonical = canonicalizeGmParams(params);
    const nonce = buildGmNonceFromCanonical(token, 'script-a', canonical, 'a'.repeat(32));

    expect(verifyGmNonce(token, 'script-a', canonical, nonce)).toBe(true);
    expect(verifyGmNonce(generateGmToken(), 'script-a', canonical, nonce)).toBe(false);
    expect(verifyGmNonce(token, 'script-b', canonical, nonce)).toBe(false);
    expect(verifyGmNonce(token, 'script-a', canonicalizeGmParams({ ...params, method: 'GET' }), nonce)).toBe(false);
    expect(verifyGmNonce(token, 'script-a', canonicalizeGmParams({ ...params, url: 'https://evil.example/' }), nonce)).toBe(false);
    expect(verifyGmNonce(token, 'script-a', canonical, `${nonce.slice(0, -1)}${nonce.endsWith('0') ? '1' : '0'}`)).toBe(false);
    expect(isValidGmNonce('a'.repeat(32))).toBe(false);
  });

  it('produces deterministic xhr nonces and known SHA-256 vectors', () => {
    const token = generateGmToken();
    const params = { method: 'get', url: 'https://example.com', timeout: 0 };
    const nonce = buildGmXhrNonce(token, 'script-a', params, 'b'.repeat(32));
    expect(nonce).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);
    expect(verifyGmNonce(token, 'script-a', canonicalizeGmParams(params), nonce)).toBe(true);
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('GM redirect validation', () => {
  const base = {
    status: 302,
    location: 'https://api.example.com/next',
    currentUrl: 'https://api.example.com/start',
    method: 'GET',
    connect: ['api.example.com'],
    pageUrl: 'https://site.example.com/page',
    redirectCount: 0
  };

  it('follows allowed redirects and resolves relative locations', () => {
    const decision = evaluateGmRedirect(base);
    expect(decision.action).toBe('follow');
    if (decision.action === 'follow') {
      expect(decision.url).toBe('https://api.example.com/next');
      expect(decision.redirectCount).toBe(1);
    }
    const relative = evaluateGmRedirect({ ...base, location: '/v2/data' });
    expect(relative.action).toBe('follow');
    if (relative.action === 'follow') expect(relative.url).toBe('https://api.example.com/v2/data');
  });

  it('rejects disallowed hosts, non-http protocols, opaque and excessive redirects', () => {
    expect(evaluateGmRedirect({ ...base, location: 'https://evil.example/steal' })).toMatchObject({
      action: 'reject',
      reason: 'connect-denied'
    });
    expect(evaluateGmRedirect({ ...base, location: 'file:///etc/passwd' })).toMatchObject({
      action: 'reject',
      reason: 'unsupported-protocol'
    });
    expect(evaluateGmRedirect({ ...base, location: 'javascript:alert(1)' })).toMatchObject({
      action: 'reject',
      reason: 'unsupported-protocol'
    });
    expect(evaluateGmRedirect({ ...base, location: null })).toMatchObject({
      action: 'reject',
      reason: 'missing-location'
    });
    expect(evaluateGmRedirect({ ...base, opaque: true })).toMatchObject({
      action: 'reject',
      reason: 'opaque-redirect'
    });
    expect(evaluateGmRedirect({ ...base, redirectCount: GM_XHR_MAX_REDIRECTS })).toMatchObject({
      action: 'reject',
      reason: 'too-many-redirects'
    });
  });

  it('downgrades POST to GET on 301/302/303 and strips body headers', () => {
    const post = {
      ...base,
      status: 303,
      method: 'POST',
      data: 'payload',
      headers: { 'Content-Type': 'application/json', 'X-Keep': 'yes', 'Content-Length': '7' }
    };
    const decision = evaluateGmRedirect(post);
    expect(decision).toMatchObject({
      action: 'follow',
      method: 'GET',
      data: undefined,
      headers: { 'X-Keep': 'yes' }
    });
    const preserve = evaluateGmRedirect({ ...post, status: 307 });
    expect(preserve).toMatchObject({
      action: 'follow',
      method: 'POST',
      data: 'payload',
      headers: { 'Content-Type': 'application/json', 'X-Keep': 'yes', 'Content-Length': '7' }
    });
  });
});

describe('GM wrapper code generation', () => {
  const baseScript = {
    id: 'compat-script',
    name: 'Compat Script',
    version: '1.0.0',
    description: 'test',
    match: ['*://*/*'],
    code: ''
  };

  it('exposes the classic GM_* and GM.* API surface', () => {
    const code = buildWrappedUserScript(baseScript, { token: generateGmToken(), appVersion: '3.6.0' });

    [
      'GM_info',
      'GM_getValue',
      'GM_setValue',
      'GM_deleteValue',
      'GM_listValues',
      'GM_addValueChangeListener',
      'GM_removeValueChangeListener',
      'GM_addStyle',
      'GM_addElement',
      'GM_openInTab',
      'GM_setClipboard',
      'GM_notification',
      'GM_registerMenuCommand',
      'GM_getResourceText',
      'GM_getResourceURL',
      'GM_download',
      'GM_xmlhttpRequest',
      'xmlHttpRequest:',
      'unsafeWindow'
    ].forEach((api) => {
      expect(code).toContain(api);
    });
  });

  it('embeds the instance token and resource payloads', () => {
    const token = generateGmToken();
    const code = buildWrappedUserScript(baseScript, {
      token,
      appVersion: '3.6.0',
      resources: [{ name: 'logo', url: 'https://cdn.example.com/logo.png', dataUrl: 'data:image/png;base64,AAAA' }]
    });

    expect(code).toContain(token);
    expect(code).toContain('data:image/png;base64,AAAA');
  });

  it('runs user code with working storage and style APIs', () => {
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        code: `
        window.__egCompat = { before: GM_getValue('counter', 0) };
        GM_setValue('counter', 42);
        window.__egCompat.after = GM_getValue('counter');
        window.__egCompat.keys = GM_listValues();
        window.__egCompat.style = Boolean(GM_addStyle('body{color:red}'));
        GM_deleteValue('counter');
        window.__egCompat.afterDelete = GM_getValue('counter', 'gone');
      `
      },
      { token: generateGmToken(), appVersion: '3.6.0' }
    );

    executeWrapper(code);

    const result = (window as unknown as Record<string, any>).__egCompat;
    expect(result.before).toBe(0);
    expect(result.after).toBe(42);
    expect(result.keys).toContain('counter');
    expect(result.style).toBe(true);
    expect(result.afterDelete).toBe('gone');
  });

  it('notifies value change listeners', () => {
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        code: `
        window.__egCompat = { events: [] };
        var listenerId = GM_addValueChangeListener('flag', function (name, oldValue, newValue, remote) {
          window.__egCompat.events.push([name, oldValue, newValue, remote]);
        });
        GM_setValue('flag', true);
        GM_removeValueChangeListener(listenerId);
        GM_setValue('flag', false);
      `
      },
      { token: generateGmToken(), appVersion: '3.6.0' }
    );

    executeWrapper(code);

    const result = (window as unknown as Record<string, any>).__egCompat;
    expect(result.events).toEqual([['flag', undefined, true, false]]);
  });

  it('executes @require assets before the user script', () => {
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        code: `window.__egRequireSeen = window.__egRequire;`
      },
      {
        token: generateGmToken(),
        appVersion: '3.6.0',
        requires: [{ url: 'https://cdn.example.com/lib.js', code: 'window.__egRequire = "loaded";' }]
      }
    );

    executeWrapper(code);
    expect((window as unknown as Record<string, any>).__egRequireSeen).toBe('loaded');
  });

  it('round-trips GM_xmlhttpRequest through the page bridge with token and nonce', async () => {
    const token = generateGmToken();
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        code: `
        window.__egCompat = {};
        GM_xmlhttpRequest({
          method: 'GET',
          url: 'https://api.example.com/data',
          responseType: 'json',
          onload: function (response) { window.__egCompat.response = response; },
          onerror: function (error) { window.__egCompat.error = error; }
        });
      `
      },
      { token, appVersion: '3.6.0' }
    );

    const requests: Array<Record<string, any>> = [];
    const bridge = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== 'EG_GM_xhr_request') return;
      requests.push(data);
      // jsdom 的 postMessage 不会填充 origin/source，这里直接派发等价的 MessageEvent
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          type: 'EG_GM_xhr_response',
          requestId: data.requestId,
          status: 200,
          statusText: 'OK',
          responseHeaders: 'content-type: application/json',
          responseText: '{"ok":true}',
          finalUrl: data.url
        },
        origin: window.location.origin,
        source: window
      }));
    };

    window.addEventListener('message', bridge);
    try {
      executeWrapper(code);
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      window.removeEventListener('message', bridge);
    }

    expect(requests).toHaveLength(1);
    expect(requests[0].scriptId).toBe('compat-script');
    expect(requests[0].token).toBeUndefined();
    expect(requests[0].nonce).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);

    const result = (window as unknown as Record<string, any>).__egCompat;
    expect(result.error).toBeUndefined();
    expect(result.response.status).toBe(200);
    expect(result.response.response).toEqual({ ok: true });
  });

  it('uses runtime transport without page postMessage and hides token/response from page listeners', async () => {
    const token = generateGmToken();
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        code: `
        window.__egCompat = {};
        GM_xmlhttpRequest({
          method: 'GET',
          url: 'https://api.example.com/data',
          responseType: 'json',
          onload: function (response) { window.__egCompat.response = response; },
          onerror: function (error) { window.__egCompat.error = error; }
        });
      `
      },
      { token, appVersion: '3.6.0', transport: 'runtime' }
    );

    const runtimeMessages: Array<Record<string, any>> = [];
    const pageMessages: unknown[] = [];
    const pageListener = (event: MessageEvent) => pageMessages.push(event.data);
    const chromeStub = {
      runtime: {
        lastError: null,
        sendMessage: (message: Record<string, any>) => {
          runtimeMessages.push(message);
          if (message.type === 'GM_XHR') {
            return Promise.resolve({
              status: 200,
              statusText: 'OK',
              responseHeaders: 'content-type: application/json',
              responseText: '{"secret":"body"}',
              finalUrl: message.payload.url
            });
          }
          return Promise.resolve({ ok: true });
        }
      }
    };
    (globalThis as unknown as Record<string, unknown>).chrome = chromeStub;
    window.addEventListener('message', pageListener);
    try {
      executeWrapper(code);
      await new Promise((resolve) => setTimeout(resolve, 30));
    } finally {
      window.removeEventListener('message', pageListener);
      delete (globalThis as unknown as Record<string, unknown>).chrome;
    }

    expect(pageMessages).toHaveLength(0);
    const request = runtimeMessages.find((message) => message.type === 'GM_XHR');
    expect(request).toBeTruthy();
    expect(request?.payload.token).toBeUndefined();
    expect(JSON.stringify(request)).not.toContain(token);
    expect(request?.payload.nonce).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);
    expect(JSON.stringify(request)).not.toContain('secret');

    const result = (window as unknown as Record<string, any>).__egCompat;
    expect(result.error).toBeUndefined();
    expect(result.response.response).toEqual({ secret: 'body' });
  });

  it('skips execution when the URL does not match @match/@include', () => {
    const code = buildWrappedUserScript(
      {
        ...baseScript,
        match: ['https://example.com/*'],
        code: `window.__egCompat = 'should-not-run';`
      },
      { token: generateGmToken(), appVersion: '3.6.0' }
    );

    executeWrapper(code);
    expect((window as unknown as Record<string, any>).__egCompat).toBeUndefined();
  });

  it('does not propagate user script runtime errors', () => {
    const code = buildWrappedUserScript(
      { ...baseScript, code: `throw new Error('boom');` },
      { token: generateGmToken(), appVersion: '3.6.0' }
    );

    expect(() => executeWrapper(code)).not.toThrow();
  });
});
