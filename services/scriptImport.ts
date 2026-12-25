import { UserScript, GitHubContent } from '../types';
import { validateScriptCode, generateUniqueId } from '../utils/helpers';
import { parseScriptMetadata, hasValidMetadata, normalizeRunAt } from '../domain/metadata';
import { fromBase64, getFileContent } from './githubRepo';
import { APP_CONFIG } from '../config/appConfig';

const MAX_SCRIPT_SIZE = APP_CONFIG.SCRIPT.MAX_SIZE;
const VALID_SCRIPT_EXTENSIONS: readonly string[] = APP_CONFIG.SCRIPT.VALID_EXTENSIONS;

export const validateScriptFormat = (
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
  skipAutoSync: boolean = false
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

  const scripts = await (await import('./scriptService')).getScripts();
  
  const existingScript = scripts.find(s => s.name === metadata.name);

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

  await (await import('./scriptService')).saveScript(script, skipAutoSync);

  return script;
};

export const decodeGitHubContent = (content: string, encoding?: string): string => {
  if (!content) {
    return '';
  }

  if (encoding === 'base64') {
    try {
      return fromBase64(content.replace(/\s+/g, ''));
    } catch (error) {
      console.error('[ScriptImport] Failed to decode base64 content:', error);
      return '';
    }
  }

  return content;
};

export const importScriptsFromGitHub = async (
  contents: GitHubContent[]
): Promise<{ imported: number; skipped: number; errors: string[] }> => {
  const result = {
    imported: 0,
    skipped: 0,
    errors: [] as string[]
  };

  const scriptFiles = contents.filter(content => {
    if (content.type !== 'file') {
      return false;
    }

    const extension = content.name.toLowerCase().substring(content.name.lastIndexOf('.'));
    return VALID_SCRIPT_EXTENSIONS.includes(extension);
  });

  for (const file of scriptFiles) {
    try {
      let code: string;

      if (file.content && file.encoding) {
        code = decodeGitHubContent(file.content, file.encoding);
      } else {
        const fetched = await getFileContent(file.path);
        if (!fetched) {
          result.skipped++;
          result.errors.push(`${file.name}: scriptErrDownloadFailed`);
          continue;
        }
        code = fetched;
      }

      if (!code) {
        result.skipped++;
        result.errors.push(`${file.name}: scriptErrEmptyFile`);
        continue;
      }

      const validation = validateScriptFormat(code, file.name);
      if (!validation.valid) {
        result.skipped++;
        result.errors.push(`${file.name}: ${validation.error}`);
        continue;
      }

      await importScriptToLocal(code, file.name, true);
      result.imported++;
    } catch (error) {
      result.skipped++;
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push(`${file.name}: ${errorMessage}`);
    }
  }

  return result;
};

export const isScriptFile = (filename: string): boolean => {
  const extension = filename.toLowerCase().substring(filename.lastIndexOf('.'));
  return VALID_SCRIPT_EXTENSIONS.includes(extension);
};
