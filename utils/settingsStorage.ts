import { Language } from '../types';
import { chromeStorageGet, chromeStorageSet } from './chromeApi';

export const getStoredLanguage = async (): Promise<Language> => {
  try {
    const result = await chromeStorageGet<Language>(['app_language']);
    return result.app_language || Language.ZH_CN;
  } catch (error) {
    console.error('[SettingsStorage] Failed to get language:', error);
    return Language.ZH_CN;
  }
};

export const setStoredLanguage = async (lang: Language): Promise<void> => {
  try {
    await chromeStorageSet({ app_language: lang });
  } catch (error) {
    console.error('[SettingsStorage] Failed to set language:', error);
    throw new Error('Failed to save language');
  }
};
