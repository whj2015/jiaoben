import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import { interpolate, translateError, translateGitHubError, translateMessage, translations } from '../utils/i18n';
import { AppError, ErrorCodes } from '../utils/errors';
import { Language } from '../types';

const LANGUAGES = [Language.EN, Language.ZH_CN, Language.JA, Language.ES];
const BASE_LANGUAGE = Language.EN;
const BASE_KEYS = Object.keys(translations[BASE_LANGUAGE]).sort();

const collectPlaceholders = (value: string): string[] =>
  Array.from(value.matchAll(/(?<!\{){\s*([a-zA-Z0-9_]+)\s*}(?!})/g))
    .map(match => match[1])
    .sort();

/** 服务层以字符串常量形式引用的 key（不经过 t()，无法被 extractUsedKeys 捕获） */
const SERVICE_KEYS = [
  'aiGeneratingProgress', 'aiGenerateComplete', 'aiGenerateFailed',
  'aiGenerateCancelled', 'aiGenerateTimeout', 'aiUserCancelled',
  'scriptErrEmpty', 'scriptErrTooLarge', 'scriptErrMetadata',
  'scriptErrExtension', 'scriptErrInvalidCode', 'scriptErrDownloadFailed', 'scriptErrEmptyFile',
  'securityDangerWarning', 'securityPermissionWarning',
  'securityEval', 'securityNewFunction', 'securityCookie', 'securityStorage',
  'securityNetwork', 'securityGmXhr', 'securityDocumentWrite', 'securityInnerHtml',
  'securityOuterHtml', 'securityNotification', 'securityGeolocation', 'securityMedia',
  'securityWebSocket', 'securityWindowOpen', 'securityBase64'
];

const collectSourceFiles = (dir: string, files: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      collectSourceFiles(fullPath, files);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(fullPath);
    }
  }
  return files;
};

const extractUsedKeys = (): string[] => {
  const root = process.cwd();
  const targets = [
    path.join(root, 'App.tsx'),
    path.join(root, 'components'),
    path.join(root, 'utils')
  ];
  const usedKeys = new Set<string>();

  for (const target of targets) {
    const files = statSync(target).isDirectory() ? collectSourceFiles(target) : [target];
    for (const file of files) {
      if (file.endsWith(`${path.sep}i18n.tsx`)) continue;
      const source = readFileSync(file, 'utf-8');
      for (const match of source.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) {
        usedKeys.add(match[1]);
      }
      for (const match of source.matchAll(/\bt\(\s*"([A-Za-z0-9_]+)"/g)) {
        usedKeys.add(match[1]);
      }
    }
  }

  return Array.from(usedKeys).sort();
};

describe('i18n translations', () => {
  it('应该为所有语言提供完全一致的 key 集合', () => {
    for (const language of LANGUAGES) {
      expect(Object.keys(translations[language]).sort(), `language: ${language}`).toEqual(BASE_KEYS);
    }
  });

  it('所有语言的文案值都不为空', () => {
    for (const language of LANGUAGES) {
      const dictionary = translations[language] as Record<string, string>;
      const emptyKeys = BASE_KEYS.filter(key => !String(dictionary[key] ?? '').trim());
      expect(emptyKeys, `language: ${language}`).toEqual([]);
    }
  });

  it('占位符应与英文基准保持一致', () => {
    const base = translations[BASE_LANGUAGE] as Record<string, string>;
    for (const language of LANGUAGES) {
      if (language === BASE_LANGUAGE) continue;
      const dictionary = translations[language] as Record<string, string>;
      for (const key of BASE_KEYS) {
        expect(collectPlaceholders(dictionary[key]), `${language} / ${key}`)
          .toEqual(collectPlaceholders(base[key]));
      }
    }
  });

  it('所有占位符统一使用 {{}}，带全参替换后不残留花括号', () => {
    for (const language of LANGUAGES) {
      const dictionary = translations[language] as Record<string, string>;
      for (const key of BASE_KEYS) {
        const value = String(dictionary[key] ?? '');
        expect(value, `${language} / ${key} uses legacy placeholder`)
          .not.toMatch(/(?<!\{)\{\s*[a-zA-Z0-9_]+\s*\}(?!\})/);
        const placeholders = collectPlaceholders(value);
        if (placeholders.length === 0) continue;
        const params = Object.fromEntries(placeholders.map((name) => [name, 'X']));
        const rendered = interpolate(value, params);
        expect(rendered, `${language} / ${key} has residual braces`).not.toMatch(/[{}]/);
      }
    }
  });

  it('interpolate 会替换同一 key 的所有出现位置', () => {
    expect(interpolate('{{a}} and {{a}} / {{b}}', { a: 'X', b: 'Y' })).toBe('X and X / Y');
  });

  it('translateGitHubError 区分未登录、限流、网络与超时', () => {
    const t = (key: string) => key;
    expect(translateGitHubError(t, new AppError('x', ErrorCodes.AUTH_ERROR))).toBe('gitHubNotLoggedIn');
    expect(translateGitHubError(t, new AppError('x', ErrorCodes.RATE_LIMIT_ERROR))).toBe('gitHubRateLimited');
    expect(translateGitHubError(t, new AppError('x', ErrorCodes.NETWORK_ERROR))).toBe('gitHubNetworkError');
    expect(translateGitHubError(t, new AppError('x', ErrorCodes.TIMEOUT_ERROR))).toBe('gitHubRequestTimeout');
  });

  it('translateMessage 把服务层错误码与英文错误映射到 i18n key', () => {
    const t = (key: string) => key;
    expect(translateMessage(t, 'scriptErrEmpty')).toBe('scriptErrEmpty');
    expect(translateMessage(t, 'MISSING_API_KEY')).toBe('apiKeyMissing');
    expect(translateMessage(t, 'Failed to save script')).toBe('failedToSave');
    expect(translateMessage(t, 'Invalid requirement')).toBe('errInvalidRequirement');
    expect(translateMessage(t, 'Token is required')).toBe('errTokenRequired');
    expect(translateMessage(t, 'Too many scripts (max 500)')).toBe('errTooManyScripts');
    expect(translateMessage(t, 'some raw message')).toBe('some raw message');
  });

  it('translateError 按 AppError 错误码映射，普通错误回退到文本映射', () => {
    const t = (key: string) => key;
    expect(translateError(t, new AppError('x', ErrorCodes.STORAGE_ERROR))).toBe('errStorage');
    expect(translateError(t, new AppError('x', ErrorCodes.ENCRYPTION_ERROR))).toBe('errEncryptionFailed');
    expect(translateError(t, new AppError('x', ErrorCodes.AI_API_ERROR))).toBe('errAiApi');
    expect(translateError(t, new Error('Token is required'))).toBe('errTokenRequired');
    expect(translateError(t, 'Failed to read file')).toBe('errReadFile');
  });

  it('业务代码里通过 t() 引用的 key 必须全部存在', () => {
    const usedKeys = extractUsedKeys();
    expect(usedKeys.length).toBeGreaterThan(0);

    const missing = usedKeys.filter(key => !BASE_KEYS.includes(key));
    expect(missing).toEqual([]);
  });

  it('删除/加载/开关等提示必须使用独立 key', () => {
    const required = ['deletedNamed', 'deleteError', 'loadError', 'toggleError', 'syncAgain', 'backToEditor'];
    for (const key of required) {
      expect(BASE_KEYS).toContain(key);
    }
  });

  it('服务层以常量形式引用的 key 必须存在', () => {
    const missing = SERVICE_KEYS.filter(key => !BASE_KEYS.includes(key));
    expect(missing).toEqual([]);
  });

  it('禁止 t(key) || 中文兜底 这类永不生效的死代码', () => {
    const root = process.cwd();
    const targets = [path.join(root, 'App.tsx'), path.join(root, 'components'), path.join(root, 'utils')];
    const offenders: string[] = [];

    for (const target of targets) {
      const files = statSync(target).isDirectory() ? collectSourceFiles(target) : [target];
      for (const file of files) {
        if (file.endsWith(`${path.sep}i18n.tsx`)) continue;
        const source = readFileSync(file, 'utf-8');
        if (/\bt\(\s*['"][^'"]+['"]\s*\)\s*\|\|/.test(source)) {
          offenders.push(path.relative(root, file));
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('服务层不应直接输出中文文案（注释除外）', () => {
    const root = process.cwd();
    const serviceFiles = [
      'services/scriptImport.ts',
      'services/ai/task.ts',
      'services/backgroundAI.ts',
      'domain/scriptSecurity.ts'
    ];
    const offenders: string[] = [];

    for (const relative of serviceFiles) {
      const source = readFileSync(path.join(root, relative), 'utf-8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      if (/[\u4e00-\u9fa5]/.test(source)) {
        offenders.push(relative);
      }
    }

    expect(offenders).toEqual([]);
  });
});
