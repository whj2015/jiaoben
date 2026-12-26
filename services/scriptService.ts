import { UserScript, ScriptVersion } from '../types';
import { validateFilename, validateScriptCode as validateCode } from '../utils/helpers';
import { parseScriptMetadata, normalizeRunAt } from '../domain/metadata';
import { 
  chromeStorageGet, 
  chromeStorageSet
} from '../utils/chromeApi';
import { DEFAULT_SCRIPT_TEMPLATE as CONFIG_DEFAULT_TEMPLATE, APP_CONFIG } from '../config/appConfig';
import { getAutoSyncToGitHub } from './settingsService';

const MAX_SCRIPT_SIZE = APP_CONFIG.SCRIPT.MAX_SIZE;
const MAX_SCRIPT_NAME_LENGTH = APP_CONFIG.SCRIPT.MAX_NAME_LENGTH;
const MAX_SCRIPT_COUNT = APP_CONFIG.SCRIPT.MAX_COUNT;
const MAX_HISTORY_VERSIONS = APP_CONFIG.SCRIPT.MAX_HISTORY_VERSIONS;
const HISTORY_BYTE_BUDGET = APP_CONFIG.SCRIPT.HISTORY_BYTE_BUDGET;
const MAX_STORAGE_BYTES = APP_CONFIG.SCRIPT.MAX_STORAGE_BYTES;

export const DEFAULT_SCRIPT_TEMPLATE = CONFIG_DEFAULT_TEMPLATE;

/**
 * 自动同步由调用方（popup）注入，避免 service 反向依赖 GitHub 层。
 * 不传参数表示全量同步，传脚本表示单条同步。
 */
type AutoSyncHandler = (script?: UserScript) => Promise<void>;
let autoSyncHandler: AutoSyncHandler | null = null;

export function registerAutoSyncHandler(handler: AutoSyncHandler | null): void {
  autoSyncHandler = handler;
}

function validateScriptName(name: string): boolean {
  return validateFilename(name, MAX_SCRIPT_NAME_LENGTH);
}

function validateScriptCode(code: string): boolean {
  return validateCode(code, MAX_SCRIPT_SIZE).valid;
}

const byteLength = (value: string): number => {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
};

/** 估算 user_scripts 写入 chrome.storage 后的字节数（保持存储结构不变）。 */
export const estimateUserScriptsBytes = (scripts: UserScript[]): number =>
  byteLength(JSON.stringify({ user_scripts: scripts }));

/** 历史记录按条数与总字节预算裁剪（新版本优先保留）。 */
export const trimHistoryToBudget = (
  history: ScriptVersion[],
  maxCount: number = MAX_HISTORY_VERSIONS,
  maxBytes: number = HISTORY_BYTE_BUDGET
): ScriptVersion[] => {
  const kept: ScriptVersion[] = [];
  let totalBytes = 0;
  for (const entry of history.slice(0, maxCount)) {
    const size = byteLength(JSON.stringify(entry));
    if (totalBytes + size > maxBytes) break;
    kept.push(entry);
    totalBytes += size;
  }
  return kept;
};

const getStorageQuotaBytes = (): number => {
  const runtime = (globalThis as { chrome?: { storage?: { local?: { QUOTA_BYTES?: number } } } }).chrome;
  const quota = runtime?.storage?.local?.QUOTA_BYTES;
  return typeof quota === 'number' && quota > 0 ? quota : MAX_STORAGE_BYTES;
};

export const parseMetadata = parseScriptMetadata;

export const getScripts = async (): Promise<UserScript[]> => {
  try {
    const result = await chromeStorageGet<UserScript[]>(['user_scripts']);
    return result.user_scripts || [];
  } catch (error) {
    console.error('[ScriptService] Failed to get scripts:', error);
    return [];
  }
};

export const saveScript = async (script: UserScript, skipAutoSync: boolean = false): Promise<void> => {
  if (!validateScriptName(script.name)) {
    throw new Error('Invalid script name');
  }
  
  if (!validateScriptCode(script.code)) {
    throw new Error('Invalid script code or size exceeds limit');
  }

  const scripts = await getScripts();
  
  if (scripts.length >= MAX_SCRIPT_COUNT && !scripts.find(s => s.id === script.id)) {
    throw new Error('Maximum number of scripts reached');
  }
  
  const index = scripts.findIndex(s => s.id === script.id);
  
  if (index >= 0) {
    const oldScript = scripts[index];
    
    if (oldScript.code !== script.code) {
      const archiveTimestamp = oldScript.updatedAt || Date.now();
      
      const historyEntry: ScriptVersion = {
        timestamp: archiveTimestamp,
        code: oldScript.code,
        version: oldScript.version
      };
      
      const existingHistory = oldScript.history || [];
      script.history = trimHistoryToBudget([historyEntry, ...existingHistory]);
    } else {
      script.history = trimHistoryToBudget(oldScript.history || []);
    }

    scripts[index] = script;
  } else {
    script.history = [];
    scripts.push(script);
  }

  if (estimateUserScriptsBytes(scripts) > getStorageQuotaBytes()) {
    throw new Error('storageQuotaExceeded');
  }

  try {
    await chromeStorageSet({ user_scripts: scripts });
  } catch (error) {
    console.error('[ScriptService] Failed to save script:', error);
    throw new Error('Failed to save script');
  }

  if (!skipAutoSync) {
    autoSyncScriptToGitHub(script).catch(err => {
      console.warn('[ScriptService] Auto sync to GitHub failed:', err);
    });
  }
};

const autoSyncScriptToGitHub = async (script: UserScript): Promise<void> => {
  try {
    const autoSyncEnabled = await getAutoSyncToGitHub();
    if (!autoSyncEnabled || !autoSyncHandler) {
      return;
    }
    await autoSyncHandler(script);
  } catch (error) {
    console.warn('[ScriptService] Auto sync to GitHub failed:', error);
  }
};

export const deleteScript = async (id: string): Promise<void> => {
  try {
    let scripts = await getScripts();
    scripts = scripts.filter(s => s.id !== id);
    await chromeStorageSet({ user_scripts: scripts });
  } catch (error) {
    console.error('[ScriptService] Failed to delete script:', error);
    throw new Error('Failed to delete script');
  }
};

export const toggleScript = async (id: string, enabled: boolean): Promise<void> => {
  try {
    const scripts = await getScripts();
    const script = scripts.find(s => s.id === id);
    if (script) {
      script.enabled = enabled;
      const index = scripts.findIndex(s => s.id === id);
      if (index >= 0) {
        scripts[index] = script;
        await chromeStorageSet({ user_scripts: scripts });
      }
    }
  } catch (error) {
    console.error('[ScriptService] Failed to toggle script:', error);
    throw new Error('Failed to toggle script');
  }
};

export const clearScriptHistory = async (id: string): Promise<void> => {
  try {
    const scripts = await getScripts();
    const script = scripts.find(s => s.id === id);
    
    if (script) {
      script.history = [];
      const index = scripts.findIndex(s => s.id === id);
      if (index >= 0) {
        scripts[index] = script;
        await chromeStorageSet({ user_scripts: scripts });
      }
    }
  } catch (error) {
    console.error('[ScriptService] Failed to clear history:', error);
    throw new Error('Failed to clear history');
  }
};

export const deleteScriptVersion = async (scriptId: string, timestamp: number): Promise<void> => {
  try {
    const scripts = await getScripts();
    const script = scripts.find(s => s.id === scriptId);
    
    if (script && script.history) {
      script.history = script.history.filter(v => v.timestamp !== timestamp);
      const index = scripts.findIndex(s => s.id === scriptId);
      if (index >= 0) {
        scripts[index] = script;
        await chromeStorageSet({ user_scripts: scripts });
      }
    }
  } catch (error) {
    console.error('[ScriptService] Failed to delete version:', error);
    throw new Error('Failed to delete version');
  }
};

export const createScriptFromCode = (code: string, id?: string): UserScript => {
  const meta = parseMetadata(code);
  return {
    id: id || Date.now().toString() + Math.random().toString(36).substring(2, 9),
    name: meta.name || '无标题脚本',
    description: meta.description || '',
    version: meta.version || '0.1',
    match: meta.match.length > 0 ? meta.match : (meta.include.length > 0 ? [] : ['*://*/*']),
    exclude: meta.exclude,
    code: code,
    enabled: true,
    runAt: normalizeRunAt(meta.runAt),
    updatedAt: Date.now(),
    history: [],
    namespace: meta.namespace,
    include: meta.include.length > 0 ? meta.include : undefined,
    excludeMatch: meta.excludeMatch.length > 0 ? meta.excludeMatch : undefined,
    grant: meta.grant.length > 0 ? meta.grant : undefined,
    require: meta.require.length > 0 ? meta.require : undefined,
    resource: meta.resource.length > 0 ? meta.resource : undefined,
    connect: meta.connect.length > 0 ? meta.connect : undefined,
    noFrames: meta.noFrames || false,
    icon: meta.icon,
    homepage: meta.homepage
  };
};

export interface NormalizedBackupScripts {
  scripts: UserScript[];
  skipped: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

function normalizeBackupScript(raw: unknown): UserScript | null {
  if (!isPlainObject(raw)) return null;

  const code = raw.code;
  if (typeof code !== 'string' || !code.trim()) return null;
  if (!validateScriptCode(code)) return null;

  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : undefined;
  const fallback = createScriptFromCode(code, id);

  let name: string;
  if (raw.name === undefined || raw.name === null) name = fallback.name;
  else if (typeof raw.name === 'string') name = raw.name.trim() || fallback.name;
  else return null;
  if (!validateScriptName(name)) return null;

  let match: string[];
  if (raw.match === undefined || raw.match === null) match = fallback.match;
  else if (isStringArray(raw.match)) match = [...raw.match];
  else return null;

  let enabled: boolean;
  if (raw.enabled === undefined || raw.enabled === null) enabled = true;
  else if (typeof raw.enabled === 'boolean') enabled = raw.enabled;
  else return null;

  const exclude = isStringArray(raw.exclude) ? [...raw.exclude] : fallback.exclude;
  const include = raw.include === undefined || raw.include === null
    ? fallback.include
    : isStringArray(raw.include) ? raw.include : fallback.include;
  const excludeMatch = raw.excludeMatch === undefined || raw.excludeMatch === null
    ? fallback.excludeMatch
    : isStringArray(raw.excludeMatch) ? raw.excludeMatch : fallback.excludeMatch;
  const grant = raw.grant === undefined || raw.grant === null
    ? fallback.grant
    : isStringArray(raw.grant) ? raw.grant : fallback.grant;
  const requireList = raw.require === undefined || raw.require === null
    ? fallback.require
    : isStringArray(raw.require) ? raw.require : fallback.require;
  const connect = raw.connect === undefined || raw.connect === null
    ? fallback.connect
    : isStringArray(raw.connect) ? raw.connect : fallback.connect;
  const resource = raw.resource === undefined || raw.resource === null
    ? fallback.resource
    : Array.isArray(raw.resource)
      ? raw.resource
          .filter(
            (item): item is { name: string; url: string } =>
              isPlainObject(item) && typeof item.name === 'string' && typeof item.url === 'string'
          )
          .map((item) => ({ name: item.name, url: item.url }))
      : fallback.resource;

  return {
    ...fallback,
    id: fallback.id,
    name,
    description: typeof raw.description === 'string' ? raw.description : fallback.description,
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version : fallback.version,
    match,
    exclude,
    code,
    enabled,
    runAt: typeof raw.runAt === 'string' ? normalizeRunAt(raw.runAt) : fallback.runAt,
    updatedAt: Date.now(),
    history: [],
    namespace: typeof raw.namespace === 'string' ? raw.namespace : fallback.namespace,
    include: include && include.length > 0 ? include : undefined,
    excludeMatch: excludeMatch && excludeMatch.length > 0 ? excludeMatch : undefined,
    grant: grant && grant.length > 0 ? grant : undefined,
    require: requireList && requireList.length > 0 ? requireList : undefined,
    resource: resource && resource.length > 0 ? resource : undefined,
    connect: connect && connect.length > 0 ? connect : undefined,
    noFrames: typeof raw.noFrames === 'boolean' ? raw.noFrames : fallback.noFrames,
    icon: typeof raw.icon === 'string' ? raw.icon : fallback.icon,
    homepage: typeof raw.homepage === 'string' ? raw.homepage : fallback.homepage
  };
}

/** 校验备份 JSON 条目：缺失字段补默认值，类型非法或缺少 code 的条目跳过并计数。 */
export const normalizeBackupScripts = (entries: unknown): NormalizedBackupScripts => {
  if (!Array.isArray(entries)) return { scripts: [], skipped: 0 };
  const scripts: UserScript[] = [];
  let skipped = 0;
  for (const raw of entries) {
    const script = normalizeBackupScript(raw);
    if (script) scripts.push(script);
    else skipped += 1;
  }
  return { scripts, skipped };
};

export const exportScriptFile = (script: UserScript) => {
  try {
    const blob = new Blob([script.code], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${script.name.replace(/\s+/g, '_').replace(/[<>:"/\\|?*]/g, '')}.user.js`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  } catch (error) {
    console.error('[ScriptService] Failed to export script:', error);
    throw new Error('Failed to export script');
  }
};

export const exportBackup = async () => {
  try {
    const scripts = await getScripts();
    const backupData = {
      timestamp: Date.now(),
      version: '1.0',
      scripts: scripts
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EdgeGenius_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  } catch (error) {
    console.error('[ScriptService] Failed to export backup:', error);
    throw new Error('Failed to export backup');
  }
};

export const importScripts = async (file: File): Promise<number> => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file provided'));
      return;
    }
    
    if (file.size > MAX_SCRIPT_SIZE * 10) {
      reject(new Error('File too large'));
      return;
    }
    
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const content = e.target?.result as string;
        if (!content || typeof content !== 'string') {
          reject(new Error('Invalid file content'));
          return;
        }
        
        let count = 0;

        if (file.name.endsWith('.json')) {
          const data = JSON.parse(content);
          const entries = Array.isArray(data)
            ? data
            : isPlainObject(data) && Array.isArray(data.scripts)
              ? data.scripts
              : [];
          const { scripts: importedScripts, skipped } = normalizeBackupScripts(entries);
          if (skipped > 0) {
            console.warn(`[ScriptService] Skipped ${skipped} invalid backup entries`);
          }

          if (importedScripts.length > 0) {
            const existing = await getScripts();
            const merged: UserScript[] = existing.map((item) => ({
              ...item,
              history: item.history ? [...item.history] : []
            }));
            const now = Date.now();

            for (const entry of importedScripts) {
              const script: UserScript = { ...entry, updatedAt: now };
              const index = merged.findIndex((item) => item.id === script.id);
              if (index >= 0) {
                const oldScript = merged[index];
                if (oldScript.code !== script.code) {
                  const historyEntry: ScriptVersion = {
                    timestamp: oldScript.updatedAt || now,
                    code: oldScript.code,
                    version: oldScript.version
                  };
                  script.history = trimHistoryToBudget([historyEntry, ...(oldScript.history || [])]);
                } else {
                  script.history = trimHistoryToBudget(oldScript.history || []);
                }
                merged[index] = script;
              } else {
                script.history = [];
                merged.push(script);
              }
            }

            if (merged.length > MAX_SCRIPT_COUNT) {
              throw new Error(`Too many scripts (max ${MAX_SCRIPT_COUNT})`);
            }
            if (estimateUserScriptsBytes(merged) > getStorageQuotaBytes()) {
              throw new Error('storageQuotaExceeded');
            }

            try {
              await chromeStorageSet({ user_scripts: merged });
            } catch (error) {
              console.error('[ScriptService] Failed to import scripts:', error);
              throw new Error('Failed to save script');
            }

            count = importedScripts.length;
            autoSyncAllScriptsToGitHub().catch(err => {
              console.warn('[ScriptService] Auto sync all scripts to GitHub failed:', err);
            });
          }
        } else {
          const script = createScriptFromCode(content);
          await saveScript(script);
          count = 1;
        }
        resolve(count);
      } catch (err) {
        console.error('[ScriptService] Import failed:', err);
        reject(err instanceof Error ? err : new Error('Import failed'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
};

const autoSyncAllScriptsToGitHub = async (): Promise<void> => {
  try {
    const autoSyncEnabled = await getAutoSyncToGitHub();
    if (!autoSyncEnabled || !autoSyncHandler) {
      return;
    }
    await autoSyncHandler();
  } catch (error) {
    console.warn('[ScriptService] Auto sync all scripts to GitHub failed:', error);
  }
};
