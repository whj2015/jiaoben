import { describe, it, expect, vi } from 'vitest';
import { SyncDeps, SyncOutcome, runSync } from '../services/syncService';
import { SyncProgress, UserScript } from '../types';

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

const localScript = (name: string, code: string, id = `local-${name}`): UserScript => ({
  id,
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

describe('syncService.runSync', () => {
  it('runs download → conflict check → import → upload → cache refresh → result summary', async () => {
    const code = makeCode('Fresh');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Fresh.user.js', path: 'Fresh.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => code),
      uploadAllScripts: vi.fn(async () => ({ uploaded: 1, errors: [] }))
    });
    const progress: SyncProgress[] = [];

    const outcome = await runSync(deps, { onProgress: (item) => progress.push(item) });

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(outcome.result).toMatchObject({
      success: true,
      imported: 1,
      uploaded: 1,
      skipped: 0,
      errors: [],
      repoCreated: false
    });
    expect(deps.importScript).toHaveBeenCalledWith(code, 'Fresh.user.js', true, undefined);
    expect(deps.setCloudCacheFromFileNames).toHaveBeenCalledWith(['Fresh.user.js']);
    expect(deps.refreshCloudCache).toHaveBeenCalledTimes(1);
    expect(progress.map((item) => item.phase)).toEqual([
      'checking',
      'downloading',
      'downloading',
      'importing',
      'importing',
      'uploading',
      'completed'
    ]);
  });

  it('creates the repository when missing and reports repoCreated', async () => {
    const deps = createDeps({
      checkRepoExists: vi.fn(async () => null)
    });
    const progress: SyncProgress[] = [];

    const outcome = await runSync(deps, { onProgress: (item) => progress.push(item) });

    expect(deps.createScriptRepo).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(outcome.result.repoCreated).toBe(true);
    expect(progress.some((item) => item.message === 'gitHubCreatingRepo')).toBe(true);
  });

  it('pauses on conflicts and resumes with overwrite targeting the conflicting local script', async () => {
    const cloudCode = makeCode('Demo', '0.2.0', 'console.log("cloud");');
    const localCode = makeCode('Demo', '0.1.0', 'console.log("local");');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => cloudCode),
      getScripts: vi.fn(async () => [localScript('Demo', localCode, 'local-demo-id')]),
      uploadAllScripts: vi.fn(async () => ({ uploaded: 1, errors: [] }))
    });

    const first = await runSync(deps);
    expect(first.status).toBe('conflicts');
    if (first.status !== 'conflicts') return;
    expect(first.conflicts).toHaveLength(1);
    expect(first.conflicts[0].localId).toBe('local-demo-id');
    expect(deps.importScript).not.toHaveBeenCalled();
    expect(deps.uploadAllScripts).not.toHaveBeenCalled();

    const resumed = await runSync(deps, {
      resume: { context: first.context, conflicts: first.conflicts, mode: 'overwrite' }
    });

    expect(resumed.status).toBe('completed');
    if (resumed.status !== 'completed') return;
    expect(deps.importScript).toHaveBeenCalledWith(cloudCode, 'Demo.user.js', true, 'local-demo-id');
    expect(resumed.result).toMatchObject({ success: true, imported: 1, uploaded: 1, skipped: 0 });
  });

  it('resume with skip keeps local scripts and records skipped errors', async () => {
    const cloudCode = makeCode('Demo', '0.2.0', 'console.log("cloud");');
    const localCode = makeCode('Demo', '0.1.0', 'console.log("local");');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => cloudCode),
      getScripts: vi.fn(async () => [localScript('Demo', localCode)])
    });

    const first = await runSync(deps);
    if (first.status !== 'conflicts') throw new Error('expected conflicts');

    const resumed = await runSync(deps, {
      resume: { context: first.context, conflicts: first.conflicts, mode: 'skip' }
    });

    expect(resumed.status).toBe('completed');
    if (resumed.status !== 'completed') return;
    expect(deps.importScript).not.toHaveBeenCalled();
    expect(resumed.result.imported).toBe(0);
    expect(resumed.result.skipped).toBe(1);
    expect(resumed.result.errors).toEqual(['Demo.user.js: syncConflictSkipped']);
    expect(resumed.result.success).toBe(false);
  });

  it('stops before any step when the signal is already aborted', async () => {
    const deps = createDeps();
    const controller = new AbortController();
    controller.abort();

    const outcome = await runSync(deps, { signal: controller.signal });

    expect(outcome.status).toBe('aborted');
    expect(deps.checkRepoExists).not.toHaveBeenCalled();
    expect(deps.getRepoContents).not.toHaveBeenCalled();
    expect(deps.uploadAllScripts).not.toHaveBeenCalled();
  });

  it('aborts after a download in progress and skips import/upload', async () => {
    const controller = new AbortController();
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => {
        controller.abort();
        return makeCode('Demo');
      })
    });

    const outcome = await runSync(deps, { signal: controller.signal });

    expect(outcome.status).toBe('aborted');
    expect(deps.importScript).not.toHaveBeenCalled();
    expect(deps.setCloudCacheFromFileNames).not.toHaveBeenCalled();
    expect(deps.uploadAllScripts).not.toHaveBeenCalled();
  });

  it('aborts during import and skips upload/cache refresh', async () => {
    const controller = new AbortController();
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [{ name: 'Demo.user.js', path: 'Demo.user.js', type: 'file' }]),
      getFileContent: vi.fn(async () => makeCode('Demo')),
      importScript: vi.fn(async () => {
        controller.abort();
      })
    });

    const outcome = await runSync(deps, { signal: controller.signal });

    expect(outcome.status).toBe('aborted');
    expect(deps.uploadAllScripts).not.toHaveBeenCalled();
    expect(deps.refreshCloudCache).not.toHaveBeenCalled();
  });

  it('collects per-file download/import errors and upload errors', async () => {
    const goodCode = makeCode('Good');
    const deps = createDeps({
      getRepoContents: vi.fn(async () => [
        { name: 'Broken.user.js', path: 'Broken.user.js', type: 'file' },
        { name: 'Good.user.js', path: 'Good.user.js', type: 'file' }
      ]),
      getFileContent: vi.fn(async (path: string) => {
        if (path === 'Broken.user.js') throw new Error('download boom');
        return goodCode;
      }),
      importScript: vi.fn(async () => {
        throw new Error('import boom');
      }),
      uploadAllScripts: vi.fn(async () => ({ uploaded: 0, errors: ['upload boom'] }))
    });

    const outcome = await runSync(deps);

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(outcome.result.success).toBe(false);
    expect(outcome.result.imported).toBe(0);
    expect(outcome.result.skipped).toBe(1);
    expect(outcome.result.errors).toEqual([
      'Broken.user.js: download boom',
      'Good.user.js: import boom',
      'upload boom'
    ]);
  });

  it('ignores cache refresh failures without failing the sync', async () => {
    const deps = createDeps({
      refreshCloudCache: vi.fn(async () => {
        throw new Error('cache refresh failed');
      })
    });

    const outcome: SyncOutcome = await runSync(deps);

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(outcome.result.success).toBe(true);
  });
});
