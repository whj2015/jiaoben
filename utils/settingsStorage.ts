import { Language } from '../types';
import { chromeStorageGet, chromeStorageSet } from './chromeApi';

const VALID_LANGUAGES: readonly Language[] = Object.values(Language);

export const isSupportedLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (VALID_LANGUAGES as readonly string[]).includes(value);

export const getStoredLanguage = async (): Promise<Language> => {
  try {
    const result = await chromeStorageGet<unknown>(['app_language']);
    return isSupportedLanguage(result.app_language) ? result.app_language : Language.ZH_CN;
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
