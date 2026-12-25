/**
 * GM_xmlhttpRequest 的可信调用链凭据管理。
 *
 * 调用链：background 生成「脚本实例 token」→ 把它写进该脚本的包装代码
 * （USER_SCRIPT world 页面不可读）→ 包装层每次请求附带一次性 nonce →
 * content.ts 转发 → background 校验 token + nonce + 脚本匹配 + @grant + @connect。
 */

export interface GmTokenRecord {
  scriptId: string;
  token: string;
  createdAt: number;
  /** 仅 executeScript 回退注入时使用：把凭据绑定到具体标签页 */
  tabId?: number;
  expiresAt?: number;
}

export const GM_TOKEN_PATTERN = /^[a-f0-9]{32,128}$/i;
export const GM_NONCE_PATTERN = /^[a-f0-9]{16,128}$/i;

const DEFAULT_NONCE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_NONCES = 5000;
const DEFAULT_MAX_TOKENS_PER_SCRIPT = 16;

export const generateGmToken = (): string => {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let token = '';
  for (const byte of bytes) {
    token += byte.toString(16).padStart(2, '0');
  }
  return token;
};

export const isValidGmToken = (value: unknown): value is string =>
  typeof value === 'string' && GM_TOKEN_PATTERN.test(value);

export const isValidGmNonce = (value: unknown): value is string =>
  typeof value === 'string' && GM_NONCE_PATTERN.test(value);

export const constantTimeEqual = (left: string, right: string): boolean => {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (left.length === 0 || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
};

export interface RegisterTokenOptions {
  tabId?: number;
  ttlMs?: number;
}

export class GmRequestGuard {
  private tokens = new Map<string, GmTokenRecord[]>();
  private usedNonces = new Map<string, number>();

  constructor(
    private readonly nonceTtlMs: number = DEFAULT_NONCE_TTL_MS,
    private readonly maxNonces: number = DEFAULT_MAX_NONCES,
    private readonly maxTokensPerScript: number = DEFAULT_MAX_TOKENS_PER_SCRIPT
  ) {}

  registerToken(scriptId: string, token: string, options: RegisterTokenOptions = {}): GmTokenRecord {
    const now = Date.now();
    const record: GmTokenRecord = {
      scriptId,
      token,
      createdAt: now,
      ...(options.tabId !== undefined ? { tabId: options.tabId } : {}),
      ...(options.ttlMs ? { expiresAt: now + options.ttlMs } : {})
    };

    const existing = this.tokens.get(scriptId) || [];
    const kept = existing
      .filter((item) => !item.expiresAt || item.expiresAt > now)
      .filter((item) => item.token !== token);
    kept.push(record);

    while (kept.length > this.maxTokensPerScript) {
      kept.shift();
    }

    this.tokens.set(scriptId, kept);
    return record;
  }

  hasToken(scriptId: string): boolean {
    const existing = this.tokens.get(scriptId);
    return Boolean(existing && existing.length > 0);
  }

  /** 取脚本实例级（未绑定标签页、未过期）的 token */
  getInstanceToken(scriptId: string, now: number = Date.now()): string | null {
    const records = this.tokens.get(scriptId);
    if (!records) return null;
    const record = records.find((item) => item.tabId === undefined && (!item.expiresAt || item.expiresAt > now));
    return record ? record.token : null;
  }

  verify(scriptId: string, token: string, tabId?: number, now: number = Date.now()): boolean {
    const records = this.tokens.get(scriptId);
    if (!records || records.length === 0) return false;

    for (const record of records) {
      if (record.expiresAt && record.expiresAt <= now) continue;
      if (record.tabId !== undefined && record.tabId !== tabId) continue;
      if (constantTimeEqual(record.token, token)) return true;
    }
    return false;
  }

  /**
   * 一次性 nonce：同一脚本同一 nonce 只能通过一次，防重放。
   */
  consumeNonce(scriptId: string, nonce: string, now: number = Date.now()): boolean {
    this.pruneNonces(now);
    const key = `${scriptId}:${nonce}`;
    if (this.usedNonces.has(key)) return false;
    this.usedNonces.set(key, now + this.nonceTtlMs);

    if (this.usedNonces.size > this.maxNonces) {
      this.pruneNonces(now, true);
    }
    return true;
  }

  private pruneNonces(now: number, aggressive: boolean = false): void {
    for (const [key, expiresAt] of this.usedNonces) {
      if (expiresAt <= now) {
        this.usedNonces.delete(key);
      }
    }
    if (!aggressive) return;
    while (this.usedNonces.size > this.maxNonces) {
      const oldestKey = this.usedNonces.keys().next().value;
      if (oldestKey === undefined) break;
      this.usedNonces.delete(oldestKey);
    }
  }

  pruneTokens(now: number = Date.now()): void {
    for (const [scriptId, records] of this.tokens) {
      const alive = records.filter((record) => !record.expiresAt || record.expiresAt > now);
      if (alive.length === 0) {
        this.tokens.delete(scriptId);
      } else if (alive.length !== records.length) {
        this.tokens.set(scriptId, alive);
      }
    }
  }

  clearScript(scriptId: string): void {
    this.tokens.delete(scriptId);
  }

  serialize(): Record<string, GmTokenRecord[]> {
    const result: Record<string, GmTokenRecord[]> = {};
    for (const [scriptId, records] of this.tokens) {
      result[scriptId] = records;
    }
    return result;
  }

  restore(data: Record<string, GmTokenRecord[]> | null | undefined, now: number = Date.now()): void {
    if (!data || typeof data !== 'object') return;
    for (const [scriptId, records] of Object.entries(data)) {
      if (!Array.isArray(records)) continue;
      const alive = records.filter((record) =>
        record
        && typeof record.token === 'string'
        && isValidGmToken(record.token)
        && (!record.expiresAt || record.expiresAt > now)
      );
      if (alive.length > 0) {
        this.tokens.set(scriptId, alive);
      }
    }
  }

  reset(): void {
    this.tokens.clear();
    this.usedNonces.clear();
  }
}
