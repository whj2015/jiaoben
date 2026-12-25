import { UserScript, GitHubContent } from '../types';
import { validateScriptCode, generateUniqueId } from '../utils/helpers';
import { parseScriptMetadata, hasValidMetadata, normalizeRunAt } from '../utils/metadata';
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

  const scripts = await (await import('./scriptService')).getScripts();
  
  const existingScript = scripts.find(s => s.name === metadata.name);

  // @include 存在时不回退到 *://*/*，否则只声明 @include 的脚本会变成全站运行
  const hasIncludeRules = metadata.include.length > 0;
  const match = metadata.match.length > 0
    ? metadata.match
    : (hasIncludeRules ? [] : existingScript?.match || ['*://*/*']);
  
  const script: UserScript = {
    id: existingScript?.id || generateUniqueId(),
    name: metadata.name || 'Untitled script',
    description: metadata.description || existingScript?.description || '',
    version: metadata.version || existingScript?.version || '0.1',
    match,
    exclude: metadata.exclude.length > 0 ? metadata.exclude : existingScript?.exclude || [],
    code: code,
    enabled: existingScript?.enabled ?? true,
    runAt: metadata.runAt ? normalizeRunAt(metadata.runAt) : existingScript?.runAt || 'document-idle',
    updatedAt: Date.now(),
    history: existingScript?.history || [],
    namespace: metadata.namespace || existingScript?.namespace,
    include: metadata.include.length > 0 ? metadata.include : existingScript?.include,
    excludeMatch: metadata.excludeMatch.length > 0 ? metadata.excludeMatch : existingScript?.excludeMatch,
    grant: metadata.grant.length > 0 ? metadata.grant : existingScript?.grant,
    require: metadata.require.length > 0 ? metadata.require : existingScript?.require,
    resource: metadata.resource.length > 0 ? metadata.resource : existingScript?.resource,
    connect: metadata.connect.length > 0 ? metadata.connect : existingScript?.connect,
    noFrames: metadata.noFrames || existingScript?.noFrames || false,
    icon: metadata.icon || existingScript?.icon,
    homepage: metadata.homepage || existingScript?.homepage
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
