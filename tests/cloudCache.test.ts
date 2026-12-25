import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { getRepoContents } = vi.hoisted(() => ({
  getRepoContents: vi.fn()
}));

vi.mock('../services/githubRepo', async () => {
  const actual = await vi.importActual<typeof import('../services/githubRepo')>('../services/githubRepo');
  return { ...actual, getRepoContents };
});

import {
  addCloudScriptName,
  clearCloudCache,
  getCachedCloudFileNames,
  refreshCloudCache,
  removeCloudScriptName,
  subscribeCloudCache
} from '../utils/cloudCache';
import { toScriptFileName } from '../services/githubRepo';

describe('cloud script cache', () => {
  beforeEach(async () => {
    localStorage.clear();
    getRepoContents.mockReset();
    await clearCloudCache();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('refreshes once from the repository tree and serves list reads from cache', async () => {
    const fileName = toScriptFileName('Demo Script');
    getRepoContents.mockResolvedValueOnce([
      { name: fileName, type: 'file', path: fileName },
      { name: 'README.md', type: 'file', path: 'README.md' },
      { name: 'folder', type: 'dir', path: 'folder' }
    ]);

    const refreshed = await refreshCloudCache();
    expect(getRepoContents).toHaveBeenCalledTimes(1);
    expect(Array.from(refreshed)).toEqual([fileName]);

    const cached = await getCachedCloudFileNames();
    expect(cached.has(fileName)).toBe(true);
    expect(getRepoContents).toHaveBeenCalledTimes(1);
  });

  it('updates and notifies subscribers after upload or delete', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCloudCache(listener);

    await addCloudScriptName('Auto Uploaded');
    const expected = toScriptFileName('Auto Uploaded');
    expect((await getCachedCloudFileNames()).has(expected)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    await removeCloudScriptName('Auto Uploaded');
    expect((await getCachedCloudFileNames()).has(expected)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
