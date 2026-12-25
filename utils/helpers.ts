import { APP_CONFIG } from '../config/appConfig';
import { Language } from '../types';
export const escapeHtml = (unsafe: string): string => {
  if (!unsafe) return '';
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export const validateFilename = (filename: string, maxLength: number = 200): boolean => {
  if (!filename || typeof filename !== 'string') return false;
  if (filename.trim().length === 0) return false;
  if (filename.length > maxLength) return false;
  
  // @name 仅限制控制字符；文件名清洗交给 toScriptFileName 统一处理
  const controlChars = /[\x00-\x1F\x7F]/;
  if (controlChars.test(filename)) return false;
  
  return true;
};

export const validateScriptCode = (code: string, maxSize: number = APP_CONFIG.SCRIPT.MAX_SIZE): { valid: boolean; error?: string } => {
  if (!code || typeof code !== 'string') {
    return { valid: false, error: '代码不能为空' };
  }
  
  if (code.length > maxSize) {
    return { valid: false, error: `代码大小超过限制 (${maxSize} 字节)` };
  }
  
  if (code.length === 0) {
    return { valid: false, error: '代码不能为空' };
  }
  
  return { valid: true };
};

export const generateUniqueId = (): string => {
  return Date.now().toString() + Math.random().toString(36).substring(2, 9);
};

const TIMESTAMP_LOCALES: Record<Language, string> = {
  [Language.ZH_CN]: 'zh-CN',
  [Language.EN]: 'en-US',
  [Language.JA]: 'ja-JP',
  [Language.ES]: 'es-ES'
};

export const formatTimestamp = (timestamp: number, language: Language = Language.ZH_CN): string => {
  if (!timestamp) return '--/--';
  return new Date(timestamp).toLocaleString(TIMESTAMP_LOCALES[language] || 'zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};
