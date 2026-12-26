import React, { useId, useMemo } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { useToast } from './Toast';
import { getExtensionId, openExtensionManagementPageFor } from '../services/extensionManagement';

interface UserScriptsPermissionGuideProps {
  onRecheck: () => void;
  className?: string;
}

/**
 * 权限提示条与设置页共用的开启引导：浏览器没有提供用代码打开「允许用户脚本」的 API，
 * 这里只做直达扩展详情页 + 手动重新检测，不做假的「一键开启」。
 */
const UserScriptsPermissionGuide: React.FC<UserScriptsPermissionGuideProps> = ({ onRecheck, className = '' }) => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const pathId = useId();
  const extensionId = useMemo(() => getExtensionId(), []);

  const handleGoEnable = async () => {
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

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => { void handleGoEnable(); }}
          disabled={!extensionId}
          aria-label={t('userScriptsGoEnable')}
          aria-describedby={pathId}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <ExternalLink size={14} />
          {t('userScriptsGoEnable')}
        </button>
        <button
          type="button"
          onClick={onRecheck}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-amber-300 bg-white/70 hover:bg-white text-amber-800 text-[13px] font-medium transition-colors"
        >
          <RefreshCw size={14} />
          {t('userScriptsRecheck')}
        </button>
      </div>
      <p id={pathId} className="text-xs leading-4 mt-1.5 text-amber-700">
        {t('userScriptsEnablePath')}
      </p>
    </div>
  );
};

export default UserScriptsPermissionGuide;
