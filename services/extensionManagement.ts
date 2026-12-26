export type ExtensionManagementOpenResult = 'opened' | 'copied';

export interface ExtensionManagementDeps {
  extensionId: string;
  openTab: (url: string) => Promise<unknown> | unknown;
  copyText: (text: string) => Promise<void>;
}

const EXTENSIONS_PAGE_PREFIX = 'edge://extensions/?id=';

export const buildExtensionManagementUrl = (extensionId: string): string =>
  `${EXTENSIONS_PAGE_PREFIX}${extensionId}`;

/**
 * 读取当前扩展 ID；非扩展环境（如预览/测试）返回空字符串。
 */
export const getExtensionId = (): string => {
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.id === 'string') {
    return chrome.runtime.id;
  }
  return '';
};

/**
 * 复制文本到剪贴板：优先使用 navigator.clipboard，失败时回退到 textarea + execCommand。
 */
export const copyTextToClipboard = async (text: string): Promise<void> => {
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return;
    } catch {
      // 剪贴板权限被拒时继续尝试回退方案
    }
  }

  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let succeeded = false;
    try {
      succeeded = document.execCommand('copy');
    } finally {
      document.body.removeChild(textarea);
    }
    if (succeeded) return;
  }

  throw new Error('Unable to copy text to clipboard');
};

/**
 * 先尝试用 chrome.tabs.create 打开扩展管理页；浏览器拒绝打开特权页（抛错或返回 undefined/null）时，
 * 自动退化为复制链接，返回 'copied' 供调用方提示用户手动粘贴。
 */
export const openExtensionManagementPage = async (
  deps: ExtensionManagementDeps
): Promise<ExtensionManagementOpenResult> => {
  const url = buildExtensionManagementUrl(deps.extensionId);
  try {
    const created = await deps.openTab(url);
    if (created !== undefined && created !== null) {
      return 'opened';
    }
  } catch {
    // 特权页可能被浏览器拒绝，走复制链接降级
  }
  await deps.copyText(url);
  return 'copied';
};

export const defaultOpenExtensionTab = (url: string): Promise<unknown> | undefined => {
  if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.create !== 'function') {
    return undefined;
  }
  return chrome.tabs.create({ url });
};

export const openExtensionManagementPageFor = (
  extensionId: string
): Promise<ExtensionManagementOpenResult> =>
  openExtensionManagementPage({
    extensionId,
    openTab: defaultOpenExtensionTab,
    copyText: copyTextToClipboard
  });
