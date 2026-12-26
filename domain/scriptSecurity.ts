import { parseScriptMetadata } from './metadata';

export interface ScriptPermission {
  type: 'network' | 'storage' | 'dom' | 'cookies' | 'unsafe' | 'notification';
  level: 'safe' | 'warning' | 'danger';
  /** 英文技术摘要，用于日志/测试；界面展示请使用 descriptionKey */
  description: string;
  /** i18n key，由表现层翻译 */
  descriptionKey: string;
}

export interface SecurityWarning {
  key: 'securityDangerWarning' | 'securityPermissionWarning';
  /** i18n keys，由表现层翻译后拼接 */
  descriptions: string[];
}

const DANGEROUS_PATTERNS = [
  { pattern: /\beval\s*\(/i, type: 'unsafe' as const, description: 'Uses eval() to execute code dynamically', descriptionKey: 'securityEval' },
  { pattern: /\bnew\s+Function\s*\(/i, type: 'unsafe' as const, description: 'Uses the Function constructor to execute code dynamically', descriptionKey: 'securityNewFunction' },
  { pattern: /document\.cookie/i, type: 'cookies' as const, description: 'Reads or modifies cookies', descriptionKey: 'securityCookie' },
  { pattern: /localStorage|sessionStorage/i, type: 'storage' as const, description: 'Reads or writes local storage', descriptionKey: 'securityStorage' },
  { pattern: /XMLHttpRequest|fetch\s*\(/i, type: 'network' as const, description: 'Performs network requests', descriptionKey: 'securityNetwork' },
  { pattern: /GM_xmlhttpRequest/i, type: 'network' as const, description: 'Uses GM_xmlhttpRequest for cross-origin requests', descriptionKey: 'securityGmXhr' },
  { pattern: /document\.write/i, type: 'dom' as const, description: 'Uses document.write to modify the page', descriptionKey: 'securityDocumentWrite' },
  { pattern: /innerHTML\s*=/i, type: 'dom' as const, description: 'Assigns innerHTML, which may lead to XSS', descriptionKey: 'securityInnerHtml' },
  { pattern: /outerHTML\s*=/i, type: 'dom' as const, description: 'Assigns outerHTML, which may lead to XSS', descriptionKey: 'securityOuterHtml' },
  { pattern: /Notification/i, type: 'notification' as const, description: 'Requests notification permission', descriptionKey: 'securityNotification' },
  { pattern: /navigator\.geolocation/i, type: 'unsafe' as const, description: 'Accesses geolocation', descriptionKey: 'securityGeolocation' },
  { pattern: /navigator\.camera|navigator\.mediaDevices/i, type: 'unsafe' as const, description: 'Accesses camera or microphone', descriptionKey: 'securityMedia' },
  { pattern: /WebSocket/i, type: 'network' as const, description: 'Opens a WebSocket connection', descriptionKey: 'securityWebSocket' },
  { pattern: /window\.open/i, type: 'dom' as const, description: 'Opens a new window', descriptionKey: 'securityWindowOpen' },
  { pattern: /atob\s*\(|btoa\s*\(/i, type: 'dom' as const, description: 'Uses Base64 encoding or decoding', descriptionKey: 'securityBase64' },
];

/**
 * 扫描代码并把注释/字符串替换为空格（保留换行，便于定位），
 * 避免注释或字符串里的示例代码被误判为真实权限。
 */
function sanitizeCode(code: string, blankStrings: boolean): string {
  let output = '';
  let index = 0;
  const length = code.length;

  while (index < length) {
    const char = code[index];
    const next = code[index + 1];

    // 行注释
    if (char === '/' && next === '/') {
      while (index < length && code[index] !== '\n') {
        output += ' ';
        index++;
      }
      continue;
    }

    // 块注释
    if (char === '/' && next === '*') {
      output += '  ';
      index += 2;
      while (index < length && !(code[index] === '*' && code[index + 1] === '/')) {
        output += code[index] === '\n' ? '\n' : ' ';
        index++;
      }
      if (index < length) {
        output += '  ';
        index += 2;
      }
      continue;
    }

    // 字符串 / 模板字符串
    if (char === '"' || char === "'" || char === '`') {
      const quote = char;
      output += quote;
      index++;
      while (index < length) {
        const current = code[index];
        if (current === '\\') {
          output += blankStrings ? '  ' : code.slice(index, index + 2);
          index += 2;
          continue;
        }
        if (current === quote) {
          output += quote;
          index++;
          break;
        }
        if (current === '\n') {
          output += '\n';
          index++;
          if (quote !== '`') break;
          continue;
        }
        output += blankStrings ? ' ' : current;
        index++;
      }
      continue;
    }

    output += char;
    index++;
  }

  return output;
}

/** 去除注释，保留字符串内容（用于域名提取） */
export function stripComments(code: string): string {
  return sanitizeCode(code, false);
}

/** 去除注释与字符串内容（用于危险 API 检测） */
export function stripCommentsAndStrings(code: string): string {
  return sanitizeCode(code, true);
}

export function analyzeScriptPermissions(code: string): ScriptPermission[] {
  const permissions: ScriptPermission[] = [];
  const foundPatterns = new Set<string>();
  const scanned = stripCommentsAndStrings(code);

  for (const { pattern, type, description, descriptionKey } of DANGEROUS_PATTERNS) {
    if (pattern.test(scanned)) {
      const key = `${type}-${descriptionKey}`;
      if (!foundPatterns.has(key)) {
        foundPatterns.add(key);
        let level: ScriptPermission['level'] = 'safe';
        
        if (type === 'unsafe' || description.includes('eval') || description.includes('XSS')) {
          level = 'danger';
        } else if (type === 'network' || type === 'cookies' || description.includes('innerHTML')) {
          level = 'warning';
        }
        
        permissions.push({ type, level, description, descriptionKey });
      }
    }
  }

  return permissions;
}

export function getSecurityWarning(permissions: ScriptPermission[]): SecurityWarning | null {
  const dangerPerms = permissions.filter(p => p.level === 'danger');
  const warningPerms = permissions.filter(p => p.level === 'warning');

  if (dangerPerms.length > 0) {
    return { key: 'securityDangerWarning', descriptions: dangerPerms.map(p => p.descriptionKey) };
  }

  if (warningPerms.length > 0) {
    return { key: 'securityPermissionWarning', descriptions: warningPerms.map(p => p.descriptionKey) };
  }

  return null;
}

export interface DomainExtractionOptions {
  /** 白名单域名（通常来自 @namespace），不会计入外部域名 */
  allowlist?: string[];
}

export function extractExternalDomains(code: string, options: DomainExtractionOptions = {}): string[] {
  const domains: Set<string> = new Set();
  const allowlist = new Set(
    (options.allowlist || [])
      .map(domain => domain.trim().toLowerCase())
      .filter(Boolean)
  );

  const scanned = stripComments(code);
  const urlPattern = /https?:\/\/([a-zA-Z0-9][-a-zA-Z0-9]*(\.[a-zA-Z0-9][-a-zA-Z0-9]*)+)/gi;
  let match;
  while ((match = urlPattern.exec(scanned)) !== null) {
    if (!allowlist.has(match[1].toLowerCase())) {
      domains.add(match[1]);
    }
  }

  return Array.from(domains);
}

function getNamespaceHost(code: string): string | null {
  const namespace = parseScriptMetadata(code).namespace;
  if (!namespace) return null;
  try {
    return new URL(namespace).hostname || null;
  } catch {
    return null;
  }
}

export function generateSecurityReport(code: string): {
  permissions: ScriptPermission[];
  warning: SecurityWarning | null;
  externalDomains: string[];
  riskLevel: 'low' | 'medium' | 'high';
} {
  const permissions = analyzeScriptPermissions(code);
  const warning = getSecurityWarning(permissions);
  const namespaceHost = getNamespaceHost(code);
  const externalDomains = extractExternalDomains(code, {
    allowlist: namespaceHost ? [namespaceHost] : []
  });

  let riskLevel: 'low' | 'medium' | 'high' = 'low';
  if (permissions.some(p => p.level === 'danger')) {
    riskLevel = 'high';
  } else if (permissions.some(p => p.level === 'warning')) {
    riskLevel = 'medium';
  }

  return {
    permissions,
    warning,
    externalDomains,
    riskLevel
  };
}
