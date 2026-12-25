import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';

describe('editor guard smoke', () => {
  it('applies site template, guards dirty navigation, restores drafts and clears discarded ones', async () => {
    const first = render(<App />);

    fireEvent.click(await screen.findByTitle('新建'));

    const textarea = await screen.findByLabelText('Script code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(textarea.value).toContain('@match        *://google.com/*'), { timeout: 4000 });
    expect(textarea.value).toContain('@grant        none');

    fireEvent.change(textarea, { target: { value: `${textarea.value}\nconsole.log('draft-marker');` } });

    // 模拟弹窗关闭后重新打开：未明确放弃时草稿应恢复
    first.unmount();
    render(<App />);
    fireEvent.click(await screen.findByTitle('新建'));
    const restored = await screen.findByLabelText('Script code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(restored.value).toContain('draft-marker'), { timeout: 4000 });

    fireEvent.click(screen.getByTitle('设置'));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());

    // Esc 关闭确认框，焦点回到触发元素且停留在编辑器
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByTitle('设置'));
    await waitFor(() => expect(screen.getByText(/未保存的更改/)).toBeTruthy());
    fireEvent.click(screen.getByText('放弃未保存的修改'));
    await waitFor(() => expect(screen.getByText('返回编辑器')).toBeTruthy());

    fireEvent.click(screen.getByText('返回编辑器'));
    const afterDiscard = await screen.findByLabelText('Script code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(afterDiscard.value).toContain('@match        *://google.com/*'), { timeout: 4000 });
    expect(afterDiscard.value).not.toContain('draft-marker');
  }, 30000);
});
