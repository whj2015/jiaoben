/**
 * GM_xmlhttpRequest / GM_log 的可信调用链凭据管理。
 *
 * 调用链：background 生成「脚本实例 token」→ 把它写进该脚本的包装代码
 * （原生 userScripts 链路下页面读不到）→ 包装层用 token 计算一次性 nonce，
 * 消息里只传 scriptId + nonce，不传 token → background 用当前有效 token 验签后消费 nonce。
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
/** nonce = 随机段.签名段，签名段由 token + scriptId + 规范化参数哈希得出 */
export const GM_NONCE_PATTERN = /^[a-f0-9]{16,64}\.[a-f0-9]{64}$/i;

const DEFAULT_NONCE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_NONCES = 5000;
export const DEFAULT_TAB_TOKEN_TTL_MS = 10 * 60 * 1000;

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

/**
 * 自包含的同步 SHA-256（UTF-8 输入，小写 hex 输出）。
 * 该函数会被 toString() 注入包装层，不能引用任何外部变量。
 */
export function sha256Hex(input: string): string {
  var bytes: number[] = [];
  for (var i = 0; i < input.length; i += 1) {
    var code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      var next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        var cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
        i += 1;
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  var bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  var high = Math.floor(bitLen / 0x100000000);
  var low = bitLen >>> 0;
  bytes.push(
    (high >>> 24) & 0xff,
    (high >>> 16) & 0xff,
    (high >>> 8) & 0xff,
    high & 0xff,
    (low >>> 24) & 0xff,
    (low >>> 16) & 0xff,
    (low >>> 8) & 0xff,
    low & 0xff
  );

  var k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var h0 = 0x6a09e667;
  var h1 = 0xbb67ae85;
  var h2 = 0x3c6ef372;
  var h3 = 0xa54ff53a;
  var h4 = 0x510e527f;
  var h5 = 0x9b05688c;
  var h6 = 0x1f83d9ab;
  var h7 = 0x5be0cd19;
  var w: number[] = [];
  var rotr = function (value: number, bits: number): number {
    return (value >>> bits) | (value << (32 - bits));
  };
  for (var offset = 0; offset < bytes.length; offset += 64) {
    for (var wi = 0; wi < 16; wi += 1) {
      var idx = offset + wi * 4;
      w[wi] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
    }
    for (var wj = 16; wj < 64; wj += 1) {
      var s0 = rotr(w[wj - 15], 7) ^ rotr(w[wj - 15], 18) ^ (w[wj - 15] >>> 3);
      var s1 = rotr(w[wj - 2], 17) ^ rotr(w[wj - 2], 19) ^ (w[wj - 2] >>> 10);
      w[wj] = (w[wj - 16] + s0 + w[wj - 7] + s1) >>> 0;
    }
    var a = h0;
    var b = h1;
    var c = h2;
    var d = h3;
    var e = h4;
    var f = h5;
    var g = h6;
    var h = h7;
    for (var r = 0; r < 64; r += 1) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var ch = (e & f) ^ (~e & g);
      var temp1 = (h + S1 + ch + k[r] + w[r]) >>> 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  var toHex = function (value: number): string {
    var hex = (value >>> 0).toString(16);
    while (hex.length < 8) hex = '0' + hex;
    return hex;
  };
  return toHex(h0) + toHex(h1) + toHex(h2) + toHex(h3) + toHex(h4) + toHex(h5) + toHex(h6) + toHex(h7);
}

export interface GmRequestNonceParams {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  data?: string;
  binary?: boolean;
  timeout?: number;
}

export interface GmLogNonceParams {
  level?: string;
  message?: string;
  url?: string;
  scriptName?: string;
}

/** 与 content.ts / 包装层保持同一套头部清洗规则，确保 nonce 参数哈希一致。 */
export const sanitizeGmHeaders = (headers: unknown): Record<string, string> | undefined => {
  if (!headers || typeof headers !== 'object') return undefined;
  const result: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (count >= 100) break;
    if (typeof key !== 'string' || key.length === 0 || key.length > 256) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    result[key] = String(value).substring(0, 4096);
    count += 1;
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

export const canonicalizeGmParams = (params: GmRequestNonceParams): string => {
  const method = (params.method || 'GET').toUpperCase();
  const headers = params.headers
    ? Object.keys(params.headers).sort().map((key) => [key, params.headers![key]])
    : null;
  const data = params.data === undefined || params.data === null ? null : String(params.data);
  const binary = params.binary ? 1 : 0;
  const timeout = typeof params.timeout === 'number' && params.timeout > 0 ? params.timeout : 0;
  return JSON.stringify([method, params.url || '', headers, data, binary, timeout]);
};

export const canonicalizeGmLogParams = (params: GmLogNonceParams): string =>
  JSON.stringify([
    params.level || 'log',
    params.message || '',
    params.url || '',
    params.scriptName || ''
  ]);

export const canonicalizeGmAbortParams = (requestId: string): string => JSON.stringify([requestId || '']);

export const generateGmNonceRandom = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let random = '';
  for (const byte of bytes) {
    random += byte.toString(16).padStart(2, '0');
  }
  return random;
};

export const buildGmNonceFromCanonical = (
  token: string,
  scriptId: string,
  canonical: string,
  randomHex: string = generateGmNonceRandom()
): string => {
  const signature = sha256Hex(`${token}|${scriptId}|${canonical}|${randomHex}`);
  return `${randomHex}.${signature}`;
};

export const buildGmXhrNonce = (
  token: string,
  scriptId: string,
  params: GmRequestNonceParams,
  randomHex?: string
): string => buildGmNonceFromCanonical(token, scriptId, canonicalizeGmParams(params), randomHex);

export const buildGmLogNonce = (
  token: string,
  scriptId: string,
  params: GmLogNonceParams,
  randomHex?: string
): string => buildGmNonceFromCanonical(token, scriptId, canonicalizeGmLogParams(params), randomHex);

export const buildGmAbortNonce = (
  token: string,
  scriptId: string,
  requestId: string,
  randomHex?: string
): string => buildGmNonceFromCanonical(token, scriptId, canonicalizeGmAbortParams(requestId), randomHex);

export const verifyGmNonce = (
  token: string,
  scriptId: string,
  canonical: string,
  nonce: string
): boolean => {
  if (!isValidGmNonce(nonce)) return false;
  const separator = nonce.indexOf('.');
  const randomHex = nonce.slice(0, separator);
  const signature = nonce.slice(separator + 1);
  const expected = sha256Hex(`${token}|${scriptId}|${canonical}|${randomHex}`);
  return constantTimeEqual(signature.toLowerCase(), expected);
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
    _maxNonces: number = DEFAULT_MAX_NONCES
  ) {}

  private normalizeRecords(records: GmTokenRecord[], now: number): GmTokenRecord[] {
    const map = new Map<string, GmTokenRecord>();
    for (const record of records) {
      if (!record || !isValidGmToken(record.token)) continue;
      if (record.expiresAt && record.expiresAt <= now) continue;
      const key = record.tabId === undefined ? 'instance' : `tab:${record.tabId}`;
      const existing = map.get(key);
      if (!existing || (record.createdAt || 0) >= (existing.createdAt || 0)) {
        map.set(key, record);
      }
    }
    return Array.from(map.values());
  }

  registerToken(scriptId: string, token: string, options: RegisterTokenOptions = {}): GmTokenRecord {
    const now = Date.now();
    const existing = this.normalizeRecords(this.tokens.get(scriptId) || [], now);
    const ttlMs = options.tabId !== undefined
      ? (options.ttlMs ?? DEFAULT_TAB_TOKEN_TTL_MS)
      : options.ttlMs;
    const record: GmTokenRecord = {
      scriptId,
      token,
      createdAt: now,
      ...(options.tabId !== undefined ? { tabId: options.tabId } : {}),
      ...(ttlMs ? { expiresAt: now + ttlMs } : {})
    };

    const kept = options.tabId !== undefined
      ? existing.filter((item) => item.tabId !== options.tabId)
      : existing.filter((item) => item.tabId !== undefined);
    kept.push(record);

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

  /** 取指定 scriptId:tabId 的 tab token（覆盖复用） */
  getTabToken(scriptId: string, tabId: number, now: number = Date.now()): string | null {
    const records = this.tokens.get(scriptId);
    if (!records) return null;
    const record = records.find(
      (item) => item.tabId === tabId && (!item.expiresAt || item.expiresAt > now)
    );
    return record ? record.token : null;
  }

  /** 当前有效 token 列表：实例 token + 当前标签页绑定的 tab token */
  getValidTokens(scriptId: string, tabId?: number, now: number = Date.now()): string[] {
    const records = this.normalizeRecords(this.tokens.get(scriptId) || [], now);
    return records
      .filter((item) => item.tabId === undefined || (tabId !== undefined && item.tabId === tabId))
      .map((item) => item.token);
  }

  verify(scriptId: string, token: string, tabId?: number, now: number = Date.now()): boolean {
    const tokens = this.getValidTokens(scriptId, tabId, now);
    return tokens.some((candidate) => constantTimeEqual(candidate, token));
  }

  /**
   * 一次性 nonce：同一脚本同一 nonce 只能通过一次，防重放。
   */
  consumeNonce(scriptId: string, nonce: string, now: number = Date.now()): boolean {
    this.pruneNonces(now);
    const key = `${scriptId}:${nonce}`;
    if (this.usedNonces.has(key)) return false;
    this.usedNonces.set(key, now + this.nonceTtlMs);
    return true;
  }

  private pruneNonces(now: number): void {
    for (const [key, expiresAt] of this.usedNonces) {
      if (expiresAt <= now) {
        this.usedNonces.delete(key);
      }
    }
  }

  pruneTokens(now: number = Date.now()): void {
    for (const [scriptId, records] of this.tokens) {
      const alive = this.normalizeRecords(records, now);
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

  /** 兼容旧格式（Record<scriptId, GmTokenRecord[]>），并规范为每脚本一个实例 token + 每 tab 一个 tab token */
  restore(data: Record<string, GmTokenRecord[]> | null | undefined, now: number = Date.now()): void {
    if (!data || typeof data !== 'object') return;
    for (const [scriptId, records] of Object.entries(data)) {
      if (!Array.isArray(records)) continue;
      const alive = this.normalizeRecords(
        records
          .filter((record): record is GmTokenRecord => Boolean(record && typeof record === 'object'))
          .map((record) => ({ ...record, scriptId })),
        now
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
