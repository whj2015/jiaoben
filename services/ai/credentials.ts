/**
 * 兼容入口：凭据解析与设置读写统一由 services/settingsService 提供。
 */
export {
  normalizeAIProvider,
  resolveProviderCredentials,
  getStoredDeepSeekKey,
  setStoredDeepSeekKey,
  getStoredAIProvider,
  setStoredAIProvider,
  migrateLegacyAIProvider,
  getStoredCustomAIConfig,
  setStoredCustomAIConfig,
  getStoredLanguage,
  setStoredLanguage,
  getAutoSyncToGitHub,
  setAutoSyncToGitHub
} from '../settingsService';
export type { AIProviderCredentials } from '../settingsService';
