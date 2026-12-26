import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { LanguageProvider } from '../utils/i18n';
import { ToastProvider, useToast } from '../components/Toast';
import GitHubUserStatus from '../components/GitHubUserStatus';
import { GitHubUser } from '../types';

const ConfirmTrigger: React.FC<{ onConfirm?: () => void }> = ({ onConfirm = vi.fn() }) => {
  const { showConfirm } = useToast();
  return (
    <button
      type="button"
      onClick={() => showConfirm('测试确认内容', onConfirm, undefined, { title: '测试标题', confirmLabel: '确定操作' })}
    >
      打开确认框
    </button>
  );
};

describe('accessibility behaviors', () => {
  it('ConfirmDialog traps Tab focus inside the dialog and closes with Escape', async () => {
    const onConfirm = vi.fn();
    render(
      <LanguageProvider>
        <ToastProvider>
          <ConfirmTrigger onConfirm={onConfirm} />
        </ToastProvider>
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '打开确认框' }));
    const dialog = await screen.findByRole('dialog');
    const confirmButton = screen.getByRole('button', { name: '确定操作' });
    const cancelButton = screen.getByRole('button', { name: '取消' });
    expect(document.activeElement).toBe(confirmButton);

    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(cancelButton);

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmButton);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(dialog).toBeTruthy();
  });

  it('GitHub dropdown exposes aria-expanded and logout overlay is a dialog closable with Escape', async () => {
    const user: GitHubUser = {
      id: 1,
      login: 'octocat',
      name: 'Octo Cat',
      avatar_url: 'https://avatars.githubusercontent.com/u/1',
      email: null,
      html_url: 'https://github.com/octocat'
    };
    const onLogout = vi.fn();
    render(
      <LanguageProvider>
        <GitHubUserStatus user={user} onLogout={onLogout} />
      </LanguageProvider>
    );

    const trigger = screen.getByRole('button', { name: /octocat/i });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByRole('menuitem', { name: '登出' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText('确定要退出登录吗？')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onLogout).not.toHaveBeenCalled();
  });

  it('renders buttons with explicit type="button"', () => {
    const { container } = render(
      <LanguageProvider>
        <ToastProvider>
          <ConfirmTrigger />
        </ToastProvider>
      </LanguageProvider>
    );
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((button) => button.getAttribute('type') === 'button')).toBe(true);
  });
});
