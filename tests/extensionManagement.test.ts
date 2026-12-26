import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildExtensionManagementUrl,
  copyTextToClipboard,
  getExtensionId,
  openExtensionManagementPage
} from '../services/extensionManagement';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXPECTED_URL = `edge://extensions/?id=${EXTENSION_ID}`;

describe('extensionManagement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { chrome?: unknown }).chrome;
  });

  it('builds the extension management URL with the extension id', () => {
    expect(buildExtensionManagementUrl(EXTENSION_ID)).toBe(EXPECTED_URL);
  });

  it('returns opened when chrome.tabs.create succeeds', async () => {
    const openTab = vi.fn(async () => ({ id: 1 }));
    const copyText = vi.fn(async () => {});

    const result = await openExtensionManagementPage({
      extensionId: EXTENSION_ID,
      openTab,
      copyText
    });

    expect(result).toBe('opened');
    expect(openTab).toHaveBeenCalledWith(EXPECTED_URL);
    expect(copyText).not.toHaveBeenCalled();
  });

  it('falls back to copying the link when opening throws', async () => {
    const openTab = vi.fn(() => {
      throw new Error('Cannot access a edge:// URL');
    });
    const copyText = vi.fn(async () => {});

    const result = await openExtensionManagementPage({
      extensionId: EXTENSION_ID,
      openTab,
      copyText
    });

    expect(result).toBe('copied');
    expect(copyText).toHaveBeenCalledWith(EXPECTED_URL);
  });

  it('falls back to copying the link when opening resolves to undefined', async () => {
    const openTab = vi.fn(async () => undefined);
    const copyText = vi.fn(async () => {});

    const result = await openExtensionManagementPage({
      extensionId: EXTENSION_ID,
      openTab,
      copyText
    });

    expect(result).toBe('copied');
    expect(copyText).toHaveBeenCalledWith(EXPECTED_URL);
  });

  it('propagates copy failures when the fallback also fails', async () => {
    const openTab = vi.fn(async () => undefined);
    const copyText = vi.fn(async () => {
      throw new Error('clipboard denied');
    });

    await expect(
      openExtensionManagementPage({ extensionId: EXTENSION_ID, openTab, copyText })
    ).rejects.toThrow('clipboard denied');
  });

  it('reads the extension id from chrome.runtime.id and returns empty outside extensions', () => {
    expect(getExtensionId()).toBe('');
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };
    expect(getExtensionId()).toBe(EXTENSION_ID);
  });

  it('copies text through navigator.clipboard when available', async () => {
    const writeText = vi.fn(async () => {});
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });

    try {
      await copyTextToClipboard('hello');
      expect(writeText).toHaveBeenCalledWith('hello');
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        delete (navigator as { clipboard?: unknown }).clipboard;
      }
    }
  });

  it('falls back to execCommand when the clipboard API is unavailable', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const originalExecCommand = document.execCommand;
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true
    });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    try {
      await copyTextToClipboard('hello');
      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(document.querySelector('textarea')).toBeNull();
    } finally {
      document.execCommand = originalExecCommand;
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        delete (navigator as { clipboard?: unknown }).clipboard;
      }
    }
  });
});
