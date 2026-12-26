import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { UserScript } from '../types';
import { getScripts, toggleScript, deleteScript, importScripts, exportBackup } from '../services/scriptService';
import { ToggleLeft, ToggleRight, Edit, Trash2, Box, Upload, Download, Search, Cloud } from 'lucide-react';
import { translateGitHubError, translateGitHubErrorText, useTranslation } from '../utils/i18n';
import { useToast } from './Toast';
import { isGitHubAuthenticated } from '../services/githubAuth';
import { deleteScriptFromRepo, toScriptFileName } from '../services/githubRepo';
import { getCachedCloudFileNames, removeCloudScriptName, subscribeCloudCache } from '../utils/cloudCache';
import { useDebounce } from '../utils/hooks';

interface ScriptListProps {
  onEdit: (script: UserScript) => void;
}

interface ScriptWithCloudStatus extends UserScript {
  isCloudScript?: boolean;
}

/** 异常存储数据兜底：缺失 name/match/description 时不阻塞列表渲染 */
const normalizeScript = (script: Partial<UserScript> | null | undefined): ScriptWithCloudStatus | null => {
  if (!script || typeof script !== 'object') return null;
  return {
    ...(script as UserScript),
    id: typeof script.id === 'string' ? script.id : '',
    name: typeof script.name === 'string' ? script.name : '',
    description: typeof script.description === 'string' ? script.description : '',
    version: typeof script.version === 'string' && script.version ? script.version : '0.1',
    match: Array.isArray(script.match)
      ? script.match.filter((item): item is string => typeof item === 'string')
      : [],
    exclude: Array.isArray(script.exclude) ? script.exclude : [],
    code: typeof script.code === 'string' ? script.code : '',
    enabled: Boolean(script.enabled),
    updatedAt: typeof script.updatedAt === 'number' ? script.updatedAt : 0,
    runAt: script.runAt || 'document-idle'
  };
};

const ScriptList: React.FC<ScriptListProps> = ({ onEdit }) => {
  const [scripts, setScripts] = useState<ScriptWithCloudStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isGitHubAuthed, setIsGitHubAuthed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();
  const { showToast, showConfirmWithOption } = useToast();

  const debouncedSearchQuery = useDebounce(searchQuery, 300);

  const filteredScripts = useMemo(() => {
    if (!debouncedSearchQuery.trim()) {
      return scripts;
    }
    const query = debouncedSearchQuery.toLowerCase();
    return scripts.filter(script => 
      (script.name || '').toLowerCase().includes(query) ||
      (script.description || '').toLowerCase().includes(query) ||
      (Array.isArray(script.match) ? script.match : []).some(m => typeof m === 'string' && m.toLowerCase().includes(query))
    );
  }, [scripts, debouncedSearchQuery]);

  const loadScripts = useCallback(async (silent: boolean = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const rawData = await getScripts();
      const data = (Array.isArray(rawData) ? rawData : [])
        .map((script) => normalizeScript(script))
        .filter((script): script is ScriptWithCloudStatus => script !== null);
      
      const authed = await isGitHubAuthenticated();
      setIsGitHubAuthed(authed);
      
      if (authed && data.length > 0) {
        // 只读本地缓存，不再为每个脚本单独请求 GitHub
        const cloudFiles = await getCachedCloudFileNames();
        setScripts(data.map((script) => ({
          ...script,
          isCloudScript: Boolean(script.name) && cloudFiles.has(toScriptFileName(script.name))
        })));
      } else {
        setScripts(data);
      }
    } catch (err) {
      console.error('[ScriptList] Failed to load scripts:', err);
      setError(t('loadError') + translateGitHubError(t, err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadScripts();
  }, [loadScripts]);

  useEffect(() => subscribeCloudCache(() => {
    void loadScripts(true);
  }), [loadScripts]);

  const handleToggle = useCallback(async (id: string, current: boolean) => {
    try {
      await toggleScript(id, !current);
      await loadScripts();
    } catch (err) {
      console.error('[ScriptList] Failed to toggle script:', err);
      showToast(t('toggleError') + translateGitHubError(t, err), 'error');
    }
  }, [loadScripts, t, showToast]);

  const handleDelete = useCallback(async (e: React.MouseEvent, script: ScriptWithCloudStatus) => {
    e.stopPropagation();
    const scriptName = script.name || t('untitledScript');
    const canDeleteCloud = Boolean(script.isCloudScript && isGitHubAuthed && script.name);
    
    if (canDeleteCloud) {
      showConfirmWithOption(
        t('confirmDelete'),
        t('deleteFromCloud'),
        async (deleteFromCloud: boolean) => {
          try {
            if (deleteFromCloud) {
              // 先删远端；失败时保留本地脚本并提示重试
              const result = await deleteScriptFromRepo(script.name);
              if (!result.success) {
                console.warn('[ScriptList] Failed to delete from cloud:', result.error);
                showToast(
                  t('cloudDeleteFailed') + translateGitHubErrorText(t, result.error || ''),
                  'error'
                );
                return;
              }
              await removeCloudScriptName(toScriptFileName(script.name));
            }
            
            await deleteScript(script.id);
            await loadScripts(true);
            showToast(t('deletedNamed', { name: scriptName }), 'success');
          } catch (err) {
            console.error('[ScriptList] Failed to delete script:', err);
            showToast(t('deleteError') + translateGitHubError(t, err), 'error');
          }
        },
        undefined,
        { confirmLabel: t('delete'), variant: 'danger', title: t('confirmDelete') }
      );
    } else {
      showConfirmWithOption(
        t('confirmDelete'),
        '',
        async () => {
          try {
            await deleteScript(script.id);
            await loadScripts();
            showToast(t('deletedNamed', { name: scriptName }), 'success');
          } catch (err) {
            console.error('[ScriptList] Failed to delete script:', err);
            showToast(t('deleteError') + translateGitHubError(t, err), 'error');
          }
        },
        undefined,
        { confirmLabel: t('delete'), variant: 'danger', title: t('confirmDelete') }
      );
    }
  }, [loadScripts, t, showToast, showConfirmWithOption, isGitHubAuthed]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      try {
        const count = await importScripts(file);
        showToast(t('importSuccess', { count: count.toString() }), 'success');
        await loadScripts();
      } catch (err) {
        console.error('[ScriptList] Import failed:', err);
        showToast(t('importError') + translateGitHubError(t, err), 'error');
      }
    }
  }, [loadScripts, t, showToast]);

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      try {
        const count = await importScripts(e.target.files[0]);
        showToast(t('importSuccess', { count: count.toString() }), 'success');
        await loadScripts();
      } catch (err) {
        console.error('[ScriptList] Import failed:', err);
        showToast(t('importError') + translateGitHubError(t, err), 'error');
      }
    }
  }, [loadScripts, t, showToast]);

  if (loading) return <div className="p-10 text-center text-slate-500 text-sm">{t('loading')}</div>;

  return (
    <div 
      className={`flex flex-col h-full bg-slate-50 transition-colors ${isDragging ? 'bg-indigo-50/50' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="px-4 py-3 bg-white border-b border-slate-200 shadow-sm z-10">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('installedScripts')}</h2>
          <div className="flex gap-2">
            <button type="button" 
              onClick={() => fileInputRef.current?.click()}
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
              title={t('import')}
            >
              <Upload size={16} />
              <input ref={fileInputRef} type="file" accept=".js,.json" className="hidden" onChange={handleFileSelect} />
            </button>
            <button type="button" 
              onClick={() => exportBackup()}
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
              title={t('exportBackup')}
            >
              <Download size={16} />
            </button>
          </div>
        </div>
        
        {scripts.length > 0 && (
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none transition-all bg-slate-50"
            />
          </div>
        )}
      </div>
      
      {error && (
        <div className="mx-4 mt-3 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs">
          {error}
          <button type="button" 
            onClick={() => setError(null)}
            className="ml-2 text-rose-600 hover:text-rose-800 font-bold"
          >
            ×
          </button>
        </div>
      )}
      
      {isDragging && (
        <div className="absolute inset-0 z-50 bg-indigo-500/10 backdrop-blur-sm border-2 border-dashed border-indigo-500 m-4 rounded-xl flex items-center justify-center pointer-events-none">
          <div className="bg-white p-4 rounded-xl shadow-xl flex flex-col items-center text-indigo-600 animate-in fade-in">
            <Upload size={32} className="mb-2" />
            <span className="font-bold text-sm">{t('import')}</span>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {filteredScripts.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 pb-10">
            <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4">
              <Box size={32} className="opacity-50" />
            </div>
            {searchQuery ? (
              <>
                <p className="font-medium text-sm text-slate-600">{t('noSearchResults')}</p>
                <p className="text-xs mt-1 text-slate-500">{t('tryDifferentSearch')}</p>
              </>
            ) : (
              <>
                <p className="font-medium text-sm text-slate-600">{t('noScripts')}</p>
                <p className="text-xs mt-1 text-slate-500">{t('dragDropTip')}</p>
              </>
            )}
          </div>
        ) : (
          filteredScripts.map((script, index) => {
            const displayName = script.name || t('untitledScript');
            const matches = Array.isArray(script.match) ? script.match : [];
            return (
            <div
              key={script.id || `${displayName}-${index}`}
              onClick={() => onEdit(script)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onEdit(script);
                }
              }}
              className="group bg-white p-4 rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-100 transition-all duration-200 cursor-pointer"
            >
              <div className="flex justify-between items-start mb-3">
                <div className="flex-1 min-w-0 pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 
                      className="text-sm font-bold text-slate-800 truncate" 
                      title={displayName}
                    >
                      {displayName}
                    </h3>
                    <span className="bg-slate-100 text-slate-500 text-xs px-1.5 py-0.5 rounded font-mono">v{script.version || '0.1'}</span>
                    {script.isCloudScript && (
                      <span className="flex items-center gap-0.5 text-xs text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded" title={t('cloudScript')}>
                        <Cloud size={16} />
                        <span>{t('cloud')}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 truncate">
                    {script.description || t('noDescription')}
                  </p>
                </div>
                <button type="button" 
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggle(script.id, script.enabled);
                  }}
                  className={`flex-shrink-0 transition-colors ${script.enabled ? 'text-emerald-700 hover:text-emerald-700' : 'text-slate-500 hover:text-slate-500'}`}
                  aria-label={script.enabled ? t('disableScript') : t('enableScript')}
                >
                  {script.enabled ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-50">
                <div className="flex gap-1.5">
                   {matches.slice(0, 2).map((m, i) => (
                     <span key={i} className="text-xs bg-slate-50 text-slate-500 px-2 py-1 rounded border border-slate-100 max-w-[100px] truncate" title={m}>
                       {m}
                     </span>
                   ))}
                   {matches.length > 2 && <span className="text-xs text-slate-500 px-1 py-1">+{matches.length - 2}</span>}
                </div>
                
                <div className="flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button type="button" 
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(script);
                    }}
                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
                    aria-label={t('edit')}
                  >
                    <Edit size={16} />
                  </button>
                  <button type="button" 
                    onClick={(e) => handleDelete(e, script)}
                    className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                    aria-label={t('delete')}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ScriptList;
