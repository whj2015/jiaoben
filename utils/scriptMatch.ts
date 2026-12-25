import { ScriptMetadata, ScriptResource } from '../types';
import { normalizeRunAt, parseScriptMetadata } from './metadata';

export interface MatchRuleSet {
  match: string[];
  include: string[];
  exclude: string[];
  excludeMatch: string[];
}

export interface CompatScriptSource {
  code: string;
  runAt?: string;
  match?: string[];
  exclude?: string[];
  include?: string[];
  excludeMatch?: string[];
  grant?: string[];
  require?: string[];
  resource?: ScriptResource[];
  connect?: string[];
  noFrames?: boolean;
}

export interface ScriptCompatConfig extends MatchRuleSet {
  grant: string[];
  require: string[];
  resources: ScriptResource[];
  connect: string[];
  noFrames: boolean;
  runAt: 'document-start' | 'document-end' | 'document-idle';
  meta: ScriptMetadata;
}

const REGEX_ESCAPE = /[.*+?^${}()|[\]\\]/g;
const escapeRegExp = (value: string): string => value.replace(REGEX_ESCAPE, '\\$&');

const buildMatchPatternSource = (scheme: string, host: string, path: string): string => {
  const schemeSource = scheme === '*' ? 'https?' : escapeRegExp(scheme);
  let hostSource: string;
  if (host === '*') {
    hostSource = '[^/]+';
  } else if (host.startsWith('*.')) {
    hostSource = `(?:[^/]+\\.)?${escapeRegExp(host.slice(2))}`;
  } else {
    hostSource = escapeRegExp(host);
  }
  const pathSource = path.split('*').map(escapeRegExp).join('.*');
  return `^${schemeSource}://${hostSource}(?::\\d+)?${pathSource}$`;
};

/**
 * 把 @match / @include / @exclude / @exclude-match 的规则翻译成正则源码。
 * 支持 Chrome match pattern、Greasemonkey glob、以及 /regex/ 形式。
 */
export const ruleToRegExpSource = (rule: string): string | null => {
  if (!rule || typeof rule !== 'string') return null;
  const trimmed = rule.trim();
  if (!trimmed) return null;

  if (trimmed === '<all_urls>' || trimmed === '*') {
    return '^(?:https?|ftp|file):';
  }

  if (trimmed.startsWith('/')) {
    const lastSlash = trimmed.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = trimmed.slice(1, lastSlash);
      if (body) return body;
    }
  }

  const matchPattern = trimmed.match(/^(\*|https?|ftp|file):\/\/([^/]*)(\/.*)?$/i);
  if (matchPattern) {
    return buildMatchPatternSource(matchPattern[1].toLowerCase(), matchPattern[2], matchPattern[3] || '/*');
  }

  return `^${trimmed.split('*').map(escapeRegExp).join('.*')}$`;
};

export const matchesUrl = (url: string, rule: string): boolean => {
  if (!url) return false;
  const source = ruleToRegExpSource(rule);
  if (!source) return false;
  try {
    return new RegExp(source, 'i').test(url);
  } catch {
    return false;
  }
};

const matchesAnyRule = (url: string, rules: string[]): boolean =>
  rules.some((rule) => matchesUrl(url, rule));

/**
 * 完整判定脚本是否应在该 URL 上运行：
 * - 没有任何 @match/@include 时视为全站匹配（与低版本行为一致）
 * - @exclude / @exclude-match 优先于匹配
 */
export const scriptMatchesUrl = (url: string, rules: MatchRuleSet): boolean => {
  if (!url) return false;
  const includeRules = [...rules.match, ...rules.include];
  if (matchesAnyRule(url, [...rules.exclude, ...rules.excludeMatch])) {
    return false;
  }
  if (includeRules.length === 0) return true;
  return matchesAnyRule(url, includeRules);
};

const CHROME_MATCH_PATTERN = /^(\*|https?|ftp|file):\/\/([^/]*)(\/.*)?$/i;

/**
 * 把规则转换为 chrome.userScripts 可接受的 match pattern；不可转换时返回 null。
 */
export const toChromeMatchPattern = (rule: string): string | null => {
  if (!rule || typeof rule !== 'string') return null;
  const trimmed = rule.trim();
  if (!trimmed) return null;
  if (trimmed === '<all_urls>' || trimmed === '*') return '<all_urls>';
  if (trimmed === '*://*/*') return '*://*/*';
  if (trimmed.startsWith('/')) return null;

  const parsed = trimmed.match(CHROME_MATCH_PATTERN);
  if (!parsed) return null;

  const scheme = parsed[1].toLowerCase();
  const host = parsed[2];
  const path = parsed[3] || '/*';

  if (!path.startsWith('/')) return null;
  if (scheme === 'file' && host !== '') return null;

  if (host !== '*' && host !== '') {
    const hostBody = host.startsWith('*.') ? host.slice(2) : host;
    if (!/^[a-z0-9.-]+$/i.test(hostBody)) return null;
    if (hostBody.startsWith('.') || hostBody.endsWith('.')) return null;
  }

  return `${scheme}://${host}${path}`;
};

export interface RegistrationPatterns {
  matches: string[];
  excludeMatches: string[];
  usesBroadMatch: boolean;
}

/**
 * 计算 userScripts.register 使用的 match 规则。
 * @include 的 glob/正则无法表达为 match pattern 时，用 <all_urls> 兜底，
 * 由脚本包装层里的运行时守卫做精确过滤，避免整批注册失败。
 */
export const buildRegistrationPatterns = (rules: MatchRuleSet): RegistrationPatterns => {
  const includeRules = [...rules.match, ...rules.include];
  const patterns = new Set<string>();
  let needsBroadMatch = false;

  for (const rule of includeRules) {
    const pattern = toChromeMatchPattern(rule);
    if (pattern) {
      patterns.add(pattern);
    } else {
      needsBroadMatch = true;
    }
  }

  if (includeRules.length === 0) {
    // 与 scriptMatchesUrl 的「无规则即全站匹配」一致（含 file/ftp）
    patterns.add('<all_urls>');
    needsBroadMatch = false;
  } else if (patterns.has('<all_urls>')) {
    patterns.clear();
    patterns.add('<all_urls>');
    needsBroadMatch = false;
  } else if (needsBroadMatch) {
    patterns.add('<all_urls>');
  }

  const excludeMatches = [...rules.exclude, ...rules.excludeMatch]
    .map(toChromeMatchPattern)
    .filter((pattern): pattern is string => Boolean(pattern) && pattern !== '<all_urls>');

  return {
    matches: [...patterns],
    excludeMatches: [...new Set(excludeMatches)],
    usesBroadMatch: patterns.has('<all_urls>')
  };
};

/**
 * 生成注入包装层里使用的运行时 URL 守卫正则。
 */
export const getGuardPatternSources = (
  rules: MatchRuleSet
): { include: string[]; exclude: string[] } => {
  const toSources = (list: string[]): string[] =>
    [...new Set(list.map(ruleToRegExpSource).filter((source): source is string => Boolean(source)))];

  return {
    include: toSources([...rules.match, ...rules.include]),
    exclude: toSources([...rules.exclude, ...rules.excludeMatch])
  };
};

const normalizeList = (source?: string[]): string[] =>
  Array.isArray(source) ? source.filter((item) => typeof item === 'string' && item.trim().length > 0) : [];

/**
 * 合并「代码里的元数据」与「存储里的字段」。
 * 元数据始终优先（与 Tampermonkey 以代码为准的行为一致），
 * 旧版本存储的脚本没有新字段时自动从代码解析。
 */
export const resolveCompatConfig = (script: CompatScriptSource): ScriptCompatConfig => {
  const meta = parseScriptMetadata(script.code || '');

  const storedMatch = normalizeList(script.match);
  const storedInclude = normalizeList(script.include);

  const metaHasInclude = meta.include.length > 0;
  const match = meta.match.length > 0
    ? meta.match
    : (!metaHasInclude && storedMatch.length > 0 ? storedMatch : []);
  const include = metaHasInclude ? meta.include : storedInclude;

  const effectiveMatch = match.length === 0 && include.length === 0
    ? (storedMatch.length > 0 ? storedMatch : ['*://*/*'])
    : match;

  const exclude = meta.exclude.length > 0 ? meta.exclude : normalizeList(script.exclude);
  const excludeMatch = meta.excludeMatch.length > 0 ? meta.excludeMatch : normalizeList(script.excludeMatch);

  const grant = meta.grant.length > 0 ? meta.grant : normalizeList(script.grant);
  const requireList = meta.require.length > 0 ? meta.require : normalizeList(script.require);
  const resources = meta.resource.length > 0 ? meta.resource : (script.resource || []);
  const connect = meta.connect.length > 0 ? meta.connect : normalizeList(script.connect);
  const noFrames = Boolean(meta.noFrames || script.noFrames);

  return {
    match: effectiveMatch,
    include,
    exclude,
    excludeMatch,
    grant,
    require: requireList,
    resources,
    connect,
    noFrames,
    runAt: meta.runAt ? normalizeRunAt(meta.runAt) : normalizeRunAt(script.runAt),
    meta
  };
};

const GM_XHR_GRANTS = ['gm_xmlhttprequest', 'gm.xmlhttprequest'];

export const grantsGMXmlHttpRequest = (grant: string[]): boolean =>
  grant.some((item) => GM_XHR_GRANTS.includes(item.trim().toLowerCase()));

const normalizeConnectEntry = (entry: string): string => {
  let value = entry.trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^[a-z]+:\/\//, '');
  return value.split('/')[0].split(':')[0];
};

/**
 * 按 Tampermonkey 的 @connect 语义校验跨域目标：
 * - 未声明 @connect 时保持低版本行为（允许所有 http/https）
 * - 同源请求始终允许
 * - 支持 *、self、localhost、精确域名与 *.domain
 */
export const isConnectAllowed = (
  connect: string[],
  targetUrl: string,
  sourceUrl: string
): boolean => {
  if (connect.length === 0) return true;

  let target: URL;
  let source: URL;
  try {
    target = new URL(targetUrl);
    source = new URL(sourceUrl);
  } catch {
    return false;
  }

  if (target.origin === source.origin) return true;

  const host = target.hostname.toLowerCase();

  for (const rawEntry of connect) {
    const entry = normalizeConnectEntry(rawEntry);
    if (!entry) continue;
    if (entry === '*') return true;
    if (entry === 'self') {
      if (target.origin === source.origin) return true;
      continue;
    }
    if (entry.startsWith('*.')) {
      const base = entry.slice(2);
      if (host === base || host.endsWith(`.${base}`)) return true;
      continue;
    }
    if (host === entry) return true;
  }

  return false;
};
