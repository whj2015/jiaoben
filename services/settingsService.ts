/**
 * AI 凭据与设置读写的唯一出口。
 * 数据只存 chrome.storage.local；凭据读取时按需解密。
 */

import { AIProvider, CustomAIConfig } from '../types';
import { chromeStorageGet, chromeStorageSet } from '../utils/chromeApi';
import { encryptText, decryptText, getDeviceKeyForServiceWorker } from '../utils/encryption';

export { getStoredLanguage, setStoredLanguage } from '../utils/settingsStorage';

export interface AIProviderCredentials {
  provider: AIProvider;
  apiKey: string;
  customConfig: CustomAIConfig | null;
}

async function readLocalCredential<T>(key: string): Promise<T | undefined> {
  const local = await chromeStorageGet<T>([key]);
  const localValue = local[key];
  if (localValue !== undefined && localValue !== null && localValue !== '') {
    return localValue;
  }
  return undefined;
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

export const getStoredDeepSeekKey = async (): Promise<string> => {
  try {
    const encrypted = await readLocalCredential<string>('deepseek_api_key');
    return await decryptStoredText(encrypted);
  } catch (error) {
    console.error('[SettingsService] Failed to get DeepSeek key:', error);
    return '';
  }
};

export const setStoredDeepSeekKey = async (apiKey: string): Promise<void> => {
  try {
    const encrypted = apiKey ? await encryptText(apiKey) : '';
    await chromeStorageSet({ deepseek_api_key: encrypted });
  } catch (error) {
    console.error('[SettingsService] Failed to set DeepSeek key:', error);
    throw new Error('Failed to save DeepSeek key');
  }
};

export const getStoredAIProvider = async (): Promise<AIProvider> => {
  try {
    const result = await chromeStorageGet<AIProvider>(['ai_provider']);
    return normalizeAIProvider(result.ai_provider);
  } catch (error) {
    console.error('[SettingsService] Failed to get AI provider:', error);
    return AIProvider.DEEPSEEK;
  }
};

/**
 * 旧数据迁移：历史版本保存过 GOOGLE provider，该 provider 已在 4.0.0 移除。
 * 读到时回退为 DEEPSEEK，并返回是否发生迁移，供 UI 提示需要配置 Key。
 */
export const migrateLegacyAIProvider = async (): Promise<boolean> => {
  try {
    const result = await chromeStorageGet<string>(['ai_provider']);
    if (result.ai_provider !== 'GOOGLE') return false;
    await chromeStorageSet({ ai_provider: AIProvider.DEEPSEEK });
    return true;
  } catch {
    return false;
  }
};

export const setStoredAIProvider = async (provider: AIProvider): Promise<void> => {
  try {
    await chromeStorageSet({ ai_provider: provider });
  } catch (error) {
    console.error('[SettingsService] Failed to set AI provider:', error);
    throw new Error('Failed to save AI provider');
  }
};

export const getAutoSyncToGitHub = async (): Promise<boolean> => {
  try {
    const result = await chromeStorageGet<boolean>(['auto_sync_github']);
    const stored = result.auto_sync_github;
    if (stored === undefined || stored === null) {
      return true;
    }
    return stored;
  } catch (error) {
    console.error('[SettingsService] Failed to get auto sync setting:', error);
    return true;
  }
};

export const setAutoSyncToGitHub = async (enabled: boolean): Promise<void> => {
  try {
    await chromeStorageSet({ auto_sync_github: enabled });
  } catch (error) {
    console.error('[SettingsService] Failed to set auto sync setting:', error);
    throw new Error('Failed to save auto sync setting');
  }
};

export const getStoredCustomAIConfig = async (): Promise<CustomAIConfig> => {
  const emptyConfig: CustomAIConfig = { apiUrl: '', apiKey: '', model: '' };
  try {
    const config = await readLocalCredential<CustomAIConfig>('custom_ai_config');
    if (!config) return emptyConfig;
    return {
      ...config,
      apiKey: await decryptStoredText(config.apiKey)
    };
  } catch (error) {
    console.error('[SettingsService] Failed to get custom AI config:', error);
    return emptyConfig;
  }
};

export const setStoredCustomAIConfig = async (config: CustomAIConfig): Promise<void> => {
  try {
    const encryptedConfig = {
      ...config,
      apiKey: config.apiKey ? await encryptText(config.apiKey) : ''
    };
    await chromeStorageSet({ custom_ai_config: encryptedConfig });
  } catch (error) {
    console.error('[SettingsService] Failed to set custom AI config:', error);
    throw new Error('Failed to save custom AI config');
  }
};

export async function resolveProviderCredentials(): Promise<AIProviderCredentials> {
  const provider = await getStoredAIProvider();

  if (provider === AIProvider.CUSTOM) {
    const customConfig = await getStoredCustomAIConfig();
    return { provider, apiKey: customConfig.apiKey, customConfig };
  }

  return { provider, apiKey: await getStoredDeepSeekKey(), customConfig: null };
}
