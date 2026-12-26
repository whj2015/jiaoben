/**
 * background 模块共享的脚本类型与 chrome 适配辅助。
 * 仅被 background 内部模块复用，不保存业务状态。
 */

export interface ScriptInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
  code: string;
  enabled: boolean;
  match?: string[];
  exclude?: string[];
  include?: string[];
  excludeMatch?: string[];
  grant?: string[];
  require?: string[];
  resource?: Array<{ name: string; url: string }>;
  connect?: string[];
  noFrames?: boolean;
  runAt?: 'document-start' | 'document-end' | 'document-idle';
  updatedAt?: number;
}

export interface UserScriptsApi {
  register: (scripts: Array<{
    id: string;
    matches: string[];
    excludeMatches?: string[];
    js: Array<{ code: string }>;
    runAt?: 'document_start' | 'document_end' | 'document_idle';
    world?: 'USER_SCRIPT' | 'MAIN';
  }>) => Promise<void>;
  unregister: (filter?: { ids?: string[] }) => Promise<void>;
  getScripts: () => Promise<Array<{ id: string }>>;
  configureWorld?: (options: { messaging?: boolean }) => Promise<void>;
}

export function getUserScriptsApi(): UserScriptsApi | null {
  if (typeof chrome === 'undefined') return null;
  const api = (chrome as unknown as { userScripts?: UserScriptsApi }).userScripts;
  if (!api || typeof api.register !== 'function' || typeof api.unregister !== 'function') {
    return null;
  }
  return api;
}

export async function getStoredScripts(): Promise<ScriptInfo[]> {
  try {
    const result = await chrome.storage.local.get(['user_scripts']);
    return (result.user_scripts || []) as ScriptInfo[];
  } catch {
    return [];
  }
}

export function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const allowedProtocols = ['http:', 'https:', 'ftp:', 'file:'];
    return allowedProtocols.includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
