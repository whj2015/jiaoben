import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { useTranslation } from '../utils/i18n';
import { useToast } from '../components/Toast';

/** 自动复检节流间隔，避免 focus / visibilitychange 抖动时重复检测与刷屏 */
export const AUTO_RECHECK_THROTTLE_MS = 1000;

/** 检测当前运行环境是否可用原生用户脚本 API（权限未开或浏览器不支持时为 false） */
export const hasUserScriptsApi = (): boolean => {
  if (typeof chrome === 'undefined') return false;
  const api = (chrome as unknown as { userScripts?: { register?: unknown } }).userScripts;
  return Boolean(api && typeof api.register === 'function');
};

export interface UserScriptsPermissionContextValue {
  available: boolean;
  recheck: () => boolean;
}

const UserScriptsPermissionContext = createContext<UserScriptsPermissionContextValue | null>(null);

export const UserScriptsPermissionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [available, setAvailable] = useState<boolean>(() => hasUserScriptsApi());
  const availableRef = useRef(available);
  availableRef.current = available;
  const lastAutoCheckRef = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const recheck = useCallback(() => {
    const next = hasUserScriptsApi();
    const wasAvailable = availableRef.current;
    availableRef.current = next;
    setAvailable(next);
    if (next && !wasAvailable) {
      showToastRef.current(tRef.current('userScriptsEnabledToast'), 'success');
    }
    return next;
  }, []);

  useEffect(() => {
    if (available) return;

    const maybeRecheck = () => {
      const now = Date.now();
      if (now - lastAutoCheckRef.current < AUTO_RECHECK_THROTTLE_MS) return;
      lastAutoCheckRef.current = now;
      recheck();
    };
    const handleFocus = () => maybeRecheck();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') maybeRecheck();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [available, recheck]);

  const value = useMemo(() => ({ available, recheck }), [available, recheck]);
  return (
    <UserScriptsPermissionContext.Provider value={value}>
      {children}
    </UserScriptsPermissionContext.Provider>
  );
};

export const useUserScriptsPermission = (): UserScriptsPermissionContextValue => {
  const context = useContext(UserScriptsPermissionContext);
  if (!context) {
    throw new Error('useUserScriptsPermission must be used within a UserScriptsPermissionProvider');
  }
  return context;
};
