import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { AIProvider, GitHubUser } from '../types';
import { LanguageProvider } from '../utils/i18n';
import { ToastProvider } from '../components/Toast';
import { UserScriptsPermissionProvider } from '../hooks/useUserScriptsPermission';
import SettingsView from '../components/SettingsView';

const mocks = vi.hoisted(() => ({
  getStoredDeepSeekKey: vi.fn(),
  setStoredDeepSeekKey: vi.fn(),
  getStoredAIProvider: vi.fn(),
  setStoredAIProvider: vi.fn(),
  getStoredCustomAIConfig: vi.fn(),
  setStoredCustomAIConfig: vi.fn(),
  migrateLegacyAIProvider: vi.fn(),
  getStoredToken: vi.fn(),
  loginWithToken: vi.fn(),
  exportBackup: vi.fn(),
  importScripts: vi.fn(),
  sync: {
    syncProgress: null as any,
    syncResult: null as any,
    syncConflicts: null as any,
    showSyncModal: false,
    isSyncing: false,
    startSync: vi.fn(async () => {}),
    overwriteConflicts: vi.fn(async () => {}),
    skipConflicts: vi.fn(async () => {}),
    cancelSync: vi.fn(),
    closeSyncModal: vi.fn(),
    resetSync: vi.fn()
  }
}));

vi.mock('../services/settingsService', () => ({
  getStoredDeepSeekKey: mocks.getStoredDeepSeekKey,
  setStoredDeepSeekKey: mocks.setStoredDeepSeekKey,
  getStoredAIProvider: mocks.getStoredAIProvider,
  setStoredAIProvider: mocks.setStoredAIProvider,
  getStoredCustomAIConfig: mocks.getStoredCustomAIConfig,
  setStoredCustomAIConfig: mocks.setStoredCustomAIConfig,
  migrateLegacyAIProvider: mocks.migrateLegacyAIProvider
}));

vi.mock('../services/githubAuth', () => ({
  getStoredToken: mocks.getStoredToken,
  loginWithToken: mocks.loginWithToken
}));

vi.mock('../services/scriptService', () => ({
  exportBackup: mocks.exportBackup,
  importScripts: mocks.importScripts
}));

vi.mock('../hooks/useGitHubSync', () => ({
  useGitHubSync: () => mocks.sync
}));

const GITHUB_USER: GitHubUser = {
  id: 1,
  login: 'octocat',
  name: 'Octo Cat',
  avatar_url: 'https://example.com/avatar.png',
  email: null,
  html_url: 'https://github.com/octocat'
};

const renderSettings = (props: Partial<React.ComponentProps<typeof SettingsView>> = {}) => {
  const merged = {
    gitHubUser: null,
    onGitHubLoginSuccess: vi.fn(),
    onGitHubLogout: vi.fn(),
    ...props
  };
  const wrap = (nextProps: Partial<React.ComponentProps<typeof SettingsView>>) => (
    <LanguageProvider>
      <ToastProvider>
        <UserScriptsPermissionProvider>
          <SettingsView {...merged} {...nextProps} />
        </UserScriptsPermissionProvider>
      </ToastProvider>
    </LanguageProvider>
  );
  const result = render(wrap({}));
  return {
    ...result,
    rerenderSettings: (nextProps: Partial<React.ComponentProps<typeof SettingsView>>) => result.rerender(wrap(nextProps))
  };
};

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_URL = `edge://extensions/?id=${EXTENSION_ID}`;

const stubClipboard = () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true
  });
  return writeText;
};

describe('SettingsView', () => {
  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    mocks.getStoredDeepSeekKey.mockResolvedValue('sk-loaded');
    mocks.getStoredAIProvider.mockResolvedValue(AIProvider.DEEPSEEK);
    mocks.getStoredCustomAIConfig.mockResolvedValue({ apiUrl: '', apiKey: '', model: '' });
    mocks.migrateLegacyAIProvider.mockResolvedValue(false);
    mocks.getStoredToken.mockResolvedValue('');
    mocks.setStoredDeepSeekKey.mockResolvedValue(undefined);
    mocks.setStoredAIProvider.mockResolvedValue(undefined);
    mocks.setStoredCustomAIConfig.mockResolvedValue(undefined);
    mocks.exportBackup.mockResolvedValue(undefined);
    mocks.importScripts.mockResolvedValue(0);
    mocks.sync.syncProgress = null;
    mocks.sync.syncResult = null;
    mocks.sync.syncConflicts = null;
    mocks.sync.showSyncModal = false;
    mocks.sync.isSyncing = false;
    mocks.sync.startSync.mockResolvedValue(undefined);
    mocks.sync.overwriteConflicts.mockResolvedValue(undefined);
    mocks.sync.skipConflicts.mockResolvedValue(undefined);
  });

  it('keeps save disabled until credentials load and never overwrites with empty values', async () => {
    let resolveKey!: (value: string) => void;
    mocks.getStoredDeepSeekKey.mockReturnValue(
      new Promise<string>((resolve) => {
        resolveKey = resolve;
      })
    );

    renderSettings();
    const saveButton = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);

    fireEvent.click(saveButton);
    expect(mocks.setStoredDeepSeekKey).not.toHaveBeenCalled();

    resolveKey('sk-from-storage');
    await waitFor(() => expect(saveButton.disabled).toBe(false));

    fireEvent.click(saveButton);
    await waitFor(() => expect(mocks.setStoredDeepSeekKey).toHaveBeenCalledWith('sk-from-storage'));
  });

  it('writes only the active provider credentials', async () => {
    mocks.getStoredAIProvider.mockResolvedValue(AIProvider.CUSTOM);
    const customConfig = { apiUrl: 'https://api.example.com', apiKey: 'custom-key', model: 'model-x' };
    mocks.getStoredCustomAIConfig.mockResolvedValue(customConfig);

    renderSettings();
    const saveButton = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    await waitFor(() => expect(saveButton.disabled).toBe(false));
    fireEvent.click(saveButton);

    await waitFor(() => expect(mocks.setStoredCustomAIConfig).toHaveBeenCalledWith(customConfig));
    expect(mocks.setStoredAIProvider).toHaveBeenCalledWith(AIProvider.CUSTOM);
    expect(mocks.setStoredDeepSeekKey).not.toHaveBeenCalled();
  });

  it('does not touch custom config when saving the DeepSeek provider', async () => {
    renderSettings();
    const saveButton = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    await waitFor(() => expect(saveButton.disabled).toBe(false));
    fireEvent.click(saveButton);

    await waitFor(() => expect(mocks.setStoredDeepSeekKey).toHaveBeenCalledWith('sk-loaded'));
    expect(mocks.setStoredAIProvider).toHaveBeenCalledWith(AIProvider.DEEPSEEK);
    expect(mocks.setStoredCustomAIConfig).not.toHaveBeenCalled();
  });

  it('resets save status and shows a toast when saving fails', async () => {
    mocks.setStoredDeepSeekKey.mockRejectedValue(new Error('save failed'));

    renderSettings();
    const saveButton = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    await waitFor(() => expect(saveButton.disabled).toBe(false));
    fireEvent.click(saveButton);

    await waitFor(() => expect(screen.getByText('保存失败')).toBeTruthy());
    expect(saveButton.disabled).toBe(false);
  });

  it('clears the PAT input after logout and resets sync state', async () => {
    const onLogout = vi.fn();
    const { rerenderSettings } = renderSettings();
    const patInput = screen.getByPlaceholderText('ghp_xxxxxxxxxxxxxxxxxxxx') as HTMLInputElement;
    fireEvent.change(patInput, { target: { value: 'ghp_typed_token' } });
    expect(patInput.value).toBe('ghp_typed_token');

    rerenderSettings({ gitHubUser: GITHUB_USER, onGitHubLogout: onLogout });
    fireEvent.click(screen.getByText('登出'));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(mocks.sync.resetSync).toHaveBeenCalled();

    rerenderSettings({ gitHubUser: null, onGitHubLogout: onLogout });
    const clearedInput = screen.getByPlaceholderText('ghp_xxxxxxxxxxxxxxxxxxxx') as HTMLInputElement;
    expect(clearedInput.value).toBe('');
  });

  it('clears the PAT input when logged out from the header', async () => {
    const { rerenderSettings } = renderSettings({ gitHubUser: null });
    const patInput = screen.getByPlaceholderText('ghp_xxxxxxxxxxxxxxxxxxxx') as HTMLInputElement;
    fireEvent.change(patInput, { target: { value: 'ghp_typed_token' } });

    rerenderSettings({ gitHubUser: GITHUB_USER });
    rerenderSettings({ gitHubUser: null });

    const clearedInput = screen.getByPlaceholderText('ghp_xxxxxxxxxxxxxxxxxxxx') as HTMLInputElement;
    expect(clearedInput.value).toBe('');
    expect(mocks.sync.resetSync).toHaveBeenCalled();
  });

  it('uses .js,.json for the import file picker', async () => {
    renderSettings();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('.js,.json');
  });

  it('validates custom API URLs and allows local http endpoints on save', async () => {
    mocks.getStoredAIProvider.mockResolvedValue(AIProvider.CUSTOM);
    mocks.getStoredCustomAIConfig.mockResolvedValue({
      apiUrl: 'http://api.example.com/v1/chat',
      apiKey: 'custom-key',
      model: 'model-x'
    });

    renderSettings();
    const saveButton = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    await waitFor(() => expect(saveButton.disabled).toBe(false));
    fireEvent.click(saveButton);

    await waitFor(() =>
      expect(screen.getByText('自定义 API 地址必须使用 https（仅 localhost 允许 http）。')).toBeTruthy()
    );
    expect(mocks.setStoredCustomAIConfig).not.toHaveBeenCalled();

    const urlInput = screen.getByPlaceholderText('https://api.example.com/v1/chat/completions');
    fireEvent.change(urlInput, { target: { value: 'http://localhost:11434/v1/chat' } });
    fireEvent.click(saveButton);

    await waitFor(() =>
      expect(mocks.setStoredCustomAIConfig).toHaveBeenCalledWith({
        apiUrl: 'http://localhost:11434/v1/chat',
        apiKey: 'custom-key',
        model: 'model-x'
      })
    );
  });

  it('renders local/cloud diff preview in the conflict panel', async () => {
    mocks.sync.syncConflicts = [
      {
        name: 'Demo',
        fileName: 'Demo.user.js',
        localId: 'local-demo',
        localVersion: '0.1.0',
        cloudVersion: '0.2.0',
        added: 1,
        removed: 1,
        localCode: 'console.log("local-only");',
        cloudCode: 'console.log("cloud-only");'
      }
    ];

    renderSettings({ gitHubUser: GITHUB_USER });
    const preview = await screen.findByTestId('sync-conflict-diff');
    expect(preview.textContent).toContain('local-only');
    expect(preview.textContent).toContain('cloud-only');
    expect(preview.textContent).toContain('-');
    expect(preview.textContent).toContain('+');

    fireEvent.click(screen.getByText('用云端覆盖'));
    expect(mocks.sync.overwriteConflicts).toHaveBeenCalledTimes(1);
  });

  it('shows the extension id and copies it to the clipboard', async () => {
    const writeText = stubClipboard();
    (globalThis as { chrome?: unknown }).chrome = { runtime: { id: EXTENSION_ID } };

    renderSettings();
    expect(screen.getByTestId('extension-id').textContent).toBe(EXTENSION_ID);

    fireEvent.click(screen.getByRole('button', { name: '复制扩展 ID' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(EXTENSION_ID));
    expect(await screen.findByText('扩展 ID 已复制')).toBeTruthy();
  });

  it('opens the extension management page via chrome.tabs.create', async () => {
    const writeText = stubClipboard();
    const create = vi.fn(async () => ({ id: 1 }));
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      tabs: { create }
    };

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: '去开启' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ url: EXTENSION_URL }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to copying the link and shows a toast when opening is rejected', async () => {
    const writeText = stubClipboard();
    const create = vi.fn(async () => undefined);
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { id: EXTENSION_ID },
      tabs: { create }
    };

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: '去开启' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(EXTENSION_URL));
    expect(await screen.findByText('链接已复制，粘贴到地址栏打开')).toBeTruthy();
  });
});
