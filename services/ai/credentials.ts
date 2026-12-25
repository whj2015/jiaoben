/**
 * AI 凭据解析：Service Worker 与 popup 共用同一套读取/解密逻辑。
 * 优先读 chrome.storage.local，缺省时回退 chrome.storage.sync（web 环境回退 localStorage）。
 */

import { AIProvider, CustomAIConfig } from '../../types';
import { chromeStorageGet, chromeStorageSyncGet } from '../../utils/chromeApi';
import { decryptText, getDeviceKeyForServiceWorker } from '../../utils/encryption';

export interface AIProviderCredentials {
  provider: AIProvider;
  apiKey: string;
  customConfig: CustomAIConfig | null;
}

async function readLocalThenSync<T>(key: string): Promise<T | undefined> {
  const local = await chromeStorageGet<T>([key]);
  const localValue = local[key];
  if (localValue !== undefined && localValue !== null && localValue !== '') {
    return localValue;
  }
  const sync = await chromeStorageSyncGet<T>([key]);
  return sync[key];
}

async function decryptStoredText(encrypted?: string): Promise<string> {
  if (!encrypted) return '';
  try {
    // Service Worker 没有 localStorage，密钥需要从 chrome.storage 恢复
    await getDeviceKeyForServiceWorker();
    return await decryptText(encrypted);
  } catch {
    return '';
  }
}

/** 旧版本存过 GOOGLE 的 provider 一律回退到 DEEPSEEK（该 provider 已移除） */
export const normalizeAIProvider = (value?: string | null): AIProvider =>
  value === AIProvider.CUSTOM || value === AIProvider.DEEPSEEK
    ? value
    : AIProvider.DEEPSEEK;

async function getStoredProvider(): Promise<AIProvider> {
  try {
    const result = await chromeStorageGet<AIProvider>(['ai_provider']);
    return normalizeAIProvider(result.ai_provider);
  } catch {
    return AIProvider.DEEPSEEK;
  }
}

async function getStoredDeepSeekKey(): Promise<string> {
  try {
    const encrypted = await readLocalThenSync<string>('deepseek_api_key');
    return await decryptStoredText(encrypted);
  } catch {
    return '';
  }
}

async function getStoredCustomAIConfig(): Promise<CustomAIConfig> {
  const emptyConfig: CustomAIConfig = { apiUrl: '', apiKey: '', model: '' };
  try {
    const config = await readLocalThenSync<CustomAIConfig>('custom_ai_config');
    if (!config) return emptyConfig;
    return {
      ...config,
      apiKey: await decryptStoredText(config.apiKey)
    };
  } catch {
    return emptyConfig;
  }
}

export async function resolveProviderCredentials(): Promise<AIProviderCredentials> {
  const provider = await getStoredProvider();

  if (provider === AIProvider.CUSTOM) {
    const customConfig = await getStoredCustomAIConfig();
    return { provider, apiKey: customConfig.apiKey, customConfig };
  }

  return { provider, apiKey: await getStoredDeepSeekKey(), customConfig: null };
}
