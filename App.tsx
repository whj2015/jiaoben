import React, { useState, useEffect, useCallback, useRef } from 'react';
import Header from './components/Header';
import ScriptList from './components/ScriptList';
import ScriptEditor from './components/ScriptEditor';
import SettingsView from './components/SettingsView';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastProvider, useToast } from './components/Toast';
import { ViewState, UserScript, GitHubUser } from './types';
import { Eye, AlertTriangle, Loader2 } from 'lucide-react';
import {
  getScripts,
  registerAutoSyncHandler
} from './services/scriptService';
import {
  getGitHubSession, logoutGitHub, isGitHubAuthenticated
} from './services/githubAuth';
import {
  ensureRepoExists, uploadSingleScript, uploadAllScripts,
  deleteScriptFromRepo, toScriptFileName
} from './services/githubRepo';
import { refreshCloudCacheFromRepo } from './services/syncService';
import { LanguageProvider, useTranslation } from './utils/i18n';
import { formatAIProgress } from './utils/aiProgress';
import { AIGenerationProvider, useAIGeneration } from './hooks/useAIGeneration';
import { addCloudScriptName, clearCloudCache, removeCloudScriptName } from './utils/cloudCache';
import { clearEditorDraft } from './utils/editorDraft';

/** 检测当前运行环境是否可用原生用户脚本 API（权限未开或浏览器不支持时为 false） */
const hasUserScriptsApi = (): boolean => {
  if (typeof chrome === 'undefined') return false;
  const api = (chrome as unknown as { userScripts?: { register?: unknown } }).userScripts;
  return Boolean(api && typeof api.register === 'function');
};

const AIGenerationIndicator: React.FC<{ onViewScript?: (scriptId: string | null) => void }> = ({ onViewScript }) => {
  const { status } = useAIGeneration();
  const { t } = useTranslation();
  const [progressWidth, setProgressWidth] = useState(0);

  useEffect(() => {
    if (status.isGenerating) {
      const interval = setInterval(() => {
        setProgressWidth(prev => {
          if (prev >= 90) return prev;
          return prev + Math.random() * 5;
        });
      }, 500);
      return () => clearInterval(interval);
    } else {
      setProgressWidth(0);
    }
  }, [status.isGenerating]);

  if (!status.isGenerating) return null;

  return (
    <div
      role="progressbar"
      aria-label={status.scriptName ? `${status.scriptName}: ${formatAIProgress(t, status)}` : formatAIProgress(t, status)}
      aria-valuetext={formatAIProgress(t, status)}
      aria-live="polite"
      className="fixed bottom-16 left-4 right-4 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-xl shadow-lg overflow-hidden z-50 animate-in slide-in-from-bottom duration-300"
    >
      <div 
        className="absolute inset-0 bg-indigo-500/30 transition-all duration-300"
        style={{ width: `${progressWidth}%` }}
      />
      <div className="relative p-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
            <Loader2 size={16} className="animate-spin" />
          </div>
          <div>
            <p className="text-sm font-medium">{formatAIProgress(t, status)}</p>
            <p className="text-xs text-indigo-200">{status.scriptName}</p>
          </div>
        </div>
        <button type="button"
          onClick={() => onViewScript?.(status.scriptId)}
          className="text-xs bg-white/20 hover:bg-white/30 px-4 py-2 rounded-lg transition-colors font-medium flex items-center gap-1.5"
        >
          <Eye size={16} />
          {t('viewProgress')}
        </button>
      </div>
    </div>
  );
};

const UserScriptsPermissionBanner: React.FC = () => {
  const { t } = useTranslation();
  const [available, setAvailable] = useState<boolean>(() => hasUserScriptsApi());

  if (available) return null;

  return (
    <div
      role="alert"
      className="shrink-0 flex items-start gap-2 px-3 py-2 bg-amber-50 border-b border-amber-200 text-amber-800"
    >
      <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold">{t('devModeTitle')}</p>
        <p className="text-[13px] leading-4 mt-0.5">{t('devModeDesc')}</p>
      </div>
      <button type="button"
        onClick={() => setAvailable(hasUserScriptsApi())}
        className="shrink-0 text-[13px] font-medium px-2 py-1 rounded border border-amber-300 bg-white/70 hover:bg-white transition-colors"
      >
        {t('userScriptsRecheck')}
      </button>
    </div>
  );
};

const MainApp: React.FC = () => {
  const [view, setView] = useState<ViewState>(ViewState.LIST);
  const [editingScript, setEditingScript] = useState<UserScript | null>(null);
  const [gitHubUser, setGitHubUser] = useState<GitHubUser | null>(null);
  const [settingsOrigin, setSettingsOrigin] = useState<ViewState | null>(null);
  const editorDirtyRef = useRef(false);
  const { t } = useTranslation();
  const { showConfirm } = useToast();

  // 自动同步的 GitHub 编排放在调用方，scriptService 不再反向依赖 GitHub 层
  useEffect(() => {
    registerAutoSyncHandler(async (script) => {
      const authenticated = await isGitHubAuthenticated();
      if (!authenticated) {
        console.log('[EdgeGenius] GitHub not authenticated, skipping auto sync');
        return;
      }
      await ensureRepoExists();
      if (script) {
        const result = await uploadSingleScript({ name: script.name, code: script.code });
        if (!result.success) {
          console.warn('[EdgeGenius] Failed to auto sync script:', result.error);
        } else {
          await addCloudScriptName(toScriptFileName(script.name));
        }
        return;
      }
      const result = await uploadAllScripts();
      if (result.errors.length > 0) {
        console.warn('[EdgeGenius] Some scripts failed to auto sync:', result.errors);
      }
      await refreshCloudCacheFromRepo().catch(() => {});
    });
    return () => registerAutoSyncHandler(null);
  }, []);

  useEffect(() => {
    const checkGitHubSession = async () => {
      try {
        const session = await getGitHubSession();
        if (session && session.user) {
          setGitHubUser(session.user);
          // 登录态恢复后拉取一次目录树，刷新列表云徽标缓存
          void refreshCloudCacheFromRepo().catch((error) => {
            console.warn('[EdgeGenius] Failed to refresh cloud cache:', error);
          });
        }
      } catch (error) {
        console.error('Failed to check GitHub session:', error);
      }
    };
    checkGitHubSession();
  }, []);

  const handleEditorDirtyChange = useCallback((dirty: boolean) => {
    editorDirtyRef.current = dirty;
  }, []);

  /** 统一脏检查：有未保存改动时先确认，避免切视图/去设置丢代码 */
  const guardDirty = useCallback((action: () => void) => {
    if (!editorDirtyRef.current) {
      action();
      return;
    }
    showConfirm(
      t('unsavedChangesConfirm'),
      () => {
        // 用户明确选择放弃修改：清掉草稿，避免再次进入编辑器时恢复被放弃的内容
        clearEditorDraft(editingScript?.id ?? null);
        clearEditorDraft(null);
        action();
      },
      () => {},
      { confirmLabel: t('discardChanges'), variant: 'warning' }
    );
  }, [showConfirm, t, editingScript?.id]);

  const handleEdit = (script: UserScript) => { setEditingScript(script); setView(ViewState.EDITOR); };

  const handleSetView = useCallback((newView: ViewState) => {
    const navigate = () => {
      if (newView === ViewState.EDITOR) {
        setEditingScript(null);
        setView(ViewState.EDITOR);
        setSettingsOrigin(null);
        return;
      }
      setSettingsOrigin(view === ViewState.EDITOR && newView === ViewState.SETTINGS ? ViewState.EDITOR : null);
      setView(newView);
    };

    if (view === ViewState.EDITOR) {
      guardDirty(navigate);
    } else {
      navigate();
    }
  }, [guardDirty, view]);

  const openSettingsFromEditor = useCallback(() => {
    guardDirty(() => {
      setSettingsOrigin(ViewState.EDITOR);
      setView(ViewState.SETTINGS);
    });
  }, [guardDirty]);

  const backToEditor = useCallback(() => {
    setSettingsOrigin(null);
    setView(ViewState.EDITOR);
  }, []);

  const handleGitHubLoginSuccess = useCallback(() => {
    const checkSession = async () => {
      try {
        const session = await getGitHubSession();
        if (session && session.user) {
          setGitHubUser(session.user);
          await refreshCloudCacheFromRepo().catch((error) => {
            console.warn('[EdgeGenius] Failed to refresh cloud cache after login:', error);
          });
        }
      } catch (error) {
        console.error('Failed to get GitHub session after login:', error);
      }
    };
    checkSession();
  }, []);

  const handleGitHubLogout = useCallback(async () => {
    try {
      await logoutGitHub();
      await clearCloudCache();
      setGitHubUser(null);
    } catch (error) {
      console.error('Failed to logout from GitHub:', error);
    }
  }, []);

  const handleOpenGitHubSettings = useCallback(() => {
    guardDirty(() => {
      setSettingsOrigin(view === ViewState.EDITOR ? ViewState.EDITOR : null);
      setView(ViewState.SETTINGS);
    });
  }, [guardDirty, view]);

  /** 改名后清理旧云端文件，避免下次同步把旧文件重新导入 */
  const handleRenameCloudCleanup = useCallback(async (previousName: string) => {
    try {
      if (!(await isGitHubAuthenticated())) return;
      const deletion = await deleteScriptFromRepo(previousName);
      if (deletion.success) {
        await removeCloudScriptName(toScriptFileName(previousName));
      } else {
        console.warn('[EdgeGenius] Failed to delete old cloud file after rename:', deletion.error);
      }
    } catch (error) {
      console.warn('[EdgeGenius] Failed to delete old cloud file after rename:', error);
    }
  }, []);

  const handleViewGeneratingScript = useCallback(async (scriptId: string | null) => {
    if (scriptId) {
      try {
        const scripts = await getScripts();
        setEditingScript(scripts.find(s => s.id === scriptId) ?? null);
      } catch (error) {
        console.error('Failed to open generating script:', error);
        setEditingScript(null);
      }
    } else {
      setEditingScript(null);
    }
    setSettingsOrigin(null);
    setView(ViewState.EDITOR);
  }, []);

  return (
    <div className="flex flex-col h-full w-full bg-slate-50 text-slate-800">
      <UserScriptsPermissionBanner />
      <Header 
        currentView={view} 
        setView={handleSetView} 
        gitHubUser={gitHubUser}
        onGitHubLogout={handleGitHubLogout}
        onGitHubSettings={handleOpenGitHubSettings}
      />
      <main className="flex-1 overflow-hidden relative">
        {view === ViewState.LIST && <ScriptList onEdit={handleEdit} />}
        {view === ViewState.EDITOR && (
          <ScriptEditor
            initialScript={editingScript}
            onSave={() => setView(ViewState.LIST)}
            onCancel={() => setView(ViewState.LIST)}
            onOpenSettings={openSettingsFromEditor}
            onDirtyChange={handleEditorDirtyChange}
            onRenameCloudCleanup={handleRenameCloudCleanup}
          />
        )}
        {view === ViewState.SETTINGS && (
          <div className="h-full overflow-y-auto">
            <SettingsView
              gitHubUser={gitHubUser}
              onGitHubLoginSuccess={handleGitHubLoginSuccess}
              onGitHubLogout={handleGitHubLogout}
              onBackToEditor={settingsOrigin === ViewState.EDITOR ? backToEditor : undefined}
            />
          </div>
        )}
      </main>
      {view !== ViewState.EDITOR && <AIGenerationIndicator onViewScript={handleViewGeneratingScript} />}
    </div>
  );
};

export default function App() { 
  return (
    <LanguageProvider>
      <ErrorBoundary>
        <ToastProvider>
          <AIGenerationProvider>
            <MainApp />
          </AIGenerationProvider>
        </ToastProvider>
      </ErrorBoundary>
    </LanguageProvider>
  );
}
