import React from 'react';
import { ViewState, GitHubUser } from '../types';
import { ScrollText, Settings, Plus } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import GitHubUserStatus from './GitHubUserStatus';

interface HeaderProps {
  currentView: ViewState;
  setView: (view: ViewState) => void;
  gitHubUser: GitHubUser | null;
  onGitHubLogout: () => void;
  onGitHubSettings?: () => void;
}

const Header: React.FC<HeaderProps> = ({ currentView, setView, gitHubUser, onGitHubLogout, onGitHubSettings }) => {
  const { t } = useTranslation();

  return (
    <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-slate-200 px-4 py-3 flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shadow-indigo-200 shadow-md">
          <span className="text-white font-extrabold text-sm tracking-tighter">EG</span>
        </div>
        <h1 className="font-bold text-slate-800 tracking-tight text-sm">{t('appTitle')}</h1>
      </div>
      
      <div className="flex items-center gap-3">
        <nav className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
          <button type="button"
            onClick={() => setView(ViewState.LIST)}
            aria-current={currentView === ViewState.LIST ? 'page' : undefined}
            className={`flex items-center justify-center w-8 h-8 rounded-md transition-all duration-200 ${
              currentView === ViewState.LIST 
                ? 'bg-white text-indigo-600 shadow-sm font-medium' 
                : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'
            }`}
            title={t('navMyScripts')}
          >
            <ScrollText size={16} strokeWidth={2.5} />
          </button>
          <button type="button"
            onClick={() => setView(ViewState.EDITOR)}
            className={`flex items-center justify-center gap-1 h-8 px-2.5 rounded-md transition-all duration-200 text-xs font-semibold ${
              currentView === ViewState.EDITOR 
                ? 'bg-white text-indigo-600 shadow-sm' 
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
            title={t('navNewScript')}
          >
            <Plus size={16} strokeWidth={2.5} />
            <span>{t('navNewScript')}</span>
          </button>
          <button type="button"
            onClick={() => setView(ViewState.SETTINGS)}
            aria-current={currentView === ViewState.SETTINGS ? 'page' : undefined}
            className={`flex items-center justify-center w-8 h-8 rounded-md transition-all duration-200 ${
              currentView === ViewState.SETTINGS 
                ? 'bg-white text-indigo-600 shadow-sm font-medium' 
                : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'
            }`}
            title={t('navSettings')}
          >
            <Settings size={16} strokeWidth={2.5} />
          </button>
        </nav>

        {gitHubUser && (
          <GitHubUserStatus user={gitHubUser} onLogout={onGitHubLogout} onOpenSettings={onGitHubSettings} />
        )}
      </div>
    </header>
  );
};

export default Header;
