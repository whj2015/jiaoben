import { ScriptResource } from '../types';
import { CompatScriptSource, getGuardPatternSources, resolveCompatConfig } from './scriptMatch';
import { sha256Hex } from './gmAuth';

export interface GmRequireAsset {
  url: string;
  code: string;
}

export interface GmResourceAsset extends ScriptResource {
  text?: string;
  dataUrl?: string;
}

export interface WrapperBuildOptions {
  /** 由 background 签发的脚本实例凭据，用于 GM_xmlhttpRequest 可信调用链 */
  token: string;
  /** 扩展版本号，暴露为 GM_info.version */
  appVersion: string;
  /** 原生 userScripts 链路可用时走 runtime 直连；否则回退页面 postMessage */
  transport?: 'runtime' | 'page';
  requires?: GmRequireAsset[];
  resources?: GmResourceAsset[];
}

export interface WrapperScriptInfo extends CompatScriptSource {
  id: string;
  name: string;
  version: string;
  description?: string;
}

export const sanitizeScriptName = (name: string): string =>
  (name || '').replace(/[<>:"/\\|?*\x00-\x1F]/g, '').substring(0, 200);

/**
 * 生成注入到页面的 GM 兼容包装代码。
 *
 * 设计要点：
 * - 生成 ES5 风格代码，避免跟页面里的老库互相干扰；
 * - 所有内部标识符加 eg 前缀，降低与用户脚本变量冲突的概率；
 * - @require / @resource 在注册阶段预取并内联，运行时不需要 eval，也不放宽 CSP；
 * - 运行时再做一次 @match/@include/@exclude/@exclude-match 守卫，
 *   以便 @include 的 glob/正则可以使用 <all_urls> 注册后精确过滤。
 */
export const buildWrappedUserScript = (
  script: WrapperScriptInfo,
  options: WrapperBuildOptions
): string => {
  const config = resolveCompatConfig(script);
  const meta = config.meta;
  const safeId = script.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = sanitizeScriptName(script.name);
  const guards = getGuardPatternSources(config);

  const runtimeConfig = {
    scriptId: script.id,
    name: safeName,
    namespace: meta.namespace || '',
    version: script.version || meta.version || '0.1',
    description: script.description || meta.description || '',
    author: meta.author || '',
    appVersion: options.appVersion,
    token: options.token,
    transport: options.transport || 'page',
    storagePrefix: `GM_${safeId}_`,
    includePatterns: guards.include,
    excludePatterns: guards.exclude,
    rawMatch: config.match,
    rawInclude: config.include,
    rawExclude: [...config.exclude, ...config.excludeMatch],
    rawExcludeMatch: config.excludeMatch,
    grant: config.grant,
    connect: config.connect,
    runAt: config.runAt,
    noFrames: config.noFrames,
    resources: (options.resources || []).map((resource) => ({
      name: resource.name,
      url: resource.url,
      ...(resource.text !== undefined ? { text: resource.text } : {}),
      ...(resource.dataUrl !== undefined ? { dataUrl: resource.dataUrl } : {})
    }))
  };

  const requireBlocks = (options.requires || [])
    .map((asset) => `  // == @require ${asset.url.replace(/\r?\n/g, ' ')}\n${asset.code}\n`)
    .join('\n');

  return `
(function () {
  'use strict';

  var egCfg = ${JSON.stringify(runtimeConfig)};

  var egLogPrefix = '[GM:' + egCfg.name + ']';
  var egTargetOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
  var EG_GM_XHR_REQUEST = 'EG_GM_xhr_request';
  var EG_GM_XHR_RESPONSE = 'EG_GM_xhr_response';
  var EG_GM_XHR_ABORT = 'EG_GM_xhr_abort';
  var EG_SCRIPT_LOG_EVENT = 'EG_SCRIPT_LOG';

  var egUseRuntime = egCfg.transport === 'runtime'
    && typeof chrome !== 'undefined'
    && chrome.runtime
    && typeof chrome.runtime.sendMessage === 'function';

  var egSendRuntimeMessage = function (message, callback) {
    if (!egUseRuntime) {
      callback(new Error('runtime messaging unavailable'), undefined);
      return;
    }
    var settled = false;
    var finish = function (err, response) {
      if (settled) return;
      settled = true;
      callback(err, response);
    };
    try {
      var result = chrome.runtime.sendMessage(message, function (response) {
        var lastError = null;
        try { lastError = chrome.runtime.lastError || null; } catch (e) {}
        if (lastError) finish(lastError, undefined);
        else finish(null, response);
      });
      if (result && typeof result.then === 'function') {
        result.then(function (response) { finish(null, response); }, function (err) { finish(err, undefined); });
      }
    } catch (e) {
      finish(e, undefined);
    }
  };

  var egSha256Hex = ${sha256Hex.toString()};

  var egCreateNonce = function () {
    var bytes = new Uint8Array(16);
    try {
      crypto.getRandomValues(bytes);
    } catch (e) {
      for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    var output = '';
    for (var j = 0; j < bytes.length; j++) {
      output += ('0' + bytes[j].toString(16)).slice(-2);
    }
    return output;
  };

  var egSanitizeHeaders = function (headers) {
    if (!headers || typeof headers !== 'object') return undefined;
    var result = {};
    var count = 0;
    for (var key in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, key)) continue;
      if (count >= 100) break;
      if (typeof key !== 'string' || key.length === 0 || key.length > 256) continue;
      var value = headers[key];
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      result[key] = String(value).substring(0, 4096);
      count += 1;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  };

  var egCanonicalizeParams = function (params) {
    var method = (params.method || 'GET').toUpperCase();
    var headers = params.headers
      ? Object.keys(params.headers).sort().map(function (key) { return [key, params.headers[key]]; })
      : null;
    var data = (params.data === undefined || params.data === null) ? null : String(params.data);
    var binary = params.binary ? 1 : 0;
    var timeout = (typeof params.timeout === 'number' && params.timeout > 0) ? params.timeout : 0;
    return JSON.stringify([method, params.url || '', headers, data, binary, timeout]);
  };

  var egCanonicalizeLog = function (params) {
    return JSON.stringify([params.level || 'log', params.message || '', params.url || '', params.scriptName || '']);
  };

  var egCanonicalizeAbort = function (requestId) {
    return JSON.stringify([requestId || '']);
  };

  var egBuildNonce = function (canonical) {
    var randomHex = egCreateNonce();
    return randomHex + '.' + egSha256Hex(egCfg.token + '|' + egCfg.scriptId + '|' + canonical + '|' + randomHex);
  };

  var egMatches = function (sources) {
    if (!sources || !sources.length) return false;
    var href = window.location.href;
    for (var i = 0; i < sources.length; i++) {
      try {
        if (new RegExp(sources[i], 'i').test(href)) return true;
      } catch (e) {}
    }
    return false;
  };

  if (egCfg.includePatterns.length && !egMatches(egCfg.includePatterns)) return;
  if (egMatches(egCfg.excludePatterns)) return;
  if (egCfg.noFrames && window.top !== window) return;

  var egEmitLog = function (level, args) {
    try {
      var parts = [];
      for (var i = 0; i < args.length; i++) {
        var value = args[i];
        if (typeof value === 'string') { parts.push(value); continue; }
        if (value instanceof Error) { parts.push(value.name + ': ' + value.message); continue; }
        try { parts.push(JSON.stringify(value)); } catch (e) { parts.push(String(value)); }
      }
      var message = parts.join(' ').substring(0, 2000);
      var logUrl = window.location.href;
      var logPayload = {
        scriptId: egCfg.scriptId,
        scriptName: egCfg.name,
        level: level,
        message: message,
        url: logUrl
      };
      var logNonce = egBuildNonce(egCanonicalizeLog(logPayload));
      if (egUseRuntime) {
        egSendRuntimeMessage({
          type: 'SCRIPT_LOG',
          payload: {
            scriptId: logPayload.scriptId,
            scriptName: logPayload.scriptName,
            level: logPayload.level,
            message: logPayload.message,
            url: logPayload.url,
            nonce: logNonce
          }
        }, function () {});
      } else {
        window.postMessage({
          type: EG_SCRIPT_LOG_EVENT,
          scriptId: logPayload.scriptId,
          scriptName: logPayload.scriptName,
          level: logPayload.level,
          message: logPayload.message,
          url: logPayload.url,
          nonce: logNonce
        }, egTargetOrigin);
      }
    } catch (e) {}
  };

  var GM_info = {
    script: {
      name: egCfg.name,
      namespace: egCfg.namespace,
      version: egCfg.version,
      description: egCfg.description,
      author: egCfg.author,
      matches: egCfg.rawMatch,
      includes: egCfg.rawInclude,
      excludes: egCfg.rawExclude,
      'exclude-matches': egCfg.rawExcludeMatch,
      grant: egCfg.grant,
      'run-at': egCfg.runAt,
      resources: egCfg.resources.map(function (resource) {
        return { name: resource.name, url: resource.url };
      })
    },
    scriptHandler: 'EdgeGenius',
    version: egCfg.appVersion,
    scriptWillUpdate: false
  };

  var GM_log = function () {
    console.log.apply(console, [egLogPrefix].concat(Array.prototype.slice.call(arguments)));
    egEmitLog('log', arguments);
  };

  // ---------------- 存储 ----------------
  var egStoragePrefix = egCfg.storagePrefix;
  var egStorageOk = true;
  try {
    localStorage.setItem('__eg_probe__', '1');
    localStorage.removeItem('__eg_probe__');
  } catch (e) {
    egStorageOk = false;
  }

  var egMemoryValues = {};
  var egValueListeners = {};
  var egListenerRecords = {};
  var egListenerSeq = 0;

  var egSafeParse = function (raw) {
    if (raw === null || raw === undefined) return undefined;
    try { return JSON.parse(raw); } catch (e) { return raw; }
  };

  var egReadValue = function (name) {
    if (!egStorageOk) {
      return Object.prototype.hasOwnProperty.call(egMemoryValues, name) ? egMemoryValues[name] : undefined;
    }
    try { return egSafeParse(localStorage.getItem(egStoragePrefix + name)); } catch (e) { return undefined; }
  };

  var egWriteValue = function (name, value) {
    if (!egStorageOk) { egMemoryValues[name] = value; return; }
    localStorage.setItem(egStoragePrefix + name, JSON.stringify(value));
  };

  var egRemoveValue = function (name) {
    if (!egStorageOk) { delete egMemoryValues[name]; return; }
    localStorage.removeItem(egStoragePrefix + name);
  };

  var egFireValueChange = function (name, oldValue, newValue, remote) {
    var list = egValueListeners[name];
    if (!list || !list.length) return;
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i++) {
      try { snapshot[i](name, oldValue, newValue, remote); } catch (e) { egEmitLog('error', [e]); }
    }
  };

  var GM_getValue = function (name, defaultValue) {
    var value = egReadValue(name);
    return value === undefined ? defaultValue : value;
  };

  var GM_setValue = function (name, value) {
    var oldValue = egReadValue(name);
    try {
      egWriteValue(name, value);
    } catch (e) {
      console.error(egLogPrefix, 'GM_setValue failed', e);
      return;
    }
    egFireValueChange(name, oldValue, value, false);
  };

  var GM_deleteValue = function (name) {
    var oldValue = egReadValue(name);
    try { egRemoveValue(name); } catch (e) { console.error(egLogPrefix, 'GM_deleteValue failed', e); return; }
    egFireValueChange(name, oldValue, undefined, false);
  };

  var GM_listValues = function () {
    var result = [];
    if (!egStorageOk) {
      for (var key in egMemoryValues) {
        if (Object.prototype.hasOwnProperty.call(egMemoryValues, key)) result.push(key);
      }
      return result;
    }
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var fullKey = localStorage.key(i);
        if (fullKey && fullKey.indexOf(egStoragePrefix) === 0) {
          result.push(fullKey.substring(egStoragePrefix.length));
        }
      }
    } catch (e) {}
    return result;
  };

  var GM_addValueChangeListener = function (name, listener) {
    if (typeof listener !== 'function') return '';
    var id = 'egvl_' + (++egListenerSeq) + '_' + Date.now();
    if (!egValueListeners[name]) egValueListeners[name] = [];
    egValueListeners[name].push(listener);
    egListenerRecords[id] = { name: name, listener: listener };
    return id;
  };

  var GM_removeValueChangeListener = function (id) {
    var record = egListenerRecords[id];
    if (!record) return;
    var list = egValueListeners[record.name] || [];
    egValueListeners[record.name] = list.filter(function (item) { return item !== record.listener; });
    delete egListenerRecords[id];
  };

  try {
    window.addEventListener('storage', function (event) {
      if (!event || !event.key || event.key.indexOf(egStoragePrefix) !== 0) return;
      var name = event.key.substring(egStoragePrefix.length);
      egFireValueChange(name, egSafeParse(event.oldValue), egSafeParse(event.newValue), true);
    });
  } catch (e) {}

  // ---------------- DOM / 页面能力 ----------------
  var GM_addStyle = function (css) {
    var style = document.createElement('style');
    style.textContent = String(css);
    (document.head || document.documentElement).appendChild(style);
    return style;
  };

  var GM_addElement = function (tag, attributes, children) {
    if (attributes && typeof attributes === 'object' && (attributes instanceof Node || Array.isArray(attributes))) {
      children = attributes;
      attributes = null;
    }
    var el = document.createElement(String(tag));
    if (attributes) {
      if (typeof attributes === 'string') {
        el.textContent = attributes;
      } else {
        for (var key in attributes) {
          if (!Object.prototype.hasOwnProperty.call(attributes, key)) continue;
          try { el.setAttribute(key, String(attributes[key])); } catch (e) {}
        }
      }
    }
    var appendChildValue = function (child) {
      if (child === undefined || child === null) return;
      if (child instanceof Node) { el.appendChild(child); return; }
      el.appendChild(document.createTextNode(String(child)));
    };
    if (Array.isArray(children)) {
      for (var i = 0; i < children.length; i++) appendChildValue(children[i]);
    } else {
      appendChildValue(children);
    }
    (document.head || document.documentElement).appendChild(el);
    return el;
  };

  var egFallbackCopy = function (text) {
    try {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      (document.body || document.documentElement).appendChild(textarea);
      textarea.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      if (textarea.parentNode) textarea.parentNode.removeChild(textarea);
      if (!ok) console.warn(egLogPrefix, 'GM_setClipboard failed (clipboard not available)');
    } catch (e) {
      console.warn(egLogPrefix, 'GM_setClipboard failed', e);
    }
  };

  var GM_setClipboard = function (text) {
    var content = String(text);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(content).catch(function () { egFallbackCopy(content); });
        return;
      }
    } catch (e) {}
    egFallbackCopy(content);
  };

  var GM_openInTab = function (url) {
    var win = null;
    try { win = window.open(String(url), '_blank'); } catch (e) {}
    if (win) { try { win.opener = null; } catch (e) {} }
    return win;
  };

  var GM_notification = function (details, ondone) {
    var opts = typeof details === 'string' ? { text: details } : (details || {});
    var finish = function () {
      if (typeof ondone === 'function') { try { ondone(); } catch (e) {} }
    };
    try {
      if (typeof Notification === 'undefined') {
        console.warn(egLogPrefix, 'GM_notification: Notification API unavailable');
        finish();
        return;
      }
      var show = function () {
        try {
          var notification = new Notification(String(opts.title || egCfg.name), {
            body: String(opts.text || ''),
            icon: opts.image ? String(opts.image) : undefined
          });
          notification.onclick = function () {
            try { window.focus(); } catch (e) {}
            if (typeof opts.onclick === 'function') { try { opts.onclick(); } catch (e) {} }
            notification.close();
          };
          finish();
        } catch (e) {
          console.warn(egLogPrefix, 'GM_notification failed', e);
        }
      };
      if (Notification.permission === 'granted') {
        show();
      } else if (Notification.permission !== 'denied' && typeof Notification.requestPermission === 'function') {
        Notification.requestPermission().then(function (permission) {
          if (permission === 'granted') show(); else finish();
        }).catch(function () { finish(); });
      } else {
        finish();
      }
    } catch (e) {
      finish();
    }
  };

  var egMenuCommands = {};
  var egMenuSeq = 0;

  var GM_registerMenuCommand = function (caption, onClick, accessKey) {
    var id = 'egmc_' + (++egMenuSeq) + '_' + Date.now();
    egMenuCommands[id] = { caption: String(caption), onClick: onClick, accessKey: accessKey, id: id };
    console.info(egLogPrefix, 'GM_registerMenuCommand: ' + caption + ' (EdgeGenius 暂未提供菜单 UI)');
    return id;
  };

  var GM_unregisterMenuCommand = function (id) {
    delete egMenuCommands[id];
  };

  // ---------------- @resource ----------------
  var egResources = {};
  for (var egResourceIndex = 0; egResourceIndex < egCfg.resources.length; egResourceIndex++) {
    egResources[egCfg.resources[egResourceIndex].name] = egCfg.resources[egResourceIndex];
  }

  var GM_getResourceText = function (name) {
    var resource = egResources[name];
    if (!resource) {
      console.warn(egLogPrefix, 'GM_getResourceText: unknown @resource ' + name);
      return '';
    }
    return typeof resource.text === 'string' ? resource.text : '';
  };

  var GM_getResourceURL = function (name) {
    var resource = egResources[name];
    if (!resource) {
      console.warn(egLogPrefix, 'GM_getResourceURL: unknown @resource ' + name);
      return '';
    }
    return typeof resource.dataUrl === 'string' ? resource.dataUrl : '';
  };

  // ---------------- GM_xmlhttpRequest ----------------
  var egSerializeBody = function (data) {
    if (data === undefined || data === null) return undefined;
    if (typeof data === 'string') return data;
    try {
      if (typeof URLSearchParams !== 'undefined' && data instanceof URLSearchParams) return data.toString();
      if (typeof FormData !== 'undefined' && data instanceof FormData) {
        var pairs = [];
        data.forEach(function (value, key) {
          if (typeof value === 'string') {
            pairs.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
          }
        });
        return pairs.join('&');
      }
    } catch (e) {}
    try { return JSON.stringify(data); } catch (e) { return String(data); }
  };

  var GM_xmlhttpRequest = function (details) {
    var opts = details || {};
    if (!opts.url || typeof opts.url !== 'string') throw new Error('GM_xmlhttpRequest: url is required');

    var requestId = 'eg_' + egCreateNonce();
    var responseType = opts.responseType || 'text';
    var wantsBinary = responseType === 'arraybuffer' || responseType === 'blob' || Boolean(opts.binary);
    var timeout = typeof opts.timeout === 'number' && opts.timeout > 0 ? opts.timeout : 0;
    var method = (typeof opts.method === 'string' ? opts.method : 'GET').toUpperCase();
    var headers = egSanitizeHeaders(opts.headers);
    var data = egSerializeBody(opts.data);
    var finished = false;
    var timer = null;

    var cleanup = function () {
      window.removeEventListener('message', handler);
      if (timer) { clearTimeout(timer); timer = null; }
    };

    var finish = function (callback, payload) {
      if (finished) return;
      finished = true;
      cleanup();
      if (typeof callback === 'function') {
        try { callback(payload); } catch (e) { console.error(egLogPrefix, e); }
      }
    };

    var postAbort = function () {
      var abortNonce = egBuildNonce(egCanonicalizeAbort(requestId));
      try {
        if (egUseRuntime) {
          egSendRuntimeMessage({
            type: 'GM_XHR_ABORT',
            payload: { requestId: requestId, scriptId: egCfg.scriptId, nonce: abortNonce }
          }, function () {});
        } else {
          window.postMessage({
            type: EG_GM_XHR_ABORT,
            requestId: requestId,
            scriptId: egCfg.scriptId,
            nonce: abortNonce
          }, egTargetOrigin);
        }
      } catch (e) {}
    };

    var handleResponse = function (data) {
      if (!data || finished) return;

      if (data.error) {
        var isTimeout = Boolean(data.timedOut) || String(data.statusText || '').toLowerCase().indexOf('timeout') >= 0;
        var errorPayload = {
          finalUrl: opts.url,
          readyState: 4,
          status: data.status || 0,
          statusText: data.statusText || 'Error',
          error: data.error,
          context: opts.context
        };
        if (isTimeout && typeof opts.ontimeout === 'function') {
          finish(opts.ontimeout, errorPayload);
        } else {
          finish(opts.onerror || opts.ontimeout, errorPayload);
        }
        return;
      }

      var responseHeaders = data.responseHeaders || '';
      var text = typeof data.responseText === 'string' ? data.responseText : '';
      var response = text;

      if (responseType === 'json') {
        try { response = text ? JSON.parse(text) : null; } catch (e) { response = null; }
      } else if (wantsBinary) {
        response = new ArrayBuffer(0);
        if (data.responseBase64) {
          try {
            var binaryText = atob(data.responseBase64);
            var bytes = new Uint8Array(binaryText.length);
            for (var i = 0; i < binaryText.length; i++) bytes[i] = binaryText.charCodeAt(i);
            if (responseType === 'blob') {
              var mimeMatch = /content-type:\\s*([^\\r\\n;]+)/i.exec(responseHeaders);
              response = new Blob([bytes], { type: mimeMatch ? mimeMatch[1].trim() : 'application/octet-stream' });
            } else {
              response = bytes.buffer;
            }
          } catch (e) {}
        }
      }

      var payload = {
        finalUrl: data.finalUrl || opts.url,
        readyState: 4,
        status: data.status || 0,
        statusText: data.statusText || '',
        responseHeaders: responseHeaders,
        responseText: wantsBinary ? '' : text,
        response: response,
        context: opts.context
      };

      if (typeof opts.onload === 'function') {
        finish(opts.onload, payload);
      } else {
        finish(opts.onreadystatechange, payload);
      }
    };

    var handler = function (event) {
      if (event.source !== window) return;
      if (window.location.origin !== 'null' && event.origin !== window.location.origin) return;
      var data = event.data;
      if (!data || data.type !== EG_GM_XHR_RESPONSE) return;
      if (data.requestId !== requestId || finished) return;
      handleResponse(data);
    };

    if (typeof opts.onreadystatechange === 'function') {
      try { opts.onreadystatechange({ readyState: 1, status: 0, statusText: '', context: opts.context }); } catch (e) {}
    }
    if (typeof opts.onloadstart === 'function') {
      try { opts.onloadstart({ readyState: 1, status: 0, context: opts.context }); } catch (e) {}
    }

    if (!egUseRuntime) {
      window.addEventListener('message', handler);
    }

    if (timeout) {
      timer = setTimeout(function () {
        if (finished) return;
        postAbort();
        var timeoutPayload = {
          finalUrl: opts.url,
          readyState: 4,
          status: 0,
          statusText: 'Timeout',
          error: 'Request timeout after ' + Math.round(timeout / 1000) + 's',
          context: opts.context
        };
        if (typeof opts.ontimeout === 'function') finish(opts.ontimeout, timeoutPayload);
        else finish(opts.onerror, timeoutPayload);
      }, timeout);
    }

    var requestPayload = {
      requestId: requestId,
      scriptId: egCfg.scriptId,
      nonce: egBuildNonce(egCanonicalizeParams({
        method: method,
        url: opts.url,
        headers: headers,
        data: data,
        binary: wantsBinary,
        timeout: timeout
      })),
      method: method,
      url: opts.url,
      headers: headers,
      data: data,
      binary: wantsBinary,
      timeout: timeout
    };

    try {
      if (egUseRuntime) {
        egSendRuntimeMessage({ type: 'GM_XHR', payload: requestPayload }, function (err, response) {
          if (finished) return;
          if (err) {
            finish(opts.onerror, {
              finalUrl: opts.url,
              readyState: 4,
              status: 0,
              statusText: 'Error',
              error: err && err.message ? err.message : String(err),
              context: opts.context
            });
            return;
          }
          handleResponse(response);
        });
      } else {
        window.postMessage({
          type: EG_GM_XHR_REQUEST,
          requestId: requestPayload.requestId,
          nonce: requestPayload.nonce,
          scriptId: requestPayload.scriptId,
          method: requestPayload.method,
          url: requestPayload.url,
          headers: requestPayload.headers,
          data: requestPayload.data,
          binary: requestPayload.binary,
          timeout: requestPayload.timeout
        }, egTargetOrigin);
      }
    } catch (e) {
      finish(opts.onerror, {
        finalUrl: opts.url,
        readyState: 4,
        status: 0,
        statusText: 'Error',
        error: e && e.message ? e.message : 'postMessage failed',
        context: opts.context
      });
      return { abort: function () {} };
    }

    return {
      abort: function () {
        if (finished) return;
        postAbort();
        var abortPayload = {
          finalUrl: opts.url,
          readyState: 4,
          status: 0,
          statusText: 'Abort',
          error: 'Aborted',
          context: opts.context
        };
        if (typeof opts.onabort === 'function') finish(opts.onabort, abortPayload);
        else finish(opts.onerror, abortPayload);
      }
    };
  };

  var GM_download = function (details) {
    var opts = typeof details === 'string' ? { url: details } : (details || {});
    var fail = function (message) {
      if (typeof opts.onerror === 'function') {
        try { opts.onerror({ error: message, url: opts.url, details: opts }); } catch (e) {}
      } else {
        egEmitLog('error', ['GM_download failed: ' + message]);
      }
    };
    if (!opts.url) {
      fail('url is required');
      return { abort: function () {} };
    }

    GM_xmlhttpRequest({
      method: 'GET',
      url: opts.url,
      headers: opts.headers,
      binary: true,
      timeout: opts.timeout || 60000,
      onload: function (response) {
        if (response.status < 200 || response.status >= 300) {
          fail('HTTP ' + response.status);
          return;
        }
        try {
          var blob = new Blob([response.response], { type: opts.mimeType || 'application/octet-stream' });
          var blobUrl = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = blobUrl;
          link.download = opts.name || 'download';
          link.style.display = 'none';
          (document.body || document.documentElement).appendChild(link);
          link.click();
          setTimeout(function () {
            URL.revokeObjectURL(blobUrl);
            if (link.parentNode) link.parentNode.removeChild(link);
          }, 30000);
          if (typeof opts.onload === 'function') {
            try { opts.onload({ readyState: 4, status: response.status, response: response.response, finalUrl: response.finalUrl }); } catch (e) {}
          }
        } catch (e) {
          fail(e && e.message ? e.message : 'download failed');
        }
      },
      onerror: function (error) { fail(error && error.error ? error.error : 'network error'); },
      ontimeout: function () { fail('timeout'); }
    });

    return { abort: function () {} };
  };

  // ---------------- GM.* (Promise) 命名空间 ----------------
  var GM = {
    info: GM_info,
    log: GM_log,
    getValue: function (name, defaultValue) { return Promise.resolve(GM_getValue(name, defaultValue)); },
    setValue: function (name, value) { GM_setValue(name, value); return Promise.resolve(); },
    deleteValue: function (name) { GM_deleteValue(name); return Promise.resolve(); },
    listValues: function () { return Promise.resolve(GM_listValues()); },
    addValueChangeListener: GM_addValueChangeListener,
    removeValueChangeListener: function (id) { GM_removeValueChangeListener(id); return Promise.resolve(); },
    xmlHttpRequest: function (details) {
      return new Promise(function (resolve, reject) {
        var request = GM_xmlhttpRequest(Object.assign({}, details, {
          onload: resolve,
          onerror: reject,
          ontimeout: reject,
          onabort: reject
        }));
        if (request && typeof request.abort === 'function' && details && details.signal
          && typeof details.signal.addEventListener === 'function') {
          details.signal.addEventListener('abort', function () { request.abort(); });
        }
      });
    },
    addStyle: GM_addStyle,
    addElement: GM_addElement,
    openInTab: function (url) { return Promise.resolve(GM_openInTab(url)); },
    setClipboard: function (text, info) { GM_setClipboard(text, info); return Promise.resolve(); },
    notification: function (details) {
      return new Promise(function (resolve) { GM_notification(details, resolve); });
    },
    registerMenuCommand: function (caption, onClick, accessKey) {
      return Promise.resolve(GM_registerMenuCommand(caption, onClick, accessKey));
    },
    unregisterMenuCommand: function (id) {
      GM_unregisterMenuCommand(id);
      return Promise.resolve();
    },
    getResourceText: function (name) { return Promise.resolve(GM_getResourceText(name)); },
    getResourceUrl: function (name) { return Promise.resolve(GM_getResourceURL(name)); },
    download: function (details) { return Promise.resolve(GM_download(details)); }
  };

  var unsafeWindow = window;

  // ---------------- @require (按声明顺序在用户代码之前执行) ----------------
${requireBlocks}
  // ---------------- 用户脚本 ----------------
  try {
${script.code}
  } catch (e) {
    console.error(egLogPrefix + ' Runtime Error:', e);
    egEmitLog('error', [e instanceof Error ? e.message : String(e)]);
  }
})();
`;
};
