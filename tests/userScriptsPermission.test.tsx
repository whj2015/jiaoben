import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { LanguageProvider } from '../utils/i18n';
import { ToastProvider } from '../components/Toast';
import { UserScriptsPermissionProvider } from '../hooks/useUserScriptsPermission';
import UserScriptsPermissionBanner from '../components/UserScriptsPermissionBanner';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_URL = `edge://extensions/?id=${EXTENSION_ID}`;
const PATH_TEXT = '扩展详情页 → 找到「允许用户脚本」→ 打开它。';
const ENABLED_TOAST = '已开启，脚本可以正常运行了';

const renderBanner = () =>
  render(
    <LanguageProvider>
      <ToastProvider>
        <UserScriptsPermissionProvider>
          <UserScriptsPermissionBanner />
        </UserScriptsPermissionProvider>
      </ToastProvider>
    </LanguageProvider>
  );

describe('UserScriptsPermissionBanner', () => {
  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
    delete (navigator as { clipboard?: unknown }).clipboard;
    vi.restoreAllMocks();
  });

  it('shows the guide with path text and manual recheck button', () => {
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };
    renderBanner();

    expect(screen.getByText('用户脚本权限')).toBeTruthy();
    expect(screen.getByText(PATH_TEXT)).toBeTruthy();
    expect(screen.getByRole('button', { name: '去开启' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新检测' })).toBeTruthy();
  });

  it('rechecks on window focus, hides the banner and shows a toast when enabled', async () => {
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };
    renderBanner();
    expect(screen.getByText('用户脚本权限')).toBeTruthy();

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      userScripts: { register: vi.fn() }
    };
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(screen.queryByText('用户脚本权限')).toBeNull());
    expect(await screen.findByText(ENABLED_TOAST)).toBeTruthy();
  });

  it('rechecks when the document becomes visible again', async () => {
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    renderBanner();

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      userScripts: { register: vi.fn() }
    };
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => expect(screen.queryByText('用户脚本权限')).toBeNull());
    expect(await screen.findByText(ENABLED_TOAST)).toBeTruthy();
  });

  it('throttles repeated focus checks to avoid spamming detection', () => {
    let checks = 0;
    const chromeObject: { runtime: { id: string }; userScripts?: unknown } = {
      runtime: { id: EXTENSION_ID }
    };
    Object.defineProperty(chromeObject, 'userScripts', {
      get() {
        checks += 1;
        return undefined;
      },
      configurable: true
    });
    (globalThis as { chrome?: unknown }).chrome = chromeObject;
    renderBanner();

    const afterMount = checks;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    const afterFirstFocus = checks;
    expect(afterFirstFocus - afterMount).toBe(1);

    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(checks - afterFirstFocus).toBe(0);
  });

  it('rechecks manually when the recheck button is clicked', async () => {
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };
    renderBanner();

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      userScripts: { register: vi.fn() }
    };
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }));

    await waitFor(() => expect(screen.queryByText('用户脚本权限')).toBeNull());
    expect(await screen.findByText(ENABLED_TOAST)).toBeTruthy();
  });

  it('falls back to copying the link and shows a toast when the management page cannot be opened', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    const create = vi.fn(() => {
      throw new Error('Cannot access a edge:// URL');
    });
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      tabs: { create }
    };
    renderBanner();

    fireEvent.click(screen.getByRole('button', { name: '去开启' }));

    await waitFor(() => expect(create).toHaveBeenCalledWith({ url: EXTENSION_URL }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(EXTENSION_URL));
    expect(await screen.findByText('链接已复制，粘贴到地址栏打开')).toBeTruthy();
  });
});
