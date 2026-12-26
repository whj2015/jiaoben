import { SyncProgress, SyncResult, UserScript } from '../types';
import { CloudScriptFile, SyncConflict, findSyncConflicts, getConflictNames } from '../domain/syncConflict';
import { parseScriptMetadata } from '../domain/metadata';
import { APP_CONFIG } from '../config/appConfig';
import { getRepoContents } from './githubRepo';
import { setCloudCacheFromFileNames } from '../utils/cloudCache';

export type SyncMode = 'overwrite' | 'skip';

export interface SyncDeps {
  checkRepoExists: () => Promise<unknown | null>;
  createScriptRepo: () => Promise<unknown>;
  getRepoContents: (path: string) => Promise<unknown>;
  getFileContent: (path: string) => Promise<string | null>;
  getScripts: () => Promise<UserScript[]>;
  importScript: (
    code: string,
    fileName: string,
    skipAutoSync: boolean,
    targetScriptId?: string
  ) => Promise<unknown>;
  uploadAllScripts: () => Promise<{ uploaded: number; errors: string[] }>;
  setCloudCacheFromFileNames: (fileNames: string[]) => Promise<unknown>;
  refreshCloudCache: () => Promise<unknown>;
  translateError: (error: unknown) => string;
  t: (key: string, params?: Record<string, string>) => string;
}

export interface SyncContext {
  cloudFiles: CloudScriptFile[];
  errors: string[];
  repoCreated: boolean;
}

export interface SyncResumeState {
  context: SyncContext;
  conflicts: SyncConflict[];
  mode: SyncMode;
}

export interface SyncOptions {
  signal?: AbortSignal;
  onProgress?: (progress: SyncProgress) => void;
  resume?: SyncResumeState;
}

export type SyncOutcome =
  | { status: 'aborted' }
  | { status: 'conflicts'; conflicts: SyncConflict[]; context: SyncContext }
  | { status: 'completed'; result: SyncResult; context: SyncContext };

const VALID_SCRIPT_EXTENSIONS = APP_CONFIG.SCRIPT.VALID_EXTENSIONS;

const isAborted = (signal?: AbortSignal): boolean => Boolean(signal?.aborted);

const getContentsList = (contents: unknown): Array<{ name: string; path: string; type?: string }> => {
  if (!Array.isArray(contents)) return [];
  return contents.filter(
    (item): item is { name: string; path: string; type?: string } =>
      Boolean(item) && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string'
  );
};

/** 拉取一次仓库目录树并刷新云徽标缓存；目录树获取放在调用方，utils 只保留纯缓存。 */
export const refreshCloudCacheFromRepo = async (): Promise<Set<string>> => {
  const contents = await getRepoContents('');
  const files = getContentsList(contents)
    .filter(
      (item) =>
        item.type === 'file' &&
        VALID_SCRIPT_EXTENSIONS.some((ext) => item.name.toLowerCase().endsWith(ext))
    )
    .map((item) => item.name);
  return setCloudCacheFromFileNames(files);
};

/**
 * GitHub 同步纯编排：下载 → 冲突检测 → 导入 → 上传 → 缓存刷新 → 结果汇总。
 * 所有外部能力通过 deps 注入，便于单测；每一步都会检查 AbortSignal。
 * 首次运行发现冲突时返回 conflicts，由调用方决定 overwrite / skip 后带 resume 继续。
 */
export async function runSync(deps: SyncDeps, options: SyncOptions = {}): Promise<SyncOutcome> {
  const { signal, onProgress, resume } = options;
  const t = deps.t;

  const emit = (progress: SyncProgress): void => {
    if (!isAborted(signal)) onProgress?.(progress);
  };

  const aborted = (): SyncOutcome => ({ status: 'aborted' });

  if (isAborted(signal)) return aborted();

  let context: SyncContext;
  let conflicts: SyncConflict[] = [];
  let mode: SyncMode = 'overwrite';

  if (resume) {
    context = {
      cloudFiles: resume.context.cloudFiles,
      errors: [...resume.context.errors],
      repoCreated: resume.context.repoCreated
    };
    conflicts = resume.conflicts;
    mode = resume.mode;
  } else {
    context = { cloudFiles: [], errors: [], repoCreated: false };

    emit({ phase: 'checking', current: 0, total: 0, message: t('gitHubCheckingRepo') });

    try {
      let repo = await deps.checkRepoExists();
      if (isAborted(signal)) return aborted();

      if (!repo) {
        emit({ phase: 'checking', current: 0, total: 1, message: t('gitHubCreatingRepo') });
        repo = await deps.createScriptRepo();
        context.repoCreated = true;
        if (isAborted(signal)) return aborted();
      }

      const contents = await deps.getRepoContents('');
      if (isAborted(signal)) return aborted();

      const scriptFiles = getContentsList(contents).filter(
        (item) =>
          item.type === 'file' &&
          VALID_SCRIPT_EXTENSIONS.some((ext) => item.name.toLowerCase().endsWith(ext))
      );

      if (scriptFiles.length > 0) {
        emit({
          phase: 'downloading',
          current: 0,
          total: scriptFiles.length,
          message: t('gitHubDownloading')
        });

        for (let i = 0; i < scriptFiles.length; i += 1) {
          if (isAborted(signal)) return aborted();
          const file = scriptFiles[i];
          emit({
            phase: 'downloading',
            current: i + 1,
            total: scriptFiles.length,
            currentFile: file.name,
            message: t('gitHubDownloading')
          });

          try {
            const code = await deps.getFileContent(file.path);
            if (isAborted(signal)) return aborted();
            if (code) {
              context.cloudFiles.push({ name: file.name, path: file.path, code });
            } else {
              context.errors.push(`${file.name}: ${t('gitHubDownloadFailed')}`);
            }
          } catch (error) {
            if (isAborted(signal)) return aborted();
            context.errors.push(`${file.name}: ${deps.translateError(error)}`);
          }
        }
      }

      if (isAborted(signal)) return aborted();
      await deps.setCloudCacheFromFileNames(context.cloudFiles.map((file) => file.name));
      if (isAborted(signal)) return aborted();

      const localScripts = await deps.getScripts();
      if (isAborted(signal)) return aborted();

      conflicts = findSyncConflicts(context.cloudFiles, localScripts);
      if (conflicts.length > 0) {
        emit({
          phase: 'checking',
          current: 0,
          total: conflicts.length,
          message: t('syncConflictTitle')
        });
        return { status: 'conflicts', conflicts, context };
      }
    } catch (error) {
      if (isAborted(signal)) return aborted();
      const errorMsg = deps.translateError(error);
      emit({ phase: 'error', current: 0, total: 0, message: errorMsg });
      return {
        status: 'completed',
        result: {
          success: false,
          imported: 0,
          uploaded: 0,
          skipped: 0,
          errors: [...context.errors, errorMsg],
          repoCreated: context.repoCreated
        },
        context
      };
    }
  }

  let imported = 0;
  let uploaded = 0;
  let skipped = 0;
  const errors = context.errors;
  const skipNames = mode === 'skip' ? getConflictNames(conflicts) : new Set<string>();
  const targetLocalIds = new Map<string, string>();
  if (mode === 'overwrite') {
    for (const conflict of conflicts) {
      if (conflict.name && conflict.localId) targetLocalIds.set(conflict.name, conflict.localId);
    }
  }

  try {
    emit({
      phase: 'importing',
      current: 0,
      total: context.cloudFiles.length,
      message: t('gitHubImporting')
    });

    for (let i = 0; i < context.cloudFiles.length; i += 1) {
      if (isAborted(signal)) return aborted();
      const file = context.cloudFiles[i];
      const name = (parseScriptMetadata(file.code).name || '').trim();
      if (name && skipNames.has(name)) {
        skipped += 1;
        errors.push(`${file.name}: ${t('syncConflictSkipped')}`);
        continue;
      }

      emit({
        phase: 'importing',
        current: i + 1,
        total: context.cloudFiles.length,
        currentFile: file.name,
        message: t('gitHubImporting')
      });

      try {
        await deps.importScript(file.code, file.name, true, targetLocalIds.get(name));
        if (isAborted(signal)) return aborted();
        imported += 1;
      } catch (error) {
        if (isAborted(signal)) return aborted();
        skipped += 1;
        errors.push(`${file.name}: ${deps.translateError(error)}`);
      }
    }

    if (isAborted(signal)) return aborted();
    emit({
      phase: 'uploading',
      current: 0,
      total: 0,
      message: t('gitHubUploadingScripts')
    });

    const uploadResult = await deps.uploadAllScripts();
    if (isAborted(signal)) return aborted();
    uploaded = uploadResult.uploaded;
    errors.push(...uploadResult.errors);

    try {
      await deps.refreshCloudCache();
    } catch {
      // 缓存刷新失败不影响同步结果，列表下次进入会重新读取
    }
    if (isAborted(signal)) return aborted();

    emit({ phase: 'completed', current: 1, total: 1 });
    return {
      status: 'completed',
      result: {
        success: errors.length === 0,
        imported,
        uploaded,
        skipped,
        errors,
        repoCreated: context.repoCreated
      },
      context
    };
  } catch (error) {
    if (isAborted(signal)) return aborted();
    const errorMsg = deps.translateError(error);
    emit({ phase: 'error', current: 0, total: 0, message: errorMsg });
    return {
      status: 'completed',
      result: {
        success: false,
        imported,
        uploaded,
        skipped,
        errors: [...errors, errorMsg],
        repoCreated: context.repoCreated
      },
      context
    };
  }
}
