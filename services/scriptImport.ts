import { UserScript } from '../types';
import { validateScriptCode, generateUniqueId } from '../utils/helpers';
import { parseScriptMetadata, hasValidMetadata, normalizeRunAt } from '../domain/metadata';
import { getScripts, saveScript } from './scriptService';
import { APP_CONFIG } from '../config/appConfig';

const MAX_SCRIPT_SIZE = APP_CONFIG.SCRIPT.MAX_SIZE;
const VALID_SCRIPT_EXTENSIONS: readonly string[] = APP_CONFIG.SCRIPT.VALID_EXTENSIONS;

const validateScriptFormat = (
  code: string,
  filename?: string
): { valid: boolean; error?: string } => {
  if (!code || typeof code !== 'string') {
    return { valid: false, error: 'scriptErrEmpty' };
  }

  if (code.length > MAX_SCRIPT_SIZE) {
    return { valid: false, error: 'scriptErrTooLarge' };
  }

  if (!hasValidMetadata(code)) {
    return { valid: false, error: 'scriptErrMetadata' };
  }

  if (filename) {
    const extension = filename.toLowerCase().substring(filename.lastIndexOf('.'));
    if (!VALID_SCRIPT_EXTENSIONS.includes(extension)) {
      return { valid: false, error: 'scriptErrExtension' };
    }
  }

  const codeValidation = validateScriptCode(code, MAX_SCRIPT_SIZE);
  if (!codeValidation.valid) {
    return { valid: false, error: 'scriptErrInvalidCode' };
  }

  return { valid: true };
};

export const importScriptToLocal = async (
  code: string,
  filename?: string,
  skipAutoSync: boolean = false,
  targetScriptId?: string
): Promise<UserScript> => {
  if (!code || typeof code !== 'string') {
    throw new Error('scriptErrEmpty');
  }

  const validation = validateScriptFormat(code, filename);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const metadata = parseScriptMetadata(code);
  const hasHeader = hasValidMetadata(code);

  const scripts = await getScripts();

  // 同名多条本地脚本时：优先更新调用方指定的脚本，其次匹配内容一致的一条，最后才取第一条同名脚本
  const existingScript =
    (targetScriptId ? scripts.find(s => s.id === targetScriptId) : undefined) ||
    scripts.find(s => s.name === metadata.name && s.code === code) ||
    scripts.find(s => s.name === metadata.name);

  // 有合法 UserScript 头时所有指令字段严格取解析结果（空数组即空），
  // 只有无头遗留脚本才回退到已存储字段，避免删除指令后旧值继续生效。
  const match = hasHeader ? metadata.match : (existingScript?.match || ['*://*/*']);
  const exclude = hasHeader ? metadata.exclude : (existingScript?.exclude || []);
  const include = hasHeader ? metadata.include : existingScript?.include;
  const excludeMatch = hasHeader ? metadata.excludeMatch : existingScript?.excludeMatch;
  const grant = hasHeader ? metadata.grant : existingScript?.grant;
  const requireList = hasHeader ? metadata.require : existingScript?.require;
  const resource = hasHeader ? metadata.resource : existingScript?.resource;
  const connect = hasHeader ? metadata.connect : existingScript?.connect;
  const noFrames = hasHeader ? Boolean(metadata.noFrames) : Boolean(existingScript?.noFrames);
  const runAt = hasHeader ? normalizeRunAt(metadata.runAt) : normalizeRunAt(existingScript?.runAt);
  const namespace = hasHeader ? metadata.namespace : existingScript?.namespace;
  const description = hasHeader ? (metadata.description || '') : (existingScript?.description || '');
  const version = hasHeader ? (metadata.version || '0.1') : (existingScript?.version || '0.1');
  const icon = hasHeader ? metadata.icon : existingScript?.icon;
  const homepage = hasHeader ? metadata.homepage : existingScript?.homepage;

  const script: UserScript = {
    id: existingScript?.id || generateUniqueId(),
    name: metadata.name || 'Untitled script',
    description,
    version,
    match,
    exclude,
    code: code,
    enabled: existingScript?.enabled ?? true,
    runAt,
    updatedAt: Date.now(),
    history: existingScript?.history || [],
    namespace,
    include,
    excludeMatch,
    grant,
    require: requireList,
    resource,
    connect,
    noFrames,
    icon,
    homepage
  };

  await saveScript(script, skipAutoSync);

  return script;
};
