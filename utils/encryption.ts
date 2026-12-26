/**
 * 加密解密工具模块
 * 使用 Web Crypto API 提供安全的加密解密功能
 */

const STORAGE_KEY = 'edgegenius_device_key';

let memoryKey: string | null = null;
let keyPromise: Promise<string> | null = null;

const hasChromeLocalStorage = (): boolean =>
  typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;

const readLegacyLocalStorageKey = (): string | null => {
  if (typeof localStorage === 'undefined' || !localStorage.getItem) return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn('[Encryption] Failed to read legacy localStorage key:', error);
    return null;
  }
};

const removeLegacyLocalStorageKey = (): void => {
  if (typeof localStorage === 'undefined' || !localStorage.removeItem) return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('[Encryption] Failed to remove legacy localStorage key:', error);
  }
};

const writeLegacyLocalStorageKey = (key: string): void => {
  if (typeof localStorage === 'undefined' || !localStorage.setItem) return;
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch (error) {
    console.warn('[Encryption] Failed to store device key:', error);
  }
};

/**
 * 设备密钥唯一事实源：扩展环境只使用 chrome.storage.local。
 * - popup 旧 localStorage 密钥迁移一次后删除，避免再次从旧值复活；
 * - 并发调用共享同一个 Promise；
 * - 不读取 chrome.storage.sync，避免清空后旧值复活。
 */
export async function ensureEncryptionKey(): Promise<string> {
  if (typeof process !== 'undefined' && process.env?.ENCRYPTION_KEY) {
    return process.env.ENCRYPTION_KEY;
  }
  if (memoryKey) {
    return memoryKey;
  }
  if (!keyPromise) {
    keyPromise = (async () => {
      if (hasChromeLocalStorage()) {
        try {
          const result = await chrome.storage.local.get([STORAGE_KEY]);
          const stored = result?.[STORAGE_KEY] as string | undefined;
          const legacy = readLegacyLocalStorageKey();
          if (stored) {
            if (legacy) removeLegacyLocalStorageKey();
            memoryKey = stored;
            return stored;
          }
          if (legacy) {
            await chrome.storage.local.set({ [STORAGE_KEY]: legacy });
            removeLegacyLocalStorageKey();
            memoryKey = legacy;
            return legacy;
          }
          const newKey = generateRandomKey();
          await chrome.storage.local.set({ [STORAGE_KEY]: newKey });
          memoryKey = newKey;
          return newKey;
        } catch (error) {
          console.warn('[Encryption] Failed to access chrome.storage.local, falling back to localStorage:', error);
        }
      }

      const legacy = readLegacyLocalStorageKey();
      if (legacy) {
        memoryKey = legacy;
        return legacy;
      }
      const newKey = generateRandomKey();
      writeLegacyLocalStorageKey(newKey);
      memoryKey = newKey;
      return newKey;
    })().finally(() => {
      keyPromise = null;
    });
  }
  return keyPromise;
}

const getEncryptionKey = async (): Promise<string> => ensureEncryptionKey();

export async function getDeviceKeyForServiceWorker(): Promise<string> {
  return ensureEncryptionKey();
}

export async function initEncryptionKey(): Promise<void> {
  try {
    await ensureEncryptionKey();
  } catch (error) {
    console.warn('[Encryption] Failed to initialize encryption key:', error);
  }
}

const SALT = 'edgegenius_salt_v2';
const KEY_DERIVATION_ITERATIONS = 100000;
const KEY_LENGTH = 256;

let cachedDerivedKey: CryptoKey | null = null;
let cachedKeyPassword: string | null = null;

async function deriveKey(password: string): Promise<CryptoKey> {
  if (cachedDerivedKey && cachedKeyPassword === password) {
    return cachedDerivedKey;
  }

  const encoder = new TextEncoder();
  const passwordData = encoder.encode(password);
  const saltData = encoder.encode(SALT);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    passwordData,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const derivedKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltData,
      iterations: KEY_DERIVATION_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: KEY_LENGTH },
    false,
    ['encrypt', 'decrypt']
  );

  cachedDerivedKey = derivedKey;
  cachedKeyPassword = password;

  return derivedKey;
}

export function clearKeyCache(): void {
  cachedDerivedKey = null;
  cachedKeyPassword = null;
}

export async function encryptText(text: string, password?: string): Promise<string> {
  if (!text) return '';

  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const keyPassword = password || await getEncryptionKey();
    const key = await deriveKey(keyPassword);

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedData = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv
      },
      key,
      data
    );

    const combined = new Uint8Array(iv.length + encryptedData.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encryptedData), iv.length);

    return btoa(String.fromCharCode(...combined));
  } catch (error) {
    console.error('[Encryption] Failed to encrypt:', error);
    throw new Error('Encryption failed');
  }
}

export async function decryptText(encrypted: string, password?: string): Promise<string> {
  if (!encrypted) return '';

  try {
    atob(encrypted);
  } catch {
    return '';
  }

  try {
    const binaryString = atob(encrypted);
    if (binaryString.length < 12) {
      return '';
    }

    const combined = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      combined[i] = binaryString.charCodeAt(i);
    }

    const iv = combined.slice(0, 12);
    const encryptedData = combined.slice(12);
    const keyPassword = password || await getEncryptionKey();
    const key = await deriveKey(keyPassword);

    const decryptedData = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv
      },
      key,
      encryptedData
    );

    const decoder = new TextDecoder();
    return decoder.decode(decryptedData);
  } catch (error) {
    return '';
  }
}

export function generateRandomKey(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}
