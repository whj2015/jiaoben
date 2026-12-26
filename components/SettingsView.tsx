import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AIProvider, CustomAIConfig, GitHubUser, Language } from '../types';
import {
  CheckCircle,
  Eye,
  EyeOff,
  AlertTriangle,
  Globe,
  Bot,
  Database,
  Upload,
  Download,
  Github,
  Cloud,
  Key,
  ExternalLink,
  Check,
  X,
  Loader2,
  ArrowLeft,
  Copy,
  Puzzle
} from 'lucide-react';
import { exportBackup, importScripts } from '../services/scriptService';
import {
  getStoredDeepSeekKey,
  setStoredDeepSeekKey,
  getStoredAIProvider,
  setStoredAIProvider,
  getStoredCustomAIConfig,
  setStoredCustomAIConfig,
  migrateLegacyAIProvider
} from '../services/settingsService';
import { getStoredToken, loginWithToken } from '../services/githubAuth';
import { isAllowedCustomApiUrl } from '../services/ai/http';
import {
  copyTextToClipboard,
  getExtensionId,
  openExtensionManagementPageFor
} from '../services/extensionManagement';
import { translateError, translateGitHubError, useTranslation } from '../utils/i18n';
import { AppError, ErrorCodes } from '../utils/errors';
import { diffLines } from '../utils/simpleDiff';
import { SyncConflict } from '../domain/syncConflict';
import { useGitHubSync } from '../hooks/useGitHubSync';
import { useToast } from './Toast';
import GitHubSync from './GitHubSync';

const MAX_CONFLICT_DIFF_LINES = 40;

const ConflictDiffPreview: React.FC<{ conflict: SyncConflict }> = ({ conflict }) => {
  const previewLines = useMemo(() => {
    const lines = diffLines(conflict.localCode, conflict.cloudCode);
    return lines.filter((line) => line.added || line.removed).slice(0, MAX_CONFLICT_DIFF_LINES);
  }, [conflict.localCode, conflict.cloudCode]);

  if (previewLines.length === 0) return null;

  return (
    <pre
      className="mt-1.5 max-h-40 overflow-auto rounded bg-slate-900/95 p-2 text-[11px] leading-4 font-mono"
      data-testid="sync-conflict-diff"
    >
      {previewLines.map((line, index) => (
        <div key={index} className={line.added ? 'text-emerald-300' : 'text-rose-300'}>
          {line.added ? '+' : '-'} {line.value}
        </div>
      ))}
    </pre>
  );
};

export interface SettingsViewProps {
  gitHubUser: GitHubUser | null;
  onGitHubLoginSuccess: () => void;
  onGitHubLogout: () => void;
  onBackToEditor?: () => void;
}

const SettingsView: React.FC<SettingsViewProps> = ({
  gitHubUser,
  onGitHubLoginSuccess,
  onGitHubLogout,
  onBackToEditor
}) => {
  const [deepseekKey, setDeepseekKey] = useState('');
  const [provider, setProvider] = useState<AIProvider>(AIProvider.DEEPSEEK);
  const [legacyProviderMigrated, setLegacyProviderMigrated] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [credentialsLoaded, setCredentialsLoaded] = useState(false);
  const [gitHubToken, setGitHubToken] = useState('');
  const [showGitHubToken, setShowGitHubToken] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [customConfig, setCustomConfig] = useState<CustomAIConfig>({ apiUrl: '', apiKey: '', model: '' });
  const [extensionId] = useState(() => getExtensionId());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevGitHubUserRef = useRef<GitHubUser | null>(gitHubUser);
  const gitHubUserRef = useRef<GitHubUser | null>(gitHubUser);
  gitHubUserRef.current = gitHubUser;
  const { t, language, setLanguage } = useTranslation();
  const { showToast } = useToast();
  const {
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
  } = useGitHubSync();

  const clearSaveTimers = () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadSettings = async () => {
      try {
        const [key, storedProvider, token, config, migrated] = await Promise.all([
          getStoredDeepSeekKey(),
          getStoredAIProvider(),
          getStoredToken().catch(() => ''),
          getStoredCustomAIConfig(),
          migrateLegacyAIProvider()
        ]);
        if (cancelled) return;
        setDeepseekKey(key);
        setProvider(storedProvider);
        if (gitHubUserRef.current) setGitHubToken(token);
        setCustomConfig(config);
        if (migrated) setLegacyProviderMigrated(true);
      } catch (error) {
        console.error('[SettingsView] Failed to load settings:', error);
      } finally {
        if (!cancelled) setCredentialsLoaded(true);
      }
    };

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      clearSaveTimers();
    };
  }, []);

  // 从头部菜单登出时设置页仍挂载，需要清空 PAT 输入并复位同步状态
  useEffect(() => {
    if (!gitHubUser && prevGitHubUserRef.current) {
      setGitHubToken('');
      setLoginError(null);
      resetSync();
    }
    prevGitHubUserRef.current = gitHubUser;
  }, [gitHubUser, resetSync]);

  const handleSaveKeys = async () => {
    if (!credentialsLoaded || saveStatus === 'saving') return;

    if (
      provider === AIProvider.CUSTOM &&
      customConfig.apiUrl.trim() &&
      !isAllowedCustomApiUrl(customConfig.apiUrl)
    ) {
      showToast(t('customApiUrlInvalid'), 'error');
      return;
    }

    clearSaveTimers();
    setSaveStatus('saving');

    try {
      // 只写当前 provider 对应的凭据，避免用未编辑的空值覆盖另一组配置
      if (provider === AIProvider.CUSTOM) {
        await setStoredCustomAIConfig(customConfig);
      } else {
        await setStoredDeepSeekKey(deepseekKey.trim());
      }
      await setStoredAIProvider(provider);

      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        setSaveStatus('saved');
        resetTimerRef.current = setTimeout(() => {
          resetTimerRef.current = null;
          setSaveStatus('idle');
        }, 2000);
      }, 500);
    } catch (error) {
      console.error('[SettingsView] Failed to save settings:', error);
      setSaveStatus('idle');
      showToast(t('failedToSave'), 'error');
    }
  };

  const handleGitHubLogin = async () => {
    if (!gitHubToken.trim()) {
      setLoginError(t('gitHubTokenEmpty'));
      return;
    }

    setIsValidating(true);
    setLoginError(null);

    try {
      await loginWithToken(gitHubToken.trim());
      onGitHubLoginSuccess();
    } catch (err) {
      if (err instanceof AppError && err.code === ErrorCodes.AUTH_ERROR) {
        setLoginError(t('gitHubTokenInvalid'));
      } else {
        setLoginError(translateGitHubError(t, err));
      }
    } finally {
      setIsValidating(false);
    }
  };

  const handleGitHubLogout = () => {
    setGitHubToken('');
    setLoginError(null);
    resetSync();
    onGitHubLogout();
  };

  const handleCopyExtensionId = async () => {
    if (!extensionId) return;
    try {
      await copyTextToClipboard(extensionId);
      showToast(t('extensionIdCopied'), 'success');
    } catch {
      showToast(t('copyFailed'), 'error');
    }
  };

  const handleOpenExtensionManagement = async () => {
    if (!extensionId) return;
    try {
      const result = await openExtensionManagementPageFor(extensionId);
      if (result === 'copied') {
        showToast(t('extensionLinkCopied'), 'success');
      }
    } catch {
      showToast(t('copyFailed'), 'error');
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const count = await importScripts(file);
      showToast(t('importSuccess', { count: String(count) }), 'success');
    } catch (err) {
      showToast(t('importError') + translateError(t, err), 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="p-4 space-y-4 pb-10">
      {onBackToEditor && (
        <button type="button"
          onClick={onBackToEditor}
          className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
        >
          <ArrowLeft size={16} />
          {t('backToEditor')}
        </button>
      )}
      <h2 className="text-xl font-bold text-slate-800 mb-2">{t('settingsTitle')}</h2>

      {/* AI Config Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <Bot size={18} className="text-indigo-600" />
          <h3 className="font-bold text-sm text-slate-700">{t('aiProvider')}</h3>
        </div>
        <div className="p-4">
          <div className="flex gap-2 p-1 bg-slate-100 rounded-lg mb-4">
            {[AIProvider.DEEPSEEK, AIProvider.CUSTOM].map((p) => (
              <button type="button"
                key={p}
                onClick={() => setProvider(p)}
                className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${
                  provider === p ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {p === AIProvider.DEEPSEEK ? 'DeepSeek' : t('customAI')}
              </button>
            ))}
          </div>

          {provider === AIProvider.CUSTOM ? (
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-500 mb-1 block">{t('customApiUrl')}</label>
                <input
                  type="text"
                  value={customConfig.apiUrl}
                  onChange={(e) => setCustomConfig({ ...customConfig, apiUrl: e.target.value })}
                  placeholder="https://api.example.com/v1/chat/completions"
                  className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-1 block">{t('customApiKey')}</label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={customConfig.apiKey}
                    onChange={(e) => setCustomConfig({ ...customConfig, apiKey: e.target.value })}
                    placeholder={t('apiKeyPlaceholder')}
                    className="w-full pl-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none"
                  />
                  <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600">
                    {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-1 block">{t('customModel')}</label>
                <input
                  type="text"
                  value={customConfig.model}
                  onChange={(e) => setCustomConfig({ ...customConfig, model: e.target.value })}
                  placeholder="gpt-3.5-turbo / gpt-4 / claude-3-opus"
                  className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none"
                />
              </div>
              <div className="p-2.5 bg-purple-50 rounded-lg border border-purple-100">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-purple-700">{t('customAIFormat')}</span>
                </div>
                <p className="text-xs text-purple-600">{t('customAIGuide')}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {legacyProviderMigrated && (
                <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200 flex items-start gap-2">
                  <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-800 leading-4">{t('providerMigratedHint')}</p>
                </div>
              )}
              {!deepseekKey.trim() && (
                <div className="p-2.5 bg-blue-50 rounded-lg border border-blue-100 flex items-start gap-2">
                  <Key size={16} className="text-blue-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-blue-700 leading-4">{t('deepseekKeyRequiredHint')}</p>
                </div>
              )}
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={deepseekKey}
                  onChange={(e) => setDeepseekKey(e.target.value)}
                  placeholder={t('deepseekKeyPlaceholder')}
                  className="w-full pl-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none transition-all"
                />
                <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600">
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <div className="p-2.5 bg-emerald-50 rounded-lg border border-emerald-100 flex items-center justify-between">
                <p className="text-xs text-emerald-700">{t('deepseekKeyGuide')}</p>
                <a
                  href="https://platform.deepseek.com/api_keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-emerald-700 hover:underline flex items-center gap-0.5 shrink-0 ml-2"
                >
                  {t('getKey')} <ExternalLink size={16} />
                </a>
              </div>
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button type="button"
              onClick={handleSaveKeys}
              disabled={!credentialsLoaded || saveStatus === 'saving'}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                saveStatus === 'saved' ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white hover:bg-indigo-700'
              }`}
            >
              {saveStatus === 'saved' ? <CheckCircle size={16} /> : t('saveKey')}
            </button>
          </div>
        </div>
      </div>

      {/* GitHub Section */}
      {gitHubUser ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
            <Cloud size={18} className="text-indigo-600" />
            <h3 className="font-bold text-sm text-slate-700">{t('gitHubSync')}</h3>
          </div>
          <div className="p-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <img
                    src={gitHubUser.avatar_url}
                    alt={gitHubUser.login}
                    className="w-10 h-10 rounded-full border-2 border-slate-200"
                  />
                  <div>
                    <p className="text-sm font-medium text-slate-800">{gitHubUser.name || gitHubUser.login}</p>
                    <p className="text-xs text-slate-500">@{gitHubUser.login}</p>
                  </div>
                </div>
                <button type="button"
                  onClick={handleGitHubLogout}
                  className="text-xs text-rose-600 hover:text-rose-600 font-medium px-2 py-1 hover:bg-rose-50 rounded"
                >
                  {t('logout')}
                </button>
              </div>

              {syncConflicts && syncConflicts.length > 0 ? (
                <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-amber-800">{t('syncConflictTitle')}</p>
                      <p className="text-[13px] text-amber-700 leading-4">{t('syncConflictDesc')}</p>
                    </div>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1.5">
                    {syncConflicts.map((conflict) => (
                      <div key={conflict.fileName} className="bg-white rounded-md border border-amber-100 px-2 py-1.5">
                        <p className="text-[13px] font-medium text-slate-700 truncate" title={conflict.name}>
                          {conflict.name}
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {t('syncConflictMeta', {
                            local: conflict.localVersion,
                            cloud: conflict.cloudVersion,
                            added: String(conflict.added),
                            removed: String(conflict.removed)
                          })}
                        </p>
                        <ConflictDiffPreview conflict={conflict} />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button type="button"
                      onClick={() => { void overwriteConflicts(); }}
                      disabled={isSyncing}
                      className="flex-1 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[13px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {t('syncConflictOverwrite')}
                    </button>
                    <button type="button"
                      onClick={() => { void skipConflicts(); }}
                      disabled={isSyncing}
                      className="flex-1 py-2 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-[13px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {t('syncConflictSkip')}
                    </button>
                    <button type="button"
                      onClick={cancelSync}
                      className="px-2.5 py-2 rounded-lg text-slate-500 hover:text-slate-700 text-[13px] transition-colors"
                    >
                      {t('syncConflictCancel')}
                    </button>
                  </div>
                </div>
              ) : syncProgress && showSyncModal ? (
                <GitHubSync
                  progress={syncProgress}
                  result={syncResult || undefined}
                  onRetry={() => { void startSync(); }}
                  onClose={closeSyncModal}
                />
              ) : (
                <button type="button"
                  onClick={() => { void startSync(); }}
                  disabled={isSyncing}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white rounded-lg text-sm font-medium transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Cloud size={16} />
                  <span>{t('startSync')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
            <Github size={18} className="text-slate-700" />
            <h3 className="font-bold text-sm text-slate-700">{t('gitHubSync')}</h3>
          </div>
          <div className="p-4">
            <div className="mb-3 p-3 bg-blue-50 rounded-lg border border-blue-100">
              <div className="flex items-start gap-2">
                <Key size={16} className="text-blue-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-blue-700 font-medium mb-1">{t('gitHubTokenRequired')}</p>
                  <p className="text-xs text-blue-600">
                    {t('gitHubTokenDesc')}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-500">{t('personalAccessToken')}</label>
                  <a
                    href="https://github.com/settings/tokens/new?description=EdgeGenius%20%E8%84%9A%E6%9C%AC%E5%90%8C%E6%AD%A5&scopes=repo,user"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-indigo-600 hover:underline flex items-center gap-0.5"
                  >
                    {t('createToken')} <ExternalLink size={16} />
                  </a>
                </div>
                <div className="relative">
                  <input
                    type={showGitHubToken ? 'text' : 'password'}
                    value={gitHubToken}
                    onChange={(e) => setGitHubToken(e.target.value)}
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                    className="w-full px-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none font-mono"
                  />
                  <button type="button"
                    onClick={() => setShowGitHubToken(!showGitHubToken)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600"
                  >
                    {showGitHubToken ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {loginError && (
                <p className="text-xs text-rose-600 flex items-center gap-1">
                  <X size={16} /> {loginError}
                </p>
              )}

              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Check size={16} className="text-emerald-700" />
                <span>{t('tokenScopeHint')}</span>
              </div>

              <button type="button"
                onClick={handleGitHubLogin}
                disabled={!gitHubToken.trim() || isValidating}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isValidating ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>{t('verifying')}</span>
                  </>
                ) : (
                  <>
                    <Github size={16} />
                    <span>{t('connectGitHub')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100">
              <p className="text-xs text-slate-500 text-center">
                {t('gitHubConnectDesc')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Data Management */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <Database size={18} className="text-teal-600" />
          <h3 className="font-bold text-sm text-slate-700">{t('dataManagement')}</h3>
        </div>
        <div className="p-4 flex gap-3">
          <button type="button" onClick={() => exportBackup()} className="flex-1 py-2.5 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-all">
            <Download size={16} /> {t('exportBackup')}
          </button>
          <button type="button" onClick={() => fileInputRef.current?.click()} className="flex-1 py-2.5 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-all">
            <Upload size={16} /> {t('import')}
          </button>
          <input ref={fileInputRef} type="file" accept=".js,.json" className="hidden" onChange={handleImport} />
        </div>
      </div>

      {/* Language */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <Globe size={18} className="text-blue-600" />
          <h3 className="font-bold text-sm text-slate-700">{t('language')}</h3>
        </div>
        <div className="p-4">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none bg-white"
          >
            <option value={Language.EN}>English</option>
            <option value={Language.ZH_CN}>简体中文</option>
            <option value={Language.JA}>日本語</option>
            <option value={Language.ES}>Español</option>
          </select>
        </div>
      </div>

      {/* Extension & Debug */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <Puzzle size={18} className="text-violet-600" />
          <h3 className="font-bold text-sm text-slate-700">{t('extensionDebug')}</h3>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <span id="extension-id-label" className="text-xs text-slate-500 mb-1 block">
              {t('extensionIdLabel')}
            </span>
            <div className="flex items-center gap-2" role="group" aria-labelledby="extension-id-label">
              <code
                data-testid="extension-id"
                className="flex-1 min-w-0 truncate px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                title={extensionId || t('extensionIdUnavailable')}
              >
                {extensionId || t('extensionIdUnavailable')}
              </code>
              <button
                type="button"
                onClick={() => { void handleCopyExtensionId(); }}
                disabled={!extensionId}
                aria-label={t('copyExtensionId')}
                title={t('copyExtensionId')}
                className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Copy size={16} />
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { void handleOpenExtensionManagement(); }}
            disabled={!extensionId}
            aria-label={t('openExtensionManagement')}
            className="w-full flex items-center justify-center gap-2 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ExternalLink size={16} />
            <span>{t('openExtensionManagement')}</span>
          </button>
          <p className="text-xs text-slate-500 leading-4">{t('extensionDebugDesc')}</p>
        </div>
      </div>

      <div className="p-3 bg-amber-50 rounded-lg border border-amber-100 flex gap-2 items-start">
        <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-[13px] font-bold text-amber-700">{t('devModeTitle')}</p>
          <p className="text-xs text-amber-700 leading-4">{t('devModeDesc')}</p>
        </div>
      </div>
    </div>
  );
};

export default SettingsView;
