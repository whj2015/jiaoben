import { describe, it, expect, afterEach, vi } from 'vitest';
import { Language } from '../types';
import { installFakeChrome, uninstallFakeChrome } from './helpers/fakeChrome';

describe('getStoredLanguage', () => {
  afterEach(() => {
    uninstallFakeChrome();
    vi.resetModules();
  });

  it('returns a stored supported language', async () => {
    installFakeChrome({ local: { app_language: Language.EN } });
    vi.resetModules();
    const { getStoredLanguage } = await import('../utils/settingsStorage');
    await expect(getStoredLanguage()).resolves.toBe(Language.EN);
  });

  it('falls back to Chinese when stored value is not a supported language', async () => {
    const invalidValues: unknown[] = ['fr', 'ZH_CN', 'zh', 42, '', null, { code: 'en' }];
    for (const value of invalidValues) {
      installFakeChrome({ local: { app_language: value } });
      vi.resetModules();
      const { getStoredLanguage } = await import('../utils/settingsStorage');
      await expect(getStoredLanguage(), `value: ${String(value)}`).resolves.toBe(Language.ZH_CN);
    }
  });

  it('falls back to Chinese when nothing is stored', async () => {
    installFakeChrome({ local: {} });
    vi.resetModules();
    const { getStoredLanguage } = await import('../utils/settingsStorage');
    await expect(getStoredLanguage()).resolves.toBe(Language.ZH_CN);
  });

  it('validates setStoredLanguage round-trip', async () => {
    installFakeChrome({ local: {} });
    vi.resetModules();
    const { getStoredLanguage, setStoredLanguage, isSupportedLanguage } = await import('../utils/settingsStorage');
    expect(isSupportedLanguage(Language.JA)).toBe(true);
    expect(isSupportedLanguage('de')).toBe(false);
    await setStoredLanguage(Language.JA);
    await expect(getStoredLanguage()).resolves.toBe(Language.JA);
  });
});
