import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { UserScript, ScriptVersion } from '../types';
import {
  saveScript,
  getScripts,
  createScriptFromCode,
  deleteScriptVersion,
  clearScriptHistory,
  exportScriptFile
} from '../services/scriptService';
import { buildDefaultScriptTemplate, APP_CONFIG } from '../config/appConfig';
import { prepareVersionedCode } from '../domain/versioning';
import { formatAIError, formatAIProgress } from '../utils/aiProgress';
import { saveEditorDraft, loadEditorDraft, clearEditorDraft } from '../utils/editorDraft';
import {
  startAIGeneration,
  getAIGenerationStatus,
  completeAIGeneration,
  cancelAIGeneration
} from '../services/backgroundAI';
import { getActiveTabInfo } from '../services/extensionService';
import {
  Save,
  Sparkles,
  AlertCircle,
  ArrowLeft,
  Link2,
  History,
  X,
  Clock,
  Split,
  Trash2,
  Download,
  Check,
  Shield,
  AlertTriangle,
  Copy,
  WrapText,
  Undo2,
  Square,
  FilePlus2,
  Settings,
  Loader2
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { diffLines, processDiffWithContext } from '../utils/simpleDiff';
import { formatTimestamp } from '../utils/helpers';
import { stripMarkdownCodeFences, getByteSize, formatBytes } from '../utils/aiCode';
import { hasValidMetadata, parseScriptMetadata } from '../domain/metadata';
import { useAIGeneration } from '../hooks/useAIGeneration';
import { useToast } from './Toast';
import { generateSecurityReport } from '../domain/scriptSecurity';

const MAX_SCRIPT_SIZE = APP_CONFIG.SCRIPT.MAX_SIZE;
const MAX_PROMPT_LENGTH = 5000;
const SAVE_STATUS_TIMEOUT = 2000;
const MIN_CODE_LENGTH_FOR_UPDATE = 10;
const SECURITY_SCAN_DEBOUNCE_MS = 250;
const MAX_RENDERED_LINE_NUMBERS = 1000;

interface ScriptEditorProps {
  initialScript?: UserScript | null;
  onSave: () => void;
  onCancel: () => void;
  onOpenSettings?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onRenameCloudCleanup?: (previousName: string) => void | Promise<void>;
}

interface PendingAIReview {
  oldCode: string;
  newCode: string;
  added: number;
  removed: number;
}

interface ParsedDisplayMeta {
  name: string;
  version: string;
  matchCount: number;
  hasHeader: boolean;
}

function parseDisplayMetadata(code: string): ParsedDisplayMeta {
  if (!hasValidMetadata(code)) {
    return { name: '', version: '', matchCount: 0, hasHeader: false };
  }
  const metadata = parseScriptMetadata(code);
  return {
    name: metadata.name || '',
    version: metadata.version || '',
    matchCount: metadata.match.length + metadata.include.length,
    hasHeader: true
  };
}

function computeDiffCounts(oldCode: string, newCode: string): { added: number; removed: number } {
  const raw = diffLines(oldCode, newCode);
  let added = 0;
  let removed = 0;
  for (const line of raw) {
    if (line.added) added++;
    else if (line.removed) removed++;
  }
  return { added, removed };
}

function buildMetadataHeader(domain: string, fallbackName: string, description: string): string {
  const matchRule = domain && domain.includes('.') ? `*://${domain}/*` : '*://*/*';
  return `// ==UserScript==
// @name         ${fallbackName}
// @namespace    https://www.acgline.org/
// @version      0.1.0
// @description  ${description}
// @match        ${matchRule}
// @grant        none
// ==/UserScript==

`;
}

interface DiffModalProps {
  title: string;
  subtitle: string;
  oldCode: string;
  newCode: string;
  actionLabel: string;
  actionVariant?: 'primary' | 'danger';
  onAction: () => void;
  onClose: () => void;
}

const HistoryDiffModal: React.FC<DiffModalProps> = ({
  title,
  subtitle,
  oldCode,
  newCode,
  actionLabel,
  actionVariant = 'primary',
  onAction,
  onClose
}) => {
  const { t } = useTranslation();
  const [onlyChanges, setOnlyChanges] = useState(true);

  const rawDiff = useMemo(() => diffLines(oldCode, newCode), [oldCode, newCode]);
  const counts = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of rawDiff) {
      if (line.added) added++;
      else if (line.removed) removed++;
    }
    return { added, removed };
  }, [rawDiff]);

  const diffData = useMemo(() => {
    return onlyChanges ? processDiffWithContext(rawDiff) : [{ type: 'diff', lines: rawDiff } as const];
  }, [rawDiff, onlyChanges]);

  const renderDiffLines = useMemo(() => {
    let oldLineNum = 1;
    let newLineNum = 1;

    return diffData.map((block, bIdx) => {
      if (block.type === 'collapsed') {
        const lineCount = block.lines.length;
        oldLineNum += lineCount;
        newLineNum += lineCount;
        return (
          <div
            key={`collapsed-${bIdx}`}
            onClick={() => setOnlyChanges(false)}
            className="bg-slate-50 py-1.5 text-slate-500 text-center cursor-pointer hover:bg-slate-100 border-y border-slate-100 select-none text-xs"
          >
            {t('linesHidden', { count: String(lineCount) })}
          </div>
        );
      }
      return block.lines.map((line, lIdx) => {
        const isAdded = line.added;
        const isRemoved = line.removed;
        const currentOld = isAdded ? null : oldLineNum++;
        const currentNew = isRemoved ? null : newLineNum++;
        return (
          <div
            key={`${bIdx}-${lIdx}`}
            className={`flex ${isAdded ? 'bg-emerald-50/70' : isRemoved ? 'bg-rose-50/70' : ''}`}
          >
            <div className="w-14 flex-shrink-0 flex text-slate-500 select-none bg-slate-50 border-r border-slate-100 text-right pr-1.5 gap-1 tabular-nums text-xs">
              <span className="w-6">{currentOld ?? ''}</span>
              <span className="w-6">{currentNew ?? ''}</span>
            </div>
            <div className="flex-1 px-3 break-all whitespace-pre-wrap relative">
              {isAdded && <span className="absolute left-1 text-emerald-700">+</span>}
              {isRemoved && <span className="absolute left-1 text-rose-600">-</span>}
              <span
                className={
                  isAdded
                    ? 'text-emerald-900'
                    : isRemoved
                      ? 'text-rose-800 line-through decoration-rose-300'
                      : 'text-slate-600'
                }
              >
                {line.value || ' '}
              </span>
            </div>
          </div>
        );
      });
    });
  }, [diffData, t]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="absolute inset-0 z-50 bg-white flex flex-col animate-in fade-in duration-150"
    >
      <div className="px-3 py-2.5 border-b border-slate-200 bg-white flex justify-between items-center gap-2 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <button type="button"
            onClick={onClose}
            className="p-1 hover:bg-slate-100 rounded-lg transition-colors text-slate-500 shrink-0"
            aria-label={t('close')}
          >
            <X size={16} />
          </button>
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-800 text-xs truncate">{title}</h3>
            <p className="text-xs text-slate-500 font-mono truncate tabular-nums">
              {subtitle} · <span className="text-emerald-700">+{counts.added}</span>{' '}
              <span className="text-rose-600">-{counts.removed}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyChanges}
              onChange={(e) => setOnlyChanges(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
            />
            {t('onlyChanges')}
          </label>
          <button type="button"
            onClick={onAction}
            className={`px-2.5 py-1 rounded-md text-[13px] font-semibold transition-colors whitespace-nowrap ${
              actionVariant === 'danger'
                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            {actionLabel}
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-white font-mono text-[13px] leading-5">
        {renderDiffLines}
      </div>
    </div>
  );
};

const ScriptEditor: React.FC<ScriptEditorProps> = ({
  initialScript,
  onSave,
  onCancel,
  onOpenSettings,
  onDirtyChange,
  onRenameCloudCleanup
}) => {
  const { t, language } = useTranslation();
  const { setStatus } = useAIGeneration();
  const { showConfirm, showToast } = useToast();

  const initialTemplate = useMemo(() => buildDefaultScriptTemplate(language), [language]);
  const [code, setCode] = useState(initialScript?.code ?? initialTemplate);
  const [savedCode, setSavedCode] = useState(initialScript?.code ?? initialTemplate);
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState(false);
  const [contextUrl, setContextUrl] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved'>('idle');
  const [copied, setCopied] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [showSecurityPanel, setShowSecurityPanel] = useState(false);
  const [localScriptId, setLocalScriptId] = useState<string | undefined>(initialScript?.id);
  const [scriptName, setScriptName] = useState<string>(initialScript?.name || '');
  const [showHistory, setShowHistory] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<ScriptVersion | null>(null);
  const [viewingAIDiff, setViewingAIDiff] = useState(false);
  const [historyList, setHistoryList] = useState<ScriptVersion[]>(initialScript?.history || []);
  const [pendingReview, setPendingReview] = useState<PendingAIReview | null>(null);
  const [aiPreview, setAiPreview] = useState('');
  const [manualMode, setManualMode] = useState<'auto' | 'new' | 'update'>('auto');

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preAICodeRef = useRef<string | null>(null);
  const lastSavedNameRef = useRef<string>(initialScript?.name || '');
  const isMountedRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const templateRef = useRef(initialTemplate);
  const userEditedRef = useRef(false);

  const [debouncedCode, setDebouncedCode] = useState(code);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCode(code), SECURITY_SCAN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [code]);

  const displayMeta = useMemo(() => parseDisplayMetadata(code), [code]);
  // 输入时防抖 250ms；打开安全面板时改用当前代码即时计算（保存路径另行直接计算）
  const securityScanSource = showSecurityPanel ? code : debouncedCode;
  const securityReport = useMemo(() => generateSecurityReport(securityScanSource), [securityScanSource]);
  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const byteSize = useMemo(() => getByteSize(code), [code]);
  const isDirty = code !== savedCode;

  const autoIsUpdateMode = useMemo(() => {
    const trimmed = code.trim();
    return (
      (trimmed.length > 0 && trimmed !== templateRef.current.trim()) || !!localScriptId
    );
  }, [code, localScriptId]);

  const effectiveUpdateMode =
    manualMode === 'auto' ? autoIsUpdateMode : manualMode === 'update';

  const contextDomain = useMemo(() => {
    if (!contextUrl) return t('globalContext');
    try {
      return new URL(contextUrl).hostname;
    } catch {
      return t('globalContext');
    }
  }, [contextUrl, t]);

  const rawDomain = useMemo(() => {
    if (!contextUrl) return '';
    try {
      return new URL(contextUrl).hostname;
    } catch {
      return '';
    }
  }, [contextUrl]);

  const stopTimers = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopTimers();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      // 离开编辑器时释放已结束的任务；进行中的任务保留供重新进入后重连
      void completeAIGeneration().catch(() => {});
    };
  }, [stopTimers]);

  // Auto-resize prompt textarea (1–3 lines)
  useEffect(() => {
    const el = promptRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 72)}px`;
  }, [prompt]);

  const refreshHistoryFromStorage = useCallback(async (id: string) => {
    try {
      const scripts = await getScripts();
      const match = scripts.find((s) => s.id === id);
      if (match && isMountedRef.current) {
        setHistoryList(match.history || []);
      }
    } catch {
      // Ignore refresh failures
    }
  }, []);

  const performInternalSave = useCallback(
    async (codeToSave: string) => {
      try {
        const cleanedCode = stripMarkdownCodeFences(codeToSave) || codeToSave;
        const savedBaseline = stripMarkdownCodeFences(savedCode) || savedCode;
        const isExisting = Boolean(localScriptId);
        const bodyChanged = isExisting && cleanedCode !== savedBaseline;
        // 仅正文相对上次保存发生变化时才递增 @version，未改动的重复保存不刷历史
        const versioned = prepareVersionedCode(cleanedCode, savedBaseline, isExisting);
        // 未改动时保留原始存储文本，避免仅因首尾空白差异追加历史版本
        const persistedCode = isExisting && !bodyChanged && savedCode ? savedCode : versioned.code;
        const script = createScriptFromCode(persistedCode, localScriptId);
        if (versioned.version) {
          script.version = versioned.version;
        }

        if (!localScriptId) {
          setLocalScriptId(script.id);
        }

        setScriptName(parseDisplayMetadata(persistedCode).name || script.name);
        script.history = historyList;

        await saveScript(script);
        if (!isMountedRef.current) return true;

        // 改名后清理旧云端文件，避免下次同步把旧文件重新导入
        const previousName = lastSavedNameRef.current;
        const newName = script.name;
        lastSavedNameRef.current = newName;
        if (localScriptId && previousName && newName && previousName !== newName) {
          try {
            await onRenameCloudCleanup?.(previousName);
          } catch (renameError) {
            console.warn('[ScriptEditor] Failed to delete old cloud file after rename:', renameError);
          }
        }

        clearEditorDraft(script.id);
        clearEditorDraft(localScriptId);
        setSavedCode(persistedCode);
        setCode(persistedCode);
        setSaveStatus('saved');
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          if (isMountedRef.current) setSaveStatus('idle');
        }, SAVE_STATUS_TIMEOUT);

        await refreshHistoryFromStorage(script.id);
        return true;
      } catch (err) {
        if (isMountedRef.current) {
          const quotaExceeded = err instanceof Error && err.message === 'storageQuotaExceeded';
          setError(quotaExceeded ? t('storageQuotaExceeded') : t('failedToSave'));
          setIsMissingKeyError(false);
        }
        return false;
      }
    },
    [localScriptId, historyList, refreshHistoryFromStorage, t, onRenameCloudCleanup, savedCode]
  );

  const attachPollLoop = useCallback(
    (snapshotCode: string) => {
      stopTimers();
      setElapsedSec(0);
      elapsedTimerRef.current = setInterval(() => {
        if (isMountedRef.current) setElapsedSec((s) => s + 1);
      }, 1000);

      pollIntervalRef.current = setInterval(async () => {
        try {
          const status = await getAIGenerationStatus();
          if (!isMountedRef.current) return;

          const cleaned = status.generatedCode
            ? stripMarkdownCodeFences(status.generatedCode)
            : '';

          // 生成过程中不覆盖编辑器正文，只更新只读预览
          if (cleaned.length > MIN_CODE_LENGTH_FOR_UPDATE) {
            setAiPreview(cleaned);
          }

          const progressLabel = formatAIProgress(t, status);
          setGenProgress(progressLabel);
          setStatus((prev) => ({
            ...prev,
            isGenerating: status.isGenerating,
            progress: progressLabel
          }));

          if (!status.isGenerating) {
            stopTimers();
            setIsGenerating(false);

            if (status.error) {
              const missingKey =
                status.error === 'MISSING_API_KEY' ||
                status.error.toLowerCase().includes('api key');
              setIsMissingKeyError(missingKey);
              if (status.error === 'USER_CANCELLED') {
                // Keep snapshot option or restore immediately
                setCode(snapshotCode);
                setError(null);
              } else {
                setError(missingKey ? t('apiKeyMissing') : (formatAIError(t, status) || status.error));
              }
              preAICodeRef.current = null;
              setStatus({
                isGenerating: false,
                scriptId: null,
                scriptName: '',
                progress: ''
              });
            } else if (cleaned) {
              const diffStats = computeDiffCounts(snapshotCode, cleaned);
              setPendingReview({
                oldCode: snapshotCode,
                newCode: cleaned,
                added: diffStats.added,
                removed: diffStats.removed
              });
              setAiPreview('');
              setGenProgress('');
              setStatus({
                isGenerating: false,
                scriptId: null,
                scriptName: '',
                progress: ''
              });
            } else {
              preAICodeRef.current = null;
              setStatus({
                isGenerating: false,
                scriptId: null,
                scriptName: '',
                progress: ''
              });
            }
          }
        } catch (pollError) {
          console.error('[ScriptEditor] Poll error:', pollError);
        }
      }, 400);
    },
    [stopTimers, setStatus, t]
  );

  // Sync initialScript and reconnect to any in-flight/just-finished AI generation
  useEffect(() => {
    const baseTemplate = buildDefaultScriptTemplate(language);
    templateRef.current = baseTemplate;
    const initialCode = initialScript?.code ?? baseTemplate;
    // 切视图/去设置会卸载编辑器，这里恢复 sessionStorage 草稿避免丢失未保存代码
    const draft = loadEditorDraft(initialScript?.id ?? null);
    const restoredCode = draft && draft.code && draft.code !== initialCode ? draft.code : initialCode;
    userEditedRef.current = false;
    setCode(restoredCode);
    setSavedCode(initialCode);
    setLocalScriptId(initialScript?.id);
    setScriptName(initialScript?.name || '');
    lastSavedNameRef.current = initialScript?.name || '';
    setHistoryList(initialScript?.history || []);
    setPendingReview(null);
    setAiPreview('');
    preAICodeRef.current = null;

    getActiveTabInfo().then((tab) => {
      if (!isMountedRef.current || !tab?.url) return;
      setContextUrl(tab.url);
      if (initialScript || restoredCode !== initialCode) return;
      let host = '';
      try {
        host = new URL(tab.url).hostname;
      } catch {
        host = '';
      }
      if (!host) return;
      const siteTemplate = buildDefaultScriptTemplate(language, host);
      if (userEditedRef.current) return;
      templateRef.current = siteTemplate;
      setCode(siteTemplate);
      setSavedCode(siteTemplate);
    });

    getAIGenerationStatus()
      .then((bgStatus) => {
        if (!isMountedRef.current) return;
        const belongsHere =
          !bgStatus.scriptId || bgStatus.scriptId === (initialScript?.id ?? localScriptId);
        if (bgStatus.isGenerating && belongsHere) {
          const snapshot = preAICodeRef.current ?? restoredCode;
          preAICodeRef.current = snapshot;
          setIsGenerating(true);
          setGenProgress(formatAIProgress(t, bgStatus));
          if (bgStatus.generatedCode) {
            const cleaned = stripMarkdownCodeFences(bgStatus.generatedCode);
            if (cleaned.length > MIN_CODE_LENGTH_FOR_UPDATE) setAiPreview(cleaned);
          }
          attachPollLoop(snapshot);
        } else if (!bgStatus.isGenerating && bgStatus.generatedCode && belongsHere) {
          const cleaned = stripMarkdownCodeFences(bgStatus.generatedCode);
          const restoredBaseline = stripMarkdownCodeFences(restoredCode) || restoredCode;
          if (cleaned && cleaned !== restoredBaseline) {
            const diffStats = computeDiffCounts(restoredCode, cleaned);
            setPendingReview({
              oldCode: restoredCode,
              newCode: cleaned,
              added: diffStats.added,
              removed: diffStats.removed
            });
          }
        }
      })
      .catch(() => {
        // Ignore status check failures
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialScript]);

  // 记录脏状态，供草稿持久化与 App 的离开确认使用
  useEffect(() => {
    if (!isDirty || isGenerating) return;
    saveEditorDraft(localScriptId, code);
  }, [code, isDirty, isGenerating, localScriptId]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const handleAIGenerate = useCallback(async () => {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt || isGenerating) return;

    const snapshotCode = pendingReview ? pendingReview.oldCode : code;
    preAICodeRef.current = snapshotCode;
    setPendingReview(null);
    setAiPreview('');
    setIsGenerating(true);
    setError(null);
    setIsMissingKeyError(false);
    setGenProgress(t('aiGenerating'));

    const currentScriptName =
      displayMeta.name ||
      scriptName ||
      (effectiveUpdateMode ? t('editorEdit') : t('editorNew'));

    setStatus({
      isGenerating: true,
      scriptId: localScriptId || null,
      scriptName: currentScriptName,
      progress: t('aiGenerating')
    });

    try {
      await startAIGeneration(
        trimmedPrompt,
        localScriptId || null,
        currentScriptName,
        effectiveUpdateMode ? snapshotCode : undefined,
        contextUrl
      );
      setPrompt('');
      attachPollLoop(snapshotCode);
    } catch (err: unknown) {
      stopTimers();
      const errorMessage = err instanceof Error ? err.message : String(err);
      const missingKey =
        errorMessage === 'MISSING_API_KEY' ||
        errorMessage.toLowerCase().includes('api key');
      setIsMissingKeyError(missingKey);
      setError(missingKey ? t('apiKeyMissing') : t('aiError'));
      setIsGenerating(false);
      preAICodeRef.current = null;
      setStatus({
        isGenerating: false,
        scriptId: null,
        scriptName: '',
        progress: ''
      });
    }
  }, [
    prompt,
    isGenerating,
    pendingReview,
    code,
    displayMeta.name,
    scriptName,
    effectiveUpdateMode,
    localScriptId,
    contextUrl,
    setStatus,
    attachPollLoop,
    stopTimers,
    t
  ]);

  const handleCancelGenerate = useCallback(async () => {
    stopTimers();
    try {
      await cancelAIGeneration();
    } catch (e) {
      console.error('[ScriptEditor] Cancel error:', e);
    }
    if (preAICodeRef.current !== null) {
      setCode(preAICodeRef.current);
      preAICodeRef.current = null;
    }
    setAiPreview('');
    setIsGenerating(false);
    setGenProgress('');
    setStatus({
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: ''
    });
  }, [stopTimers, setStatus]);

  /** 工具栏保存 / Ctrl+S / AI「应用并保存」共用的保存语义 */
  const commitSave = useCallback(
    async (codeToSave: string) => {
      const report = generateSecurityReport(codeToSave);

      const doSave = async () => {
        const success = await performInternalSave(codeToSave);
        if (!success) return;
        await completeAIGeneration().catch(() => {});
        preAICodeRef.current = null;
        setPendingReview(null);
        setViewingAIDiff(false);
        setAiPreview('');
        showToast(t('savedRefreshHint'), 'success');
        onSave();
      };

      if (report.riskLevel === 'high' && !localScriptId) {
        const warningText = report.warning
          ? t(report.warning.key, {
              descriptions: report.warning.descriptions
                .map((key) => t(key as Parameters<typeof t>[0]))
                .join(', ')
            })
          : t('securityDangerousScript');
        showConfirm(
          warningText,
          doSave,
          () => showToast(t('saveCancelled'), 'info')
        );
      } else {
        await doSave();
      }
    },
    [performInternalSave, localScriptId, showConfirm, showToast, onSave, t]
  );

  const handleAcceptAIReview = useCallback(async () => {
    await commitSave(pendingReview?.newCode ?? code);
  }, [pendingReview, code, commitSave]);

  const handleRevertAIReview = useCallback(async () => {
    preAICodeRef.current = null;
    setPendingReview(null);
    setViewingAIDiff(false);
    setAiPreview('');
    await completeAIGeneration().catch(() => {});
  }, []);

  const handleManualSave = useCallback(async () => {
    await commitSave(code);
  }, [code, commitSave]);

  const handleBack = useCallback(() => {
    const clearDrafts = () => {
      clearEditorDraft(localScriptId);
      clearEditorDraft(initialScript?.id);
    };
    if (isDirty) {
      showConfirm(
        t('unsavedChangesConfirm'),
        () => {
          clearDrafts();
          onCancel();
        },
        () => {},
        { confirmLabel: t('discardChanges'), variant: 'warning' }
      );
    } else {
      clearDrafts();
      onCancel();
    }
  }, [isDirty, showConfirm, t, onCancel, localScriptId, initialScript?.id]);

  const handleInsertHeader = useCallback(() => {
    if (hasValidMetadata(code)) return;
    const header = buildMetadataHeader(rawDomain, t('untitledScript'), t('customScriptDescription'));
    setCode(`${header}${code}`);
    textareaRef.current?.focus();
  }, [code, rawDomain, t]);

  const handleCopyCode = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setCopied(false);
      }, 1500);
    } catch {
      showToast(t('failedToSave'), 'error');
    }
  }, [code, showToast, t]);

  const handleCodeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Ctrl/Cmd + S to save
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
        return;
      }

      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;

      // Tab / Shift+Tab for 2-space indentation
      if (e.key === 'Tab') {
        e.preventDefault();
        const indent = '  ';

        if (!e.shiftKey && start === end) {
          const nextCode = code.slice(0, start) + indent + code.slice(end);
          setCode(nextCode);
          requestAnimationFrame(() => {
            target.selectionStart = target.selectionEnd = start + indent.length;
          });
          return;
        }

        const lineStart = code.lastIndexOf('\n', start - 1) + 1;
        const blockEnd = code.indexOf('\n', end);
        const lineEnd = blockEnd === -1 ? code.length : blockEnd;
        const selected = code.slice(lineStart, lineEnd);
        const lines = selected.split('\n');

        let deltaStart = 0;
        let deltaEnd = 0;

        const updatedLines = lines.map((line, idx) => {
          if (e.shiftKey) {
            const match = line.match(/^( {1,2}|\t)/);
            if (!match) return line;
            const removedLen = match[0].length;
            if (idx === 0) deltaStart -= removedLen;
            deltaEnd -= removedLen;
            return line.slice(removedLen);
          } else {
            if (idx === 0) deltaStart += indent.length;
            deltaEnd += indent.length;
            return indent + line;
          }
        });

        const nextCode = code.slice(0, lineStart) + updatedLines.join('\n') + code.slice(lineEnd);
        setCode(nextCode);
        requestAnimationFrame(() => {
          target.selectionStart = Math.max(lineStart, start + deltaStart);
          target.selectionEnd = Math.max(lineStart, end + deltaEnd);
        });
        return;
      }

      // Auto-indent on Enter
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const lineStart = code.lastIndexOf('\n', start - 1) + 1;
        const currentLine = code.slice(lineStart, start);
        const indentMatch = currentLine.match(/^\s*/);
        const baseIndent = indentMatch ? indentMatch[0] : '';
        const extraIndent = /[{([]\s*$/.test(currentLine) ? '  ' : '';
        const insertion = `\n${baseIndent}${extraIndent}`;
        e.preventDefault();
        const nextCode = code.slice(0, start) + insertion + code.slice(end);
        setCode(nextCode);
        requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + insertion.length;
        });
      }
    },
    [code, handleManualSave]
  );

  const handleCodeScroll = useCallback((e: React.UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
  }, []);

  const handleRestore = useCallback(() => {
    if (viewingVersion) {
      showConfirm(t('restoreConfirm'), () => {
        setCode(viewingVersion.code);
        setViewingVersion(null);
        setShowHistory(false);
        setPendingReview(null);
      });
    }
  }, [viewingVersion, t, showConfirm]);

  const handleDeleteVersion = useCallback(
    async (e: React.MouseEvent, timestamp: number) => {
      e.stopPropagation();
      const targetId = localScriptId || initialScript?.id;
      if (!targetId) return;
      showConfirm(t('confirmDeleteVersion'), async () => {
        try {
          await deleteScriptVersion(targetId, timestamp);
          setHistoryList((prev) => prev.filter((h) => h.timestamp !== timestamp));
        } catch (err) {
          console.error('[ScriptEditor] Failed to delete version:', err);
          setError(t('failedToSave'));
          setIsMissingKeyError(false);
        }
      });
    },
    [localScriptId, initialScript?.id, t, showConfirm]
  );

  const handleClearAllHistory = useCallback(() => {
    const targetId = localScriptId || initialScript?.id;
    if (!targetId || historyList.length === 0) return;
    showConfirm(t('confirmClearHistory'), async () => {
      try {
        await clearScriptHistory(targetId);
        setHistoryList([]);
        showToast(t('historyCleared'), 'success');
      } catch (err) {
        console.error('[ScriptEditor] Failed to clear history:', err);
        setError(t('failedToSave'));
      }
    });
  }, [localScriptId, initialScript?.id, historyList.length, showConfirm, showToast, t]);

  const quickPresets = useMemo(
    () => [
      { label: t('presetDarkMode'), text: t('presetDarkModePrompt') },
      { label: t('presetHideAds'), text: t('presetHideAdsPrompt') },
      { label: t('presetAutoExpand'), text: t('presetAutoExpandPrompt') },
      { label: t('presetExportData'), text: t('presetExportDataPrompt') }
    ],
    [t]
  );

  const securityColorClass =
    securityReport.riskLevel === 'high'
      ? 'text-rose-600 hover:bg-rose-50'
      : securityReport.riskLevel === 'medium'
        ? 'text-amber-700 hover:bg-amber-50'
        : 'text-emerald-700 hover:bg-emerald-50';

  const headerTitle = displayMeta.name || scriptName || (localScriptId ? t('editorEdit') : t('editorNew'));

  const lineNumbers = useMemo(() => {
    const renderedCount = Math.min(lineCount, MAX_RENDERED_LINE_NUMBERS);
    const nums = new Array<number>(renderedCount);
    for (let i = 0; i < renderedCount; i++) nums[i] = i + 1;
    return nums;
  }, [lineCount]);

  return (
    <div className="flex flex-col h-full bg-white relative overflow-hidden">
      {viewingVersion && (
        <HistoryDiffModal
          title={t('compareChanges')}
          subtitle={`v${viewingVersion.version} • ${formatTimestamp(viewingVersion.timestamp, language)}`}
          oldCode={viewingVersion.code}
          newCode={code}
          actionLabel={t('restoreThis')}
          onAction={handleRestore}
          onClose={() => setViewingVersion(null)}
        />
      )}

      {viewingAIDiff && pendingReview && (
        <HistoryDiffModal
          title={t('aiReviewReady')}
          subtitle={headerTitle}
          oldCode={pendingReview.oldCode}
          newCode={pendingReview.newCode}
          actionLabel={t('aiAcceptSave')}
          onAction={handleAcceptAIReview}
          onClose={() => setViewingAIDiff(false)}
        />
      )}

      {/* Top Toolbar */}
      <div className="px-3 py-2 flex justify-between items-center gap-2 border-b border-slate-200 bg-white z-10 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button type="button"
            onClick={handleBack}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            aria-label={t('cancel')}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-slate-800 truncate">{headerTitle}</span>
              {isDirty && (
                <span className="text-xs text-amber-700 font-medium shrink-0">
                  · {t('unsaved')}
                </span>
              )}
            </div>
            <span className="text-xs text-slate-500 flex items-center gap-1 truncate">
              <Link2 size={16} className="shrink-0" />
              <span className="truncate">{contextDomain}</span>
              {displayMeta.version && (
                <span className="font-mono text-slate-500 shrink-0">v{displayMeta.version}</span>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button type="button"
            onClick={() => setShowSecurityPanel((v) => !v)}
            aria-expanded={showSecurityPanel}
            className={`p-1.5 rounded-lg transition-colors ${
              showSecurityPanel ? 'bg-slate-100 ' : ''
            }${securityColorClass}`}
            title={t('securityCheck')}
            aria-label={t('securityCheck')}
          >
            {securityReport.riskLevel === 'high' ? (
              <AlertTriangle size={16} />
            ) : (
              <Shield size={16} />
            )}
          </button>
          <button type="button"
            onClick={handleCopyCode}
            className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
            title={copied ? t('copied') : t('copyCode')}
            aria-label={t('copyCode')}
          >
            {copied ? <Check size={16} className="text-emerald-700" /> : <Copy size={16} />}
          </button>
          <button type="button"
            onClick={() => setWordWrap((v) => !v)}
            className={`p-1.5 rounded-lg transition-colors ${
              wordWrap
                ? 'text-indigo-600 bg-indigo-50'
                : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50'
            }`}
            title={t('toggleWrap')}
            aria-label={t('toggleWrap')}
          >
            <WrapText size={16} />
          </button>
          {(initialScript || localScriptId) && (
            <>
              <button type="button"
                onClick={() => {
                  const tempScript = createScriptFromCode(code, localScriptId);
                  exportScriptFile(tempScript);
                }}
                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                title={t('exportScript')}
                aria-label={t('exportScript')}
              >
                <Download size={16} />
              </button>
              <button type="button"
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
                className={`p-1.5 rounded-lg transition-colors ${
                  showHistory
                    ? 'text-indigo-600 bg-indigo-50'
                    : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50'
                }`}
                title={t('history')}
                aria-label={t('history')}
              >
                <History size={16} />
              </button>
            </>
          )}
          <button type="button"
            onClick={handleManualSave}
            className="ml-1 bg-indigo-600 text-white px-2.5 py-1.5 rounded-lg text-[13px] font-semibold hover:bg-indigo-700 transition-colors flex items-center gap-1 whitespace-nowrap"
          >
            {saveStatus === 'saved' ? <Check size={16} /> : <Save size={16} />}
            {saveStatus === 'saved' ? t('saved') : t('save')}
          </button>
        </div>
      </div>

      {/* Save error hint (kept next to the save action instead of the AI dock) */}
      {error && (
        <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-100 text-xs text-rose-700 flex items-center gap-1.5 flex-shrink-0">
          <AlertCircle size={16} className="shrink-0" />
          <span className="truncate flex-1">{error}</span>
          {isMissingKeyError && onOpenSettings && (
            <button type="button"
              onClick={onOpenSettings}
              className="text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-0.5 shrink-0"
            >
              <Settings size={16} />
              {t('goToSettings')}
            </button>
          )}
          <button type="button"
            onClick={() => {
              setError(null);
              setIsMissingKeyError(false);
            }}
            className="text-rose-600 hover:text-rose-700 font-bold shrink-0"
            aria-label={t('close')}
          >
            ×
          </button>
        </div>
      )}

      {/* Inline Metadata / Status Bar */}
      <div className="px-3 py-1 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0 truncate">
          {!displayMeta.hasHeader ? (
            <button type="button"
              onClick={handleInsertHeader}
              className="text-amber-700 hover:text-amber-800 flex items-center gap-1 font-medium"
            >
              <FilePlus2 size={16} />
              <span>{t('missingHeaderHint')}</span>
              <span className="underline ml-0.5">{t('insertHeader')}</span>
            </button>
          ) : (
            <span className="tabular-nums truncate">
              {t('matches')}: {displayMeta.matchCount || 1}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5 font-mono tabular-nums text-slate-500 shrink-0">
          <span>
            {lineCount} {t('lines')}
          </span>
          <span>{formatBytes(byteSize)}</span>
        </div>
      </div>

      {/* Inline Security Report Drawer */}
      {showSecurityPanel && (
        <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[13px] flex-shrink-0 max-h-36 overflow-y-auto">
          <div className="flex items-center justify-between mb-1.5">
            <span
              className={`font-semibold flex items-center gap-1 ${
                securityReport.riskLevel === 'high'
                  ? 'text-rose-700'
                  : securityReport.riskLevel === 'medium'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              <Shield size={16} />
              {t('securityCheck')} ·{' '}
              {securityReport.riskLevel === 'high'
                ? t('riskHigh')
                : securityReport.riskLevel === 'medium'
                  ? t('riskMedium')
                  : t('riskLow')}
            </span>
            <button type="button"
              onClick={() => setShowSecurityPanel(false)}
              className="text-slate-500 hover:text-slate-600"
              aria-label={t('close')}
            >
              <X size={16} />
            </button>
          </div>
          {securityReport.permissions.length === 0 ? (
            <p className="text-slate-500 text-xs">{t('noSecurityIssues')}</p>
          ) : (
            <ul className="space-y-1">
              {securityReport.permissions.map((perm, idx) => (
                <li key={idx} className="flex items-start gap-1.5 text-xs text-slate-700">
                  <span
                    className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${
                      perm.level === 'danger'
                        ? 'bg-rose-600'
                        : perm.level === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  <span>{t(perm.descriptionKey as Parameters<typeof t>[0])}</span>
                </li>
              ))}
            </ul>
          )}
          {securityReport.externalDomains.length > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-200/70 text-xs text-slate-500">
              <span className="font-medium text-slate-600">{t('externalDomains')}: </span>
              <span className="font-mono break-all">
                {securityReport.externalDomains.join(', ')}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Read-only AI preview (never overwrites the editor while generating) */}
      {isGenerating && aiPreview && (
        <div className="border-b border-indigo-100 bg-indigo-50/40 flex-shrink-0">
          <div className="px-3 py-1 text-xs font-medium text-indigo-700 flex items-center gap-1.5">
            <Loader2 size={16} className="animate-spin shrink-0" />
            <span>{t('aiPreviewReadonly')}</span>
          </div>
          <pre className="max-h-32 overflow-auto px-3 pb-2 font-mono text-xs leading-4 text-slate-600 whitespace-pre">
            {aiPreview.slice(-4000)}
          </pre>
        </div>
      )}

      {/* Code Editor Surface (Synchronized Gutter + Textarea) */}
      <div className="flex-1 min-h-0 flex bg-white overflow-hidden">
        {!wordWrap && (
          <div
            ref={gutterRef}
            data-testid="line-number-gutter"
            aria-hidden="true"
            className="w-10 py-3 pr-2 text-right font-mono text-[13px] leading-5 text-slate-500 bg-slate-50/70 border-r border-slate-100 select-none overflow-hidden tabular-nums shrink-0"
          >
            {lineNumbers.map((num) => (
              <div key={num}>{num}</div>
            ))}
            {lineCount > MAX_RENDERED_LINE_NUMBERS && <div>…</div>}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className={`flex-1 w-full h-full py-3 px-3 font-mono text-[13px] leading-5 resize-none outline-none text-slate-800 bg-white ${
            wordWrap ? 'whitespace-pre-wrap break-words overflow-y-auto' : 'whitespace-pre overflow-auto'
          }`}
          value={code}
          onChange={(e) => {
            userEditedRef.current = true;
            setCode(e.target.value);
          }}
          onKeyDown={handleCodeKeyDown}
          onScroll={handleCodeScroll}
          spellCheck={false}
          maxLength={MAX_SCRIPT_SIZE}
          aria-label={t('scriptCodeEditor')}
        />
      </div>

      {/* Pending AI Review Bar */}
      {pendingReview && !isGenerating && (
        <div className="px-3 py-2 bg-indigo-50/80 border-t border-indigo-100 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles size={16} className="text-indigo-600 shrink-0" />
            <span className="text-[13px] font-medium text-indigo-900 truncate">
              {t('aiReviewReady')}
            </span>
            <span className="font-mono text-xs tabular-nums shrink-0">
              <span className="text-emerald-700">+{pendingReview.added}</span>{' '}
              <span className="text-rose-600">-{pendingReview.removed}</span>
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button type="button"
              onClick={() => setViewingAIDiff(true)}
              className="px-2 py-1 rounded text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
            >
              <Split size={16} />
              {t('aiDiff')}
            </button>
            <button type="button"
              onClick={handleRevertAIReview}
              className="px-2 py-1 rounded text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 flex items-center gap-1"
            >
              <Undo2 size={16} />
              {t('aiRevert')}
            </button>
            <button type="button"
              onClick={handleAcceptAIReview}
              className="px-2 py-1 rounded text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 flex items-center gap-1"
            >
              <Check size={16} />
              {t('aiAcceptSave')}
            </button>
          </div>
        </div>
      )}

      {/* Docked AI Generation Panel (never overlaps code) */}
      <div className="border-t border-slate-200 bg-slate-50/80 px-3 py-2 flex flex-col gap-1.5 flex-shrink-0">
        {/* Top Row: Mode Switch & Quick Presets */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 shrink-0">
            {(['new', 'update'] as const).map((mode) => {
              const active = mode === 'update' ? effectiveUpdateMode : !effectiveUpdateMode;
              return (
                <button type="button"
                  key={mode}
                  onClick={() => setManualMode(mode)}
                  disabled={isGenerating}
                  className={`px-2 py-0.5 rounded text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-600'
                  }`}
                >
                  {mode === 'new' ? t('modeNew') : t('modeUpdate')}
                </button>
              );
            })}
          </div>

          {!prompt && !isGenerating && !pendingReview && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {quickPresets.map((preset) => (
                <button type="button"
                  key={preset.label}
                  onClick={() => {
                    setPrompt(preset.text);
                    promptRef.current?.focus();
                  }}
                  className="px-2 py-0.5 rounded bg-white border border-slate-200 text-xs text-slate-600 hover:border-indigo-300 hover:text-indigo-600 transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          {isGenerating && (
            <div className="flex items-center gap-1.5 text-xs text-indigo-700 font-medium tabular-nums truncate">
              <Loader2 size={16} className="animate-spin shrink-0" />
              <span className="truncate" aria-live="polite">{genProgress || t('aiGenerating')}</span>
              <span className="text-indigo-400 shrink-0">{elapsedSec}s</span>
            </div>
          )}
        </div>

        {/* Prompt Input Row */}
        <div className="flex items-end gap-1.5">
          <textarea
            ref={promptRef}
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleAIGenerate();
              }
            }}
            placeholder={
              effectiveUpdateMode ? t('promptUpdatePlaceholder') : t('promptPlaceholder')
            }
            disabled={isGenerating}
            maxLength={MAX_PROMPT_LENGTH}
            className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs leading-4 resize-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-400 outline-none transition-all max-h-[72px]"
            aria-label={t('aiPromptInput')}
          />
          {isGenerating ? (
            <button type="button"
              onClick={handleCancelGenerate}
              className="px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-white bg-rose-600 hover:bg-rose-700 transition-colors flex items-center gap-1 shrink-0 h-[30px]"
              aria-label={t('cancelAIGeneration')}
              title={t('aiStop')}
            >
              <Square size={16} fill="currentColor" />
              <span>{t('aiStop')}</span>
            </button>
          ) : (
            <button type="button"
              onClick={handleAIGenerate}
              disabled={!prompt.trim()}
              className="px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 transition-colors flex items-center gap-1 shrink-0 h-[30px]"
              aria-label={t('generateWithAI')}
            >
              <Sparkles size={16} />
              <span>{t('aiGenerate')}</span>
            </button>
          )}
        </div>

        {/* Hint Row */}
        <div className="text-xs text-slate-500 px-0.5 truncate">
          {t('aiShortcutHint')}
        </div>
      </div>

      {/* History Slide-Over Drawer */}
      {showHistory && (
        <div
          role="dialog"
          aria-label={t('history')}
          className="absolute top-0 right-0 bottom-0 w-64 bg-white border-l border-slate-200 shadow-2xl z-20 animate-in slide-in-from-right duration-150 flex flex-col"
        >
          <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
            <h3 className="font-semibold text-xs text-slate-700 flex items-center gap-1.5">
              <Clock size={16} className="text-indigo-600" /> {t('history')}
            </h3>
            <div className="flex items-center gap-1.5">
              {historyList.length > 0 && (
                <button type="button"
                  onClick={handleClearAllHistory}
                  className="text-xs text-rose-600 hover:text-rose-700 font-medium"
                >
                  {t('clearHistory')}
                </button>
              )}
              <button type="button" onClick={() => setShowHistory(false)} aria-label={t('close')}>
                <X size={16} className="text-slate-500 hover:text-slate-600" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {!historyList.length ? (
              <div className="text-center py-10 text-slate-500 text-xs">{t('noHistory')}</div>
            ) : (
              historyList.map((ver, idx) => (
                <div
                  key={`${ver.timestamp}-${idx}`}
                  onClick={() => setViewingVersion(ver)}
                  className="group p-2.5 rounded-lg border border-slate-100 hover:border-indigo-300 hover:bg-indigo-50/60 cursor-pointer transition-colors relative"
                >
                  <div className="flex justify-between items-start gap-2">
                    <span className="text-[13px] font-medium text-slate-700 tabular-nums">
                      {formatTimestamp(ver.timestamp, language)}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      v{ver.version}
                    </span>
                  </div>
                  <div className="mt-1.5 flex justify-between items-center">
                    <span className="text-xs text-indigo-600 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Split size={16} /> {t('compareChanges')}
                    </span>
                    <button type="button"
                      onClick={(e) => handleDeleteVersion(e, ver.timestamp)}
                      className="p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      aria-label={t('deleteVersion')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ScriptEditor;