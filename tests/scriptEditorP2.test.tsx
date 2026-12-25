import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../utils/i18n';
import ScriptEditor from '../components/ScriptEditor';
import { UserScript } from '../types';
import { saveEditorDraft } from '../utils/editorDraft';

const mocks = vi.hoisted(() => ({
  saveScript: vi.fn(),
  getScripts: vi.fn(),
  startAIGeneration: vi.fn(),
  getAIGenerationStatus: vi.fn(),
  completeAIGeneration: vi.fn(),
  cancelAIGeneration: vi.fn(),
  getActiveTabInfo: vi.fn(),
  setStatus: vi.fn(),
  showConfirm: vi.fn(),
  showToast: vi.fn()
}));

vi.mock('../services/scriptService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/scriptService')>();
  return {
    ...actual,
    saveScript: mocks.saveScript,
    getScripts: mocks.getScripts
  };
});

vi.mock('../services/backgroundAI', () => ({
  startAIGeneration: mocks.startAIGeneration,
  getAIGenerationStatus: mocks.getAIGenerationStatus,
  completeAIGeneration: mocks.completeAIGeneration,
  cancelAIGeneration: mocks.cancelAIGeneration
}));

vi.mock('../services/extensionService', () => ({
  getActiveTabInfo: mocks.getActiveTabInfo
}));

vi.mock('../hooks/useAIGeneration', () => ({
  useAIGeneration: () => ({
    status: { isGenerating: false, scriptId: null, scriptName: '', progress: '' },
    setStatus: mocks.setStatus
  })
}));

vi.mock('../components/Toast', () => ({
  useToast: () => ({ showConfirm: mocks.showConfirm, showToast: mocks.showToast })
}));

const buildCode = (version: string, body = 'console.log(1);') => [
  '// ==UserScript==',
  '// @name         Demo',
  `// @version      ${version}`,
  '// @match        *://example.com/*',
  '// ==/UserScript==',
  body,
  ''
].join('\n');

const makeScript = (code: string, id = 'script-1'): UserScript => ({
  id,
  name: 'Demo',
  description: '',
  version: '1.0.0',
  match: ['*://example.com/*'],
  exclude: [],
  code,
  enabled: true,
  runAt: 'document-idle',
  updatedAt: 1,
  history: []
});

const renderEditor = (props: Partial<React.ComponentProps<typeof ScriptEditor>> = {}) =>
  render(
    <LanguageProvider>
      <ScriptEditor initialScript={null} onSave={vi.fn()} onCancel={vi.fn()} {...props} />
    </LanguageProvider>
  );

describe('ScriptEditor P2 behaviors', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    mocks.saveScript.mockResolvedValue(undefined);
    mocks.getScripts.mockResolvedValue([]);
    mocks.getAIGenerationStatus.mockResolvedValue({
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: '',
      generatedCode: ''
    });
    mocks.completeAIGeneration.mockResolvedValue({
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: '',
      generatedCode: ''
    });
    mocks.getActiveTabInfo.mockResolvedValue({ url: 'https://example.com/page' });
    mocks.showConfirm.mockImplementation((_title: string, onConfirm: () => void) => onConfirm());
  });

  it('bumps @version only when the code body changed and skips unchanged saves', async () => {
    const code = buildCode('1.0.0');
    renderEditor({ initialScript: makeScript(code) });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(mocks.saveScript).toHaveBeenCalledTimes(1));
    expect(mocks.saveScript.mock.calls[0][0].code).toContain('// @version      1.0.0');

    const textarea = screen.getByLabelText('Script code editor') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: `${code}console.log(2);` } });
    fireEvent.click(screen.getByRole('button', { name: /已保存|保存/ }));

    await waitFor(() => expect(mocks.saveScript).toHaveBeenCalledTimes(2));
    expect(mocks.saveScript.mock.calls[1][0].code).toContain('// @version      1.0.1');
  });

  it('releases terminal AI tasks when unmounted', async () => {
    const { unmount } = renderEditor();
    await waitFor(() => expect(mocks.getAIGenerationStatus).toHaveBeenCalled());
    unmount();
    expect(mocks.completeAIGeneration).toHaveBeenCalled();
  });

  it('uses the restored draft as the baseline when reconnecting to a finished AI task', async () => {
    const initialCode = buildCode('1.0.0', 'console.log("initial");');
    const draftCode = buildCode('1.0.0', 'console.log("draft");');
    saveEditorDraft('script-1', draftCode);
    mocks.getAIGenerationStatus.mockResolvedValue({
      isGenerating: false,
      scriptId: 'script-1',
      scriptName: 'Demo',
      progress: '',
      generatedCode: draftCode
    });

    renderEditor({ initialScript: makeScript(initialCode) });

    const textarea = await screen.findByLabelText('Script code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(textarea.value).toContain('console.log("draft")'));
    await waitFor(() => expect(mocks.getAIGenerationStatus).toHaveBeenCalled());
    expect(screen.queryByText('AI 已生成修改')).toBeNull();
  });

  it('renders at most the first 1000 line numbers', async () => {
    const longCode = Array.from({ length: 1500 }, (_, index) => `console.log(${index});`).join('\n');
    renderEditor({ initialScript: makeScript(longCode) });

    const gutter = await screen.findByTestId('line-number-gutter');
    expect(gutter.children).toHaveLength(1001);
    const rendered = Array.from(gutter.children).map((child) => child.textContent);
    expect(rendered[rendered.length - 2]).toBe('1000');
    expect(rendered[rendered.length - 1]).toBe('…');
    expect(rendered).not.toContain('1001');
  });
});
