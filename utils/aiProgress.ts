import type { AIGenerationStatus } from '../types';
import { translateMessage } from './i18n';

type Translate = (key: any, params?: Record<string, string>) => string;

interface ProgressLike {
  progress?: string;
  progressKey?: string;
  progressMeta?: number;
}

/**
 * 把服务层的进度 key（可能带行数）翻译成展示文案。
 * 旧数据 / 兼容路径仍可能只带 progress 字符串。
 */
export const formatAIProgress = (t: Translate, status: ProgressLike): string => {
  if (status.progressKey) {
    const base = t(status.progressKey);
    return status.progressMeta ? `${base} (${status.progressMeta} ${t('lines')})` : base;
  }
  return status.progress || t('aiGenerating');
};

export const formatAIError = (t: Translate, status: Pick<AIGenerationStatus, 'error'>): string | null => {
  if (!status.error) return null;
  if (status.error === 'USER_CANCELLED') return t('aiUserCancelled');
  if (status.error === 'AI_TIMEOUT') return t('aiGenerateTimeout');
  if (status.error === 'MISSING_API_KEY') return t('apiKeyMissing');
  return translateMessage(t, status.error);
};
