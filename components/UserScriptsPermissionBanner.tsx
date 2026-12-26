import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { useUserScriptsPermission } from '../hooks/useUserScriptsPermission';
import UserScriptsPermissionGuide from './UserScriptsPermissionGuide';

const UserScriptsPermissionBanner: React.FC = () => {
  const { t } = useTranslation();
  const { available, recheck } = useUserScriptsPermission();

  if (available) return null;

  return (
    <div
      role="alert"
      className="shrink-0 px-3 py-2 bg-amber-50 border-b border-amber-200 text-amber-800"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold">{t('devModeTitle')}</p>
          <p className="text-[13px] leading-4 mt-0.5">{t('devModeDesc')}</p>
          <UserScriptsPermissionGuide onRecheck={recheck} className="mt-2" />
        </div>
      </div>
    </div>
  );
};

export default UserScriptsPermissionBanner;
