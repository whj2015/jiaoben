import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../utils/i18n';
import { useGitHubSync } from '../hooks/useGitHubSync';
import { SyncDeps } from '../services/syncService';
import { UserScript } from '../types';

const makeCode = (name: string, version = '0.1.0', body = 'console.log(1);') =>
  [
    '// ==UserScript==',
    `// @name         ${name}`,
    `// @version      ${version}`,
    '// @match        *://example.com/*',
    '// ==/UserScript==',
    body,
    ''
  ].join('\n');

const localScript = (name: string, code: string): UserScript => ({
  id: `local-${name}`,
  name,
  description: '',
  version: '0.1.0',
  match: ['*://example.com/*'],
  exclude: [],
  code,
  enabled: true,
  runAt: 'document-idle',
  updatedAt: 1
});

const createDeps = (overrides: Partial<SyncDeps> = {}): SyncDeps => ({
  checkRepoExists: vi.fn(async () => ({ id: 1 })),
  createScriptRepo: vi.fn(async () => ({ id: 1 })),
  getRepoContents: vi.fn(async () => []),
  getFileContent: vi.fn(async () => null),
  getScripts: vi.fn(async () => []),
  importScript: vi.fn(async () => undefined),
  uploadAllScripts: vi.fn(async () => ({ uploaded: 0, errors: [] })),
  setCloudCacheFromFileNames: vi.fn(async () => new Set<string>()),
  refreshCloudCache: vi.fn(async () => undefined),
  translateError: vi.fn((error: unknown) => (error instanceof Error ? error.message : String(error))),
  t: vi.fn((key: string) => key),
  ...overrides
});

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <LanguageProvider>{children}</LanguageProvider>
);

describe('useGitHubSync', () => {
  it('ignores duplicate startSync calls while a sync is running', async () => {
    let resolveRepo!: (value: unknown) => void;
    const deps = createDeps({
      checkRepoExists: vi.fn(() => new Promise((resolve) => { resolveRepo = resolve; }))
    });

    const { result } = renderHook(() => useGitHubSync({ deps }), { wrapper });

    act(() => { void result.current.startSync(); });
    await waitFor(() => expect(deps.checkRepoExists).toHaveBeenCalledTimes(1));
    expect(result.current.isSyncing).toBe(true);

    act(() => { void result.current.startSync(); });
    act(() => { void result.current.startSync(); });
    await Promise.resolve();
    expect(deps.checkRepoExists).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRepo({ id: 1 });
    });

    await waitFor(() => expect(result.current.isSyncing).toBe(false));
    expect(result.current.syncResult).toMatchObject({ success: true, imported: 0, uploaded: 0 });
  });

  it('aborts remaining steps when the modal is closed mid-download', async () => {
    let resolveDownload!: (value: string) => void;
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(() => new Promise<string>((resolve) => { resolveDownload = resolve; }))
    });

    const { result } = renderHook(() => useGitHubSync({ deps }), { wrapper });

    act(() => { void result.current.startSync(); });
    await waitFor(() => expect(deps.getFileContent).toHaveBeenCalledTimes(1));

    act(() => { result.current.closeSyncModal(); });
    expect(result.current.isSyncing).toBe(false);
    expect(result.current.syncProgress).toBeNull();
    expect(result.current.showSyncModal).toBe(false);

    await act(async () => {
      resolveDownload(makeCode('Demo'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(deps.importScript).not.toHaveBeenCalled();
    expect(deps.uploadAllScripts).not.toHaveBeenCalled();
    expect(deps.refreshCloudCache).not.toHaveBeenCalled();
    expect(result.current.syncResult).toBeNull();
  });

  it('pauses on conflicts and skips conflicting imports when keep-local is chosen', async () => {
    const cloudCode = makeCode('Demo', '0.2.0', 'console.log("cloud");');
    const localCode = makeCode('Demo', '0.1.0', 'console.log("local");');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => cloudCode),
      getScripts: vi.fn(async () => [localScript('Demo', localCode)])
    });

    const { result } = renderHook(() => useGitHubSync({ deps }), { wrapper });

    act(() => { void result.current.startSync(); });
    await waitFor(() => expect(result.current.syncConflicts).toHaveLength(1));
    expect(result.current.isSyncing).toBe(false);
    expect(deps.importScript).not.toHaveBeenCalled();

    act(() => { void result.current.skipConflicts(); });
    await waitFor(() => expect(result.current.isSyncing).toBe(false));
    await waitFor(() => expect(result.current.syncResult).not.toBeNull());

    expect(deps.importScript).not.toHaveBeenCalled();
    expect(result.current.syncResult).toMatchObject({
      success: false,
      imported: 0,
      skipped: 1
    });
    expect(result.current.syncResult?.errors[0]).toContain('syncConflictSkipped');
    expect(result.current.syncConflicts).toBeNull();
  });

  it('overwrites conflicts by targeting the conflicting local script id', async () => {
    const cloudCode = makeCode('Demo', '0.2.0', 'console.log("cloud");');
    const localCode = makeCode('Demo', '0.1.0', 'console.log("local");');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => cloudCode),
      getScripts: vi.fn(async () => [localScript('Demo', localCode)]),
      uploadAllScripts: vi.fn(async () => ({ uploaded: 1, errors: [] }))
    });

    const { result } = renderHook(() => useGitHubSync({ deps }), { wrapper });

    act(() => { void result.current.startSync(); });
    await waitFor(() => expect(result.current.syncConflicts).toHaveLength(1));

    act(() => { void result.current.overwriteConflicts(); });
    await waitFor(() => expect(result.current.syncResult).not.toBeNull());

    expect(deps.importScript).toHaveBeenCalledWith(cloudCode, 'Demo.user.js', true, 'local-Demo');
    expect(result.current.syncResult).toMatchObject({
      success: true,
      imported: 1,
      uploaded: 1,
      skipped: 0
    });
  });
});
