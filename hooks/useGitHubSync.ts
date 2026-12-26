import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SyncProgress, SyncResult } from '../types';
import { SyncConflict } from '../domain/syncConflict';
import {
  SyncContext,
  SyncDeps,
  SyncMode,
  runSync,
  refreshCloudCacheFromRepo
} from '../services/syncService';
import { getScripts } from '../services/scriptService';
import { importScriptToLocal } from '../services/scriptImport';
import {
  checkRepoExists,
  createScriptRepo,
  getRepoContents,
  getFileContent,
  uploadAllScripts
} from '../services/githubRepo';
import { setCloudCacheFromFileNames } from '../utils/cloudCache';
import { translateGitHubError, useTranslation } from '../utils/i18n';

type TranslateFn = ReturnType<typeof useTranslation>['t'];

export interface UseGitHubSyncOptions {
  deps?: Partial<SyncDeps>;
}

export interface GitHubSyncController {
  syncProgress: SyncProgress | null;
  syncResult: SyncResult | null;
  syncConflicts: SyncConflict[] | null;
  showSyncModal: boolean;
  isSyncing: boolean;
  startSync: () => Promise<void>;
  overwriteConflicts: () => Promise<void>;
  skipConflicts: () => Promise<void>;
  cancelSync: () => void;
  closeSyncModal: () => void;
  resetSync: () => void;
}

export const useGitHubSync = (options?: UseGitHubSyncOptions): GitHubSyncController => {
  const { t } = useTranslation();
  const depsOverride = options?.deps;
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[] | null>(null);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const controllerRef = useRef<AbortController | null>(null);
  const contextRef = useRef<SyncContext | null>(null);
  const syncingRef = useRef(false);
  const runIdRef = useRef(0);

  const deps = useMemo<SyncDeps>(() => {
    const translateKey = (key: string, params?: Record<string, string>): string =>
      t(key as Parameters<TranslateFn>[0], params);
    const base: SyncDeps = {
      checkRepoExists,
      createScriptRepo,
      getRepoContents,
      getFileContent,
      getScripts,
      importScript: importScriptToLocal,
      uploadAllScripts,
      setCloudCacheFromFileNames,
      refreshCloudCache: refreshCloudCacheFromRepo,
      translateError: (error) => translateGitHubError(t, error),
      t: translateKey
    };
    return { ...base, ...depsOverride };
  }, [t, depsOverride]);

  const execute = useCallback(async (resume?: { context: SyncContext; conflicts: SyncConflict[]; mode: SyncMode }) => {
    if (syncingRef.current) return;

    syncingRef.current = true;
    setIsSyncing(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    const isCurrent = (): boolean => runIdRef.current === runId && !controller.signal.aborted;

    try {
      const outcome = await runSync(deps, {
        signal: controller.signal,
        resume,
        onProgress: (progress) => {
          if (isCurrent()) setSyncProgress(progress);
        }
      });

      if (!isCurrent()) return;

      if (outcome.status === 'conflicts') {
        contextRef.current = outcome.context;
        setSyncConflicts(outcome.conflicts);
        return;
      }

      if (outcome.status === 'completed') {
        contextRef.current = null;
        setSyncResult(outcome.result);
      }
    } catch (error) {
      if (isCurrent()) {
        const errorMsg = translateGitHubError(t, error);
        setSyncProgress({ phase: 'error', current: 0, total: 0, message: errorMsg });
        setSyncResult({
          success: false,
          imported: 0,
          uploaded: 0,
          skipped: 0,
          errors: [errorMsg],
          repoCreated: false
        });
      }
    } finally {
      if (runIdRef.current === runId) {
        controllerRef.current = null;
        syncingRef.current = false;
        setIsSyncing(false);
      }
    }
  }, [deps, t]);

  const startSync = useCallback(async (): Promise<void> => {
    if (syncingRef.current) return;

    contextRef.current = null;
    setShowSyncModal(true);
    setSyncConflicts(null);
    setSyncResult(null);
    setSyncProgress({ phase: 'checking', current: 0, total: 0, message: t('gitHubCheckingRepo') });

    await execute();
  }, [execute, t]);

  const resolveConflicts = useCallback(async (mode: SyncMode): Promise<void> => {
    if (syncingRef.current) return;
    const context = contextRef.current;
    if (!context) return;

    const conflicts = syncConflicts || [];
    contextRef.current = null;
    setSyncConflicts(null);
    setSyncProgress({
      phase: 'importing',
      current: 0,
      total: context.cloudFiles.length,
      message: t('gitHubImporting')
    });

    await execute({ context, conflicts, mode });
  }, [execute, syncConflicts, t]);

  const overwriteConflicts = useCallback(
    () => resolveConflicts('overwrite'),
    [resolveConflicts]
  );

  const skipConflicts = useCallback(
    () => resolveConflicts('skip'),
    [resolveConflicts]
  );

  const closeSyncModal = useCallback((): void => {
    runIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    syncingRef.current = false;
    contextRef.current = null;
    setIsSyncing(false);
    setShowSyncModal(false);
    setSyncProgress(null);
    setSyncResult(null);
    setSyncConflicts(null);
  }, []);

  const cancelSync = useCallback((): void => {
    closeSyncModal();
  }, [closeSyncModal]);

  const resetSync = useCallback((): void => {
    closeSyncModal();
  }, [closeSyncModal]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      syncingRef.current = false;
    };
  }, []);

  return {
    syncProgress,
    syncResult,
    syncConflicts,
    showSyncModal,
    isSyncing,
    startSync,
    overwriteConflicts,
    skipConflicts,
    cancelSync,
    closeSyncModal,
    resetSync
  };
};
