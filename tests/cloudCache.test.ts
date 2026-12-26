import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  addCloudScriptName,
  clearCloudCache,
  getCachedCloudFileNames,
  removeCloudScriptName,
  setCloudCacheFromFileNames,
  subscribeCloudCache
} from '../utils/cloudCache';

describe('cloud script cache', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearCloudCache();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('serves list reads from persisted cache without touching network', async () => {
    const fileName = 'Demo_Script.user.js';
    await setCloudCacheFromFileNames([fileName, 'README.md']);

    const cached = await getCachedCloudFileNames();
    expect(cached.has(fileName)).toBe(true);
    expect(cached.has('README.md')).toBe(true);
  });

  it('updates and notifies subscribers after upload or delete', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCloudCache(listener);

    const fileName = 'Auto_Uploaded.user.js';
    await addCloudScriptName(fileName);
    expect((await getCachedCloudFileNames()).has(fileName)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    await removeCloudScriptName(fileName);
    expect((await getCachedCloudFileNames()).has(fileName)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
