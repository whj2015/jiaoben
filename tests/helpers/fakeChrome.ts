/**
 * background 模块测试用的 fake chrome 适配层。
 * 支持 storage（Promise + callback 双模式）、事件监听顺序记录、
 * tabs/runtime/action/scripting/userScripts 最小实现。
 */

import { vi } from 'vitest';

type Listener = (...args: any[]) => any;

export interface FakeChromeOptions {
  local?: Record<string, unknown>;
  session?: Record<string, unknown>;
  runtimeId?: string;
  userScripts?: boolean;
  onUserScriptMessage?: boolean;
}

export interface FakeChrome {
  chrome: Record<string, any>;
  listenerOrder: string[];
  listeners: Record<string, Listener[]>;
  localStore: Record<string, any>;
  sessionStore: Record<string, any>;
  registeredScripts: Map<string, { id: string; matches: string[]; js: Array<{ code: string }> }>;
  emitStorageChanged: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName?: string) => void;
  emitTabUpdated: (tabId: number, changeInfo: Record<string, unknown>, tab: Record<string, unknown>) => void;
  emitTabActivated: (tabId: number) => void;
  emitTabRemoved: (tabId: number) => void;
  emitMessage: (message: { type: string; payload?: unknown }, sender?: Record<string, unknown>) => Promise<unknown>;
}

const clone = <T>(value: T): T => {
  if (value === undefined || value === null) return value;
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
};

const createStorageArea = (store: Record<string, any>) => {
  const get = vi.fn((keys: unknown, callback?: (items: Record<string, unknown>) => void) => {
    const result: Record<string, unknown> = {};
    if (Array.isArray(keys)) {
      for (const key of keys) {
        if (typeof key === 'string' && key in store) result[key] = clone(store[key]);
      }
    } else if (typeof keys === 'string') {
      if (keys in store) result[keys] = clone(store[keys]);
    } else if (keys && typeof keys === 'object') {
      for (const [key, fallback] of Object.entries(keys as Record<string, unknown>)) {
        result[key] = key in store ? clone(store[key]) : fallback;
      }
    } else {
      Object.assign(result, clone(store));
    }
    if (typeof callback === 'function') {
      callback(result);
      return undefined;
    }
    return Promise.resolve(result);
  });

  const set = vi.fn((items: Record<string, unknown>, callback?: () => void) => {
    for (const [key, value] of Object.entries(items)) {
      store[key] = clone(value);
    }
    if (typeof callback === 'function') {
      callback();
      return undefined;
    }
    return Promise.resolve();
  });

  const remove = vi.fn((keys: string | string[], callback?: () => void) => {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      delete store[key];
    }
    if (typeof callback === 'function') {
      callback();
      return undefined;
    }
    return Promise.resolve();
  });

  return { get, set, remove };
};

export function installFakeChrome(options: FakeChromeOptions = {}): FakeChrome {
  const localStore: Record<string, any> = clone(options.local ?? {});
  const sessionStore: Record<string, any> = clone(options.session ?? {});
  const listenerOrder: string[] = [];
  const listeners: Record<string, Listener[]> = {};

  const registerEvent = (name: string) => ({
    addListener: vi.fn((listener: Listener) => {
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(listener);
      listenerOrder.push(name);
    })
  });

  const registeredScripts = new Map<string, { id: string; matches: string[]; js: Array<{ code: string }> }>();

  const local = createStorageArea(localStore);
  const session = createStorageArea(sessionStore);

  const storage: Record<string, any> = {
    local,
    session,
    onChanged: registerEvent('storage.onChanged')
  };

  const tabs: Record<string, any> = {
    onUpdated: registerEvent('tabs.onUpdated'),
    onActivated: registerEvent('tabs.onActivated'),
    onRemoved: registerEvent('tabs.onRemoved')
  };

  const runtime: Record<string, any> = {
    id: options.runtimeId ?? 'fake-extension-id',
    lastError: undefined,
    onMessage: registerEvent('runtime.onMessage'),
    sendMessage: vi.fn(async () => undefined),
    getURL: vi.fn((path: string) => `chrome-extension://fake/${path}`)
  };
  if (options.onUserScriptMessage) {
    runtime.onUserScriptMessage = registerEvent('runtime.onUserScriptMessage');
  }

  const action = {
    setBadgeText: vi.fn(),
    setBadgeBackgroundColor: vi.fn(),
    setBadgeTextColor: vi.fn()
  };

  const scripting = {
    executeScript: vi.fn(async () => [])
  };

  const userScripts = options.userScripts === false
    ? undefined
    : {
        register: vi.fn(async (scripts: Array<{ id: string; matches: string[]; js: Array<{ code: string }> }>) => {
          for (const script of scripts) {
            registeredScripts.set(script.id, clone(script));
          }
        }),
        unregister: vi.fn(async (filter?: { ids?: string[] }) => {
          if (filter?.ids) {
            for (const id of filter.ids) registeredScripts.delete(id);
          } else {
            registeredScripts.clear();
          }
        }),
        getScripts: vi.fn(async () => Array.from(registeredScripts.keys()).map((id) => ({ id }))),
        configureWorld: vi.fn(async () => undefined)
      };

  const chrome: Record<string, any> = {
    storage,
    tabs,
    runtime,
    action,
    scripting,
    ...(userScripts ? { userScripts } : {})
  };

  (globalThis as unknown as { chrome?: unknown }).chrome = chrome;

  const emit = (name: string, ...args: unknown[]) => {
    for (const listener of listeners[name] ?? []) {
      listener(...args);
    }
  };

  return {
    chrome,
    listenerOrder,
    listeners,
    localStore,
    sessionStore,
    registeredScripts,
    emitStorageChanged: (changes, areaName = 'local') => emit('storage.onChanged', changes, areaName),
    emitTabUpdated: (tabId, changeInfo, tab) => emit('tabs.onUpdated', tabId, changeInfo, tab),
    emitTabActivated: (tabId) => emit('tabs.onActivated', { tabId }),
    emitTabRemoved: (tabId) => emit('tabs.onRemoved', tabId),
    emitMessage: (message, sender = { id: chrome.runtime.id }) =>
      new Promise((resolve) => {
        const listener = listeners['runtime.onMessage']?.[0];
        if (!listener) {
          resolve(undefined);
          return;
        }
        const returned = listener(message, sender, resolve);
        if (returned !== true) resolve(undefined);
      })
  };
}

export function uninstallFakeChrome(): void {
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
}
