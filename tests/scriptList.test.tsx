import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { LanguageProvider } from '../utils/i18n';
import { ToastProvider } from '../components/Toast';
import ScriptList from '../components/ScriptList';

const mocks = vi.hoisted(() => ({
  getScripts: vi.fn(),
  toggleScript: vi.fn(),
  deleteScript: vi.fn(),
  importScripts: vi.fn(),
  exportBackup: vi.fn(),
  isGitHubAuthenticated: vi.fn(),
  deleteScriptFromRepo: vi.fn(),
  toScriptFileName: vi.fn((name: string) => `${name}.user.js`),
  getCachedCloudFileNames: vi.fn(),
  removeCloudScriptName: vi.fn(),
  subscribeCloudCache: vi.fn(() => () => {})
}));

vi.mock('../services/scriptService', () => ({
  getScripts: mocks.getScripts,
  toggleScript: mocks.toggleScript,
  deleteScript: mocks.deleteScript,
  importScripts: mocks.importScripts,
  exportBackup: mocks.exportBackup
}));

vi.mock('../services/githubAuth', () => ({
  isGitHubAuthenticated: mocks.isGitHubAuthenticated
}));

vi.mock('../services/githubRepo', () => ({
  deleteScriptFromRepo: mocks.deleteScriptFromRepo,
  toScriptFileName: mocks.toScriptFileName
}));

vi.mock('../utils/cloudCache', () => ({
  getCachedCloudFileNames: mocks.getCachedCloudFileNames,
  removeCloudScriptName: mocks.removeCloudScriptName,
  subscribeCloudCache: mocks.subscribeCloudCache
}));

const renderList = () =>
  render(
    <LanguageProvider>
      <ToastProvider>
        <ScriptList onEdit={vi.fn()} />
      </ToastProvider>
    </LanguageProvider>
  );

describe('ScriptList', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    mocks.getScripts.mockResolvedValue([]);
    mocks.isGitHubAuthenticated.mockResolvedValue(false);
    mocks.getCachedCloudFileNames.mockResolvedValue(new Set<string>());
    mocks.subscribeCloudCache.mockReturnValue(() => {});
    mocks.toScriptFileName.mockImplementation((name: string) => `${name}.user.js`);
    mocks.deleteScript.mockResolvedValue(undefined);
  });

  it('renders scripts with missing name/match without crashing', async () => {
    mocks.getScripts.mockResolvedValue([
      { id: 'broken-1' },
      { id: 'broken-2', name: null, match: null, description: undefined, version: undefined }
    ]);

    renderList();

    await waitFor(() => expect(screen.getAllByText('无标题脚本')).toHaveLength(2));
  });

  it('uses the dedicated delete error prefix instead of the import error', async () => {
    mocks.getScripts.mockResolvedValue([
      {
        id: 'script-1',
        name: 'Demo',
        description: '',
        version: '1.0.0',
        match: ['*://example.com/*'],
        exclude: [],
        code: 'console.log(1);',
        enabled: true,
        runAt: 'document-idle',
        updatedAt: 1
      }
    ]);
    mocks.deleteScript.mockRejectedValue(new Error('boom'));

    renderList();
    await screen.findByText('Demo');

    fireEvent.click(screen.getByLabelText('删除'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('删除'));

    await waitFor(() => expect(screen.getByText('删除脚本失败：boom')).toBeTruthy());
    expect(screen.queryByText(/导入失败/)).toBeNull();
  });
});
