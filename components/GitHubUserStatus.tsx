import React, { useState, useRef, useEffect } from 'react';
import { GitHubUser } from '../types';
import { useTranslation } from '../utils/i18n';
import { ChevronDown, User, Github, LogOut, X, Settings } from 'lucide-react';

interface GitHubUserStatusProps {
  user: GitHubUser;
  onLogout: () => void;
  onOpenSettings?: () => void;
}

const safeHttpUrl = (url?: string): string | undefined => {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
};

const GitHubUserStatus: React.FC<GitHubUserStatusProps> = ({ user, onLogout, onOpenSettings }) => {
  const { t } = useTranslation();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const cancelLogoutButtonRef = useRef<HTMLButtonElement | null>(null);
  const safeAvatarUrl = safeHttpUrl(user.avatar_url);
  const safeProfileUrl = safeHttpUrl(user.html_url) || 'https://github.com';

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!showLogoutConfirm) return;
    cancelLogoutButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowLogoutConfirm(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showLogoutConfirm]);

  const handleLogoutClick = () => {
    setIsDropdownOpen(false);
    setShowLogoutConfirm(true);
  };

  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    onLogout();
  };

  const handleOpenSettings = () => {
    setIsDropdownOpen(false);
    onOpenSettings?.();
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button type="button"
        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
        aria-expanded={isDropdownOpen}
        aria-haspopup="menu"
        aria-controls="github-user-menu"
        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-100 transition-colors duration-200"
      >
        {safeAvatarUrl && (
          <img
            src={safeAvatarUrl}
            alt={user.login}
            className="w-8 h-8 rounded-full border-2 border-slate-200"
          />
        )}
        <span className="text-sm font-medium text-slate-700">{user.login}</span>
        <ChevronDown
          size={16}
          className={`text-slate-500 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isDropdownOpen && (
        <div
          id="github-user-menu"
          role="menu"
          className="absolute right-0 top-full mt-2 w-56 bg-white rounded-lg shadow-lg border border-slate-200 py-2 z-50"
        >
          {user.name && (
            <div className="px-4 py-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <User size={16} className="text-slate-500" />
                <span className="text-sm text-slate-600">{user.name}</span>
              </div>
            </div>
          )}

          <button type="button"
            role="menuitem"
            onClick={handleOpenSettings}
            className="w-full flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 transition-colors duration-200"
          >
            <Settings size={16} className="text-slate-500" />
            <span>GitHub {t('sync')}</span>
          </button>

          <a
            role="menuitem"
            href={safeProfileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 transition-colors duration-200"
          >
            <Github size={16} className="text-slate-500" />
            <span>GitHub {t('profile')}</span>
          </a>

          <div className="border-t border-slate-100 mt-1 pt-1">
            <button type="button"
              role="menuitem"
              onClick={handleLogoutClick}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 transition-colors duration-200"
            >
              <LogOut size={16} />
              <span>{t('logout')}</span>
            </button>
          </div>
        </div>
      )}

      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            aria-describedby="logout-dialog-description"
            className="bg-white rounded-lg shadow-xl border border-slate-200 w-72 overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span id="logout-dialog-title" className="font-medium text-slate-800">{t('logout')}</span>
              <button type="button"
                onClick={() => setShowLogoutConfirm(false)}
                aria-label={t('close')}
                className="text-slate-500 hover:text-slate-600 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
            <div className="px-4 py-4">
              <p id="logout-dialog-description" className="text-sm text-slate-600">{t('confirmLogout')}</p>
            </div>
            <div className="flex gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50">
              <button type="button"
                ref={cancelLogoutButtonRef}
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 px-3 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors duration-200"
              >
                {t('cancel')}
              </button>
              <button type="button"
                onClick={handleConfirmLogout}
                className="flex-1 px-3 py-2 text-sm font-medium text-white bg-rose-600 rounded-md hover:bg-rose-700 transition-colors duration-200"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GitHubUserStatus;
