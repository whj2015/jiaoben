import { ScriptMetadata } from '../types';
import { escapeHtml } from '../utils/helpers';

const META_BLOCK_REGEX = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/;
const DIRECTIVE_REGEX = /^\s*\/\/\s*@([^\s]+)\s*(.*)$/;
const LOCALIZED_KEY_REGEX = /^(name|description):([a-zA-Z]{2}(?:[-_][a-zA-Z]{2})?)$/i;
const DEFAULT_SCRIPT_NAME = '无标题脚本';

export interface MetadataParseOptions {
  preferredLanguage?: string;
}

const pickLocalized = (
  map: Record<string, string>,
  preferredLanguage?: string
): string => {
  if (preferredLanguage) {
    const normalized = preferredLanguage.replace('_', '-').toLowerCase();
    const directKey = Object.keys(map).find((key) => key.replace('_', '-').toLowerCase() === normalized);
    if (directKey) return map[directKey];
    const shortKey = Object.keys(map).find(
      (key) => key.replace('_', '-').toLowerCase().split('-')[0] === normalized.split('-')[0]
    );
    if (shortKey) return map[shortKey];
  }

  const zhKey = Object.keys(map).find((key) => key.replace('_', '-').toLowerCase().startsWith('zh'));
  if (zhKey) return map[zhKey];

  const firstKey = Object.keys(map)[0];
  return firstKey ? map[firstKey] : '';
};

const hasValue = (value: string): boolean => value.trim().length > 0;

export const parseScriptMetadata = (
  code: string,
  options: MetadataParseOptions = {}
): ScriptMetadata => {
  const metadata: ScriptMetadata = {
    name: DEFAULT_SCRIPT_NAME,
    match: [],
    exclude: [],
    include: [],
    excludeMatch: [],
    grant: [],
    require: [],
    resource: [],
    connect: []
  };

  if (!code || typeof code !== 'string') {
    return metadata;
  }

  const block = code.match(META_BLOCK_REGEX);
  if (!block) {
    return metadata;
  }

  const localizedNames: Record<string, string> = {};
  const localizedDescriptions: Record<string, string> = {};
  let rawName = '';
  let rawDescription = '';

  for (const line of block[1].split(/\r?\n/)) {
    const directive = line.match(DIRECTIVE_REGEX);
    if (!directive) continue;

    const key = directive[1].trim();
    const lowerKey = key.toLowerCase();
    const value = directive[2].trim();

    const localized = key.match(LOCALIZED_KEY_REGEX);
    if (localized) {
      if (!hasValue(value)) continue;
      if (localized[1].toLowerCase() === 'name') {
        localizedNames[localized[2]] = value;
      } else {
        localizedDescriptions[localized[2]] = value;
      }
      continue;
    }

    if (!hasValue(value) && lowerKey !== 'noframes') continue;

    switch (lowerKey) {
      case 'name':
        rawName = value;
        break;
      case 'namespace':
        metadata.namespace = value;
        break;
      case 'version':
        metadata.version = escapeHtml(value);
        break;
      case 'description':
        rawDescription = value;
        break;
      case 'author':
        metadata.author = value;
        break;
      case 'match':
        metadata.match.push(value);
        break;
      case 'include':
        metadata.include.push(value);
        break;
      case 'exclude':
        metadata.exclude.push(value);
        break;
      case 'exclude-match':
        metadata.excludeMatch.push(value);
        break;
      case 'grant':
        metadata.grant.push(value);
        break;
      case 'require':
        metadata.require.push(value);
        break;
      case 'resource': {
        const parts = value.split(/\s+/);
        const resourceName = parts.shift() || '';
        const resourceUrl = parts.join(' ');
        if (resourceName && resourceUrl) {
          metadata.resource.push({ name: resourceName, url: resourceUrl });
        }
        break;
      }
      case 'connect':
        metadata.connect.push(value);
        break;
      case 'run-at':
        metadata.runAt = value.toLowerCase();
        break;
      case 'noframes':
        metadata.noFrames = true;
        break;
      case 'icon':
        metadata.icon = value;
        break;
      case 'icon64':
        metadata.icon64 = value;
        break;
      case 'homepage':
      case 'homepageurl':
        metadata.homepage = value;
        break;
      case 'supporturl':
        metadata.supportURL = value;
        break;
      case 'updateurl':
        metadata.updateURL = value;
        break;
      case 'downloadurl':
        metadata.downloadURL = value;
        break;
      case 'license':
        metadata.license = value;
        break;
      default:
        break;
    }
  }

  if (Object.keys(localizedNames).length > 0) {
    metadata.localizedNames = localizedNames;
  }
  if (Object.keys(localizedDescriptions).length > 0) {
    metadata.localizedDescriptions = localizedDescriptions;
  }

  const localizedName = pickLocalized(localizedNames, options.preferredLanguage);
  metadata.name = escapeHtml(localizedName || rawName) || DEFAULT_SCRIPT_NAME;

  const localizedDescription = pickLocalized(localizedDescriptions, options.preferredLanguage);
  const description = localizedDescription || rawDescription;
  if (description) {
    metadata.description = escapeHtml(description);
  }

  return metadata;
};

/**
 * 将 Tampermonkey 的 @run-at 归一化为 MV3 userScripts 支持的三个时机。
 * document-body / context-menu 没有等价时机，按最接近的语义降级。
 */
export const normalizeRunAt = (
  runAt?: string
): 'document-start' | 'document-end' | 'document-idle' => {
  switch ((runAt || '').trim().toLowerCase()) {
    case 'document-start':
    case 'document-start-early':
    case 'start':
      return 'document-start';
    case 'document-body':
    case 'document-end':
    case 'end':
      return 'document-end';
    case 'document-idle':
    case 'idle':
    case 'context-menu':
    case 'default':
      return 'document-idle';
    default:
      return 'document-idle';
  }
};

export const hasValidMetadata = (code: string): boolean => {
  return META_BLOCK_REGEX.test(code);
};

export const extractScriptName = (code: string): string => {
  const metadata = parseScriptMetadata(code);
  return metadata.name || DEFAULT_SCRIPT_NAME;
};
