import React, { useState, useEffect, useCallback, useRef } from 'react';
import Header from './components/Header';
import ScriptList from './components/ScriptList';
import ScriptEditor from './components/ScriptEditor';
import ErrorBoundary from './components/ErrorBoundary';
import GitHubSync from './components/GitHubSync';
import { ToastProvider, useToast } from './components/Toast';
import { 
  ViewState, UserScript, Language, AIProvider, CustomAIConfig,
  GitHubUser, SyncProgress, SyncResult
} from './types';
import { CheckCircle, Eye, EyeOff, AlertTriangle, Globe, Bot, Database, Upload, Download, Github, Cloud, Key, ExternalLink, Check, X, Loader2, ArrowLeft } from 'lucide-react';
import { 
  getScripts,
  exportBackup, importScripts,
  registerAutoSyncHandler
} from './services/scriptService';
import {
  getStoredDeepSeekKey, setStoredDeepSeekKey,
  getStoredAIProvider, setStoredAIProvider,
  getStoredCustomAIConfig, setStoredCustomAIConfig,
  migrateLegacyAIProvider
} from './services/settingsService';
import { 
  getGitHubSession, logoutGitHub, getStoredToken, loginWithToken, isGitHubAuthenticated
} from './services/githubAuth';
import { 
  checkRepoExists, createScriptRepo, getRepoContents, getFileContent, uploadAllScripts,
  ensureRepoExists, uploadSingleScript, toScriptFileName
} from './services/githubRepo';
import { APP_CONFIG } from './config/appConfig';
import { LanguageProvider, translateGitHubError, translateMessage, useTranslation } from './utils/i18n';
import { parseScriptMetadata } from './domain/metadata';
import { findSyncConflicts, getConflictNames, SyncConflict } from './domain/syncConflict';
import { formatAIProgress } from './utils/aiProgress';
import { AIGenerationProvider, useAIGeneration } from './hooks/useAIGeneration';
import { addCloudScriptName, clearCloudCache, setCloudCacheFromFileNames } from './utils/cloudCache';
import { AppError, ErrorCodes } from './utils/errors';

/** 拉取一次仓库目录树并刷新云徽标缓存；目录树获取放在调用方，utils 只保留纯缓存。 */
const refreshCloudCacheFromRepo = async () => {
  const contents = await getRepoContents('');
  const files = Array.isArray(contents)
    ? contents
        .filter((item) =>
          item.type === 'file' &&
          APP_CONFIG.SCRIPT.VALID_EXTENSIONS.some((ext) => item.name.toLowerCase().endsWith(ext))
        )
        .map((item) => item.name)
    : [];
  return setCloudCacheFromFileNames(files);
};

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
        <button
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
      <button
        onClick={() => setAvailable(hasUserScriptsApi())}
        className="shrink-0 text-[13px] font-medium px-2 py-1 rounded border border-amber-300 bg-white/70 hover:bg-white transition-colors"
      >
        {t('userScriptsRecheck')}
      </button>
    </div>
  );
};

interface SettingsViewProps {
  gitHubUser: GitHubUser | null;
  syncProgress: SyncProgress | null;
  syncResult: SyncResult | null;
  showSyncModal: boolean;
  syncConflicts: SyncConflict[] | null;
  onGitHubLoginSuccess: () => void;
  onGitHubLogout: () => void;
  onStartSync: () => void;
  onCloseSyncModal?: () => void;
  onBackToEditor?: () => void;
  onSyncOverwrite: () => void;
  onSyncSkip: () => void;
  onSyncCancel: () => void;
}

const SettingsView: React.FC<SettingsViewProps> = ({
  gitHubUser,
  syncProgress,
  syncResult,
  showSyncModal,
  syncConflicts,
  onGitHubLoginSuccess,
  onGitHubLogout,
  onStartSync,
  onCloseSyncModal,
  onBackToEditor,
  onSyncOverwrite,
  onSyncSkip,
  onSyncCancel
}) => {
  const [deepseekKey, setDeepseekKey] = useState('');
  const [provider, setProvider] = useState<AIProvider>(AIProvider.DEEPSEEK);
  const [legacyProviderMigrated, setLegacyProviderMigrated] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [gitHubToken, setGitHubToken] = useState('');
  const [showGitHubToken, setShowGitHubToken] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [customConfig, setCustomConfig] = useState<CustomAIConfig>({ apiUrl: '', apiKey: '', model: '' });
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const { t, language, setLanguage } = useTranslation();
  const { showToast } = useToast();

  useEffect(() => {
    getStoredDeepSeekKey().then(setDeepseekKey);
    getStoredAIProvider().then(setProvider);
    getStoredToken().then(token => setGitHubToken(token));
    getStoredCustomAIConfig().then(config => setCustomConfig(config));
    migrateLegacyAIProvider().then((migrated) => {
      if (migrated) setLegacyProviderMigrated(true);
    });
  }, []);

  const handleSaveKeys = async () => {
    setSaveStatus('saving');
    await setStoredDeepSeekKey(deepseekKey.trim());
    await setStoredAIProvider(provider);
    await setStoredCustomAIConfig(customConfig);
    setTimeout(() => {
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2000);
    }, 500);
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

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      try {
        const count = await importScripts(e.target.files[0]);
        showToast(t('importSuccess', { count: String(count) }), 'success');
      } catch(err) { 
        showToast(t('importError') + translateMessage(t, err instanceof Error ? err.message : String(err)), 'error'); 
      }
    }
  };

  return (
    <div className="p-4 space-y-4 pb-10">
      {onBackToEditor && (
        <button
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
              <button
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
                    type={showKey ? "text" : "password"}
                    value={customConfig.apiKey}
                    onChange={(e) => setCustomConfig({ ...customConfig, apiKey: e.target.value })}
                    placeholder={t('apiKeyPlaceholder')}
                    className="w-full pl-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none"
                  />
                  <button onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600">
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
                   type={showKey ? "text" : "password"}
                   value={deepseekKey}
                   onChange={(e) => setDeepseekKey(e.target.value)}
                   placeholder={t('deepseekKeyPlaceholder')}
                   className="w-full pl-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none transition-all"
                 />
                 <button onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600">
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
            <button
              onClick={handleSaveKeys}
              disabled={saveStatus === 'saving'}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-all ${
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
                <button
                  onClick={onGitHubLogout}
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
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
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
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={onSyncOverwrite}
                      className="flex-1 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[13px] font-semibold transition-colors"
                    >
                      {t('syncConflictOverwrite')}
                    </button>
                    <button
                      onClick={onSyncSkip}
                      className="flex-1 py-2 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-[13px] font-medium transition-colors"
                    >
                      {t('syncConflictSkip')}
                    </button>
                    <button
                      onClick={onSyncCancel}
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
                  onRetry={onStartSync}
                  onClose={onCloseSyncModal}
                />
              ) : (
                <button
                  onClick={onStartSync}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white rounded-lg text-sm font-medium transition-all shadow-sm"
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
                  <label className="text-xs text-slate-500">Personal Access Token</label>
                  <a
                    href="https://github.com/settings/tokens/new?description=EdgeGenius%20%E8%84%9A%E6%9C%AC%E5%90%8C%E6%AD%A5&scopes=repo,user"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-indigo-600 hover:underline flex items-center gap-0.5"
                  >
                    创建 Token <ExternalLink size={16} />
                  </a>
                </div>
                <div className="relative">
                  <input
                    type={showGitHubToken ? "text" : "password"}
                    value={gitHubToken}
                    onChange={(e) => setGitHubToken(e.target.value)}
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                    className="w-full px-3 pr-10 py-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none font-mono"
                  />
                  <button 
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
                <span>需要勾选 repo 和 user 权限</span>
              </div>

              <button
                onClick={handleGitHubLogin}
                disabled={!gitHubToken.trim() || isValidating}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isValidating ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>验证中...</span>
                  </>
                ) : (
                  <>
                    <Github size={16} />
                    <span>连接 GitHub</span>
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
          <button onClick={() => exportBackup()} className="flex-1 py-2.5 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-all">
            <Download size={16} /> {t('exportBackup')}
          </button>
          <button onClick={() => fileInputRef.current?.click()} className="flex-1 py-2.5 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-all">
            <Upload size={16} /> {t('import')}
          </button>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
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

const MainApp: React.FC = () => {
  const [view, setView] = useState<ViewState>(ViewState.LIST);
  const [editingScript, setEditingScript] = useState<UserScript | null>(null);
  const [gitHubUser, setGitHubUser] = useState<GitHubUser | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[] | null>(null);
  const cloudFilesRef = useRef<Array<{ name: string; path: string; code: string }>>([]);
  const cloudErrorsRef = useRef<string[]>([]);
  const repoCreatedRef = useRef(false);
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
    showConfirm(t('unsavedChangesConfirm'), action, () => {}, {
      confirmLabel: t('discardChanges'),
      variant: 'warning'
    });
  }, [showConfirm, t]);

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
      setSyncProgress(null);
      setSyncResult(null);
      setSyncConflicts(null);
      setShowSyncModal(false);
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

  const applySync = useCallback(async (overwriteConflicts: boolean, conflicts: SyncConflict[]) => {
    let imported = 0;
    let uploaded = 0;
    let skipped = 0;
    const errors: string[] = [...cloudErrorsRef.current];
    const skipNames = overwriteConflicts ? new Set<string>() : getConflictNames(conflicts);

    try {
      const { importScriptToLocal } = await import('./services/scriptImport');

      setSyncProgress({ phase: 'importing', current: 0, total: cloudFilesRef.current.length, message: t('gitHubImporting') });

      for (let i = 0; i < cloudFilesRef.current.length; i += 1) {
        const file = cloudFilesRef.current[i];
        const name = (parseScriptMetadata(file.code).name || '').trim();
        if (name && skipNames.has(name)) {
          skipped += 1;
          errors.push(`${file.name}: ${t('syncConflictSkipped')}`);
          continue;
        }

        setSyncProgress(prev => prev ? { ...prev, current: i + 1, currentFile: file.name } : null);
        try {
          await importScriptToLocal(file.code, file.name, true);
          imported += 1;
        } catch (err) {
          skipped += 1;
          errors.push(`${file.name}: ${translateGitHubError(t, err)}`);
        }
      }

      setSyncConflicts(null);
      setSyncProgress({
        phase: 'uploading',
        current: 0,
        total: 0,
        message: t('gitHubUploadingScripts')
      });

      const uploadResult = await uploadAllScripts();
      uploaded = uploadResult.uploaded;
      errors.push(...uploadResult.errors);
      await refreshCloudCacheFromRepo().catch(() => {});

      setSyncProgress({ phase: 'completed', current: 1, total: 1 });
      setSyncResult({
        success: errors.length === 0,
        imported,
        uploaded,
        skipped,
        errors,
        repoCreated: repoCreatedRef.current
      });
    } catch (error) {
      const errorMsg = translateGitHubError(t, error);
      setSyncConflicts(null);
      setSyncProgress({ phase: 'error', current: 0, total: 0, message: errorMsg });
      setSyncResult({
        success: false,
        imported,
        uploaded,
        skipped,
        errors: [...errors, errorMsg],
        repoCreated: repoCreatedRef.current
      });
    }
  }, [t]);

  const startSync = useCallback(async () => {
    if (!gitHubUser) return;

    setShowSyncModal(true);
    setSyncConflicts(null);
    setSyncProgress({ phase: 'checking', current: 0, total: 0, message: t('gitHubCheckingRepo') });
    setSyncResult(null);
    cloudFilesRef.current = [];
    cloudErrorsRef.current = [];
    repoCreatedRef.current = false;

    try {
      let repo = await checkRepoExists();
      
      if (!repo) {
        setSyncProgress({ phase: 'checking', current: 0, total: 1, message: t('gitHubCreatingRepo') });
        repo = await createScriptRepo();
        repoCreatedRef.current = true;
      }

      const contents = await getRepoContents('');
      const validExts = ['.js', '.ts', '.mjs'];
      const scriptFiles = Array.isArray(contents)
        ? contents.filter(c => c.type === 'file' && validExts.some(ext => c.name.toLowerCase().endsWith(ext)))
        : [];

      if (scriptFiles.length > 0) {
        setSyncProgress({ 
          phase: 'downloading', 
          current: 0, 
          total: scriptFiles.length, 
          message: t('gitHubDownloading') 
        });

        for (let i = 0; i < scriptFiles.length; i++) {
          const file = scriptFiles[i];
          setSyncProgress(prev => prev ? { 
            ...prev, 
            current: i + 1, 
            currentFile: file.name 
          } : null);

          try {
            const code = await getFileContent(file.path);
            if (code) {
              cloudFilesRef.current.push({ name: file.name, path: file.path, code });
            } else {
              cloudErrorsRef.current.push(`${file.name}: ${t('gitHubDownloadFailed')}`);
            }
          } catch (err) {
            cloudErrorsRef.current.push(`${file.name}: ${translateGitHubError(t, err)}`);
          }
        }
      }

      // 下载阶段已拿到完整目录，同步更新云徽标缓存
      await setCloudCacheFromFileNames(cloudFilesRef.current.map((file) => file.name));

      // 云端按 @name 会覆盖本地脚本时，先给冲突预览，不静默覆盖
      const localScripts = await getScripts();
      const conflicts = findSyncConflicts(cloudFilesRef.current, localScripts);
      if (conflicts.length > 0) {
        setSyncConflicts(conflicts);
        setSyncProgress({ phase: 'checking', current: 0, total: conflicts.length, message: t('syncConflictTitle') });
        return;
      }

      await applySync(true, []);
    } catch (error) {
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
  }, [gitHubUser, t, applySync]);

  const closeSyncModal = useCallback(() => {
    setShowSyncModal(false);
    setSyncProgress(null);
    setSyncResult(null);
    setSyncConflicts(null);
  }, []);

  const handleSyncOverwrite = useCallback(() => {
    void applySync(true, syncConflicts || []);
  }, [applySync, syncConflicts]);

  const handleSyncSkip = useCallback(() => {
    void applySync(false, syncConflicts || []);
  }, [applySync, syncConflicts]);

  const handleSyncCancel = useCallback(() => {
    closeSyncModal();
  }, [closeSyncModal]);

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
          />
        )}
        {view === ViewState.SETTINGS && (
          <div className="h-full overflow-y-auto">
            <SettingsView 
              gitHubUser={gitHubUser}
              syncProgress={syncProgress}
              syncResult={syncResult}
              showSyncModal={showSyncModal}
              syncConflicts={syncConflicts}
              onGitHubLoginSuccess={handleGitHubLoginSuccess}
              onGitHubLogout={handleGitHubLogout}
              onStartSync={startSync}
              onCloseSyncModal={closeSyncModal}
              onBackToEditor={settingsOrigin === ViewState.EDITOR ? backToEditor : undefined}
              onSyncOverwrite={handleSyncOverwrite}
              onSyncSkip={handleSyncSkip}
              onSyncCancel={handleSyncCancel}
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