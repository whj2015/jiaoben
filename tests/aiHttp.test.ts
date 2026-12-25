import { describe, it, expect, vi, afterEach } from 'vitest';
import { TimeoutError, isAllowedCustomApiUrl, withTimeout } from '../services/ai/http';

describe('AI http helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears the timeout timer once the promise settles', async () => {
    vi.useFakeTimers();
    const value = await withTimeout(Promise.resolve('ok'), 5000);
    expect(value).toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with TimeoutError and clears the timer when timed out', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise<string>(() => undefined), 5000);
    const assertion = expect(pending).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('supports external cancellation and clears the timer', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const pending = withTimeout(new Promise<string>(() => undefined), 5000, controller.signal);
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects immediately when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(withTimeout(Promise.resolve('late'), 5000, controller.signal)).rejects.toMatchObject({
      name: 'AbortError'
    });
  });

  it('allows https and local http endpoints for custom providers', () => {
    expect(isAllowedCustomApiUrl('https://api.example.com/v1/chat')).toBe(true);
    expect(isAllowedCustomApiUrl('http://localhost:11434/v1/chat')).toBe(true);
    expect(isAllowedCustomApiUrl('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isAllowedCustomApiUrl('http://[::1]:8080/v1')).toBe(true);
    expect(isAllowedCustomApiUrl('http://api.localhost:8080/v1')).toBe(true);
  });

  it('rejects insecure non-local URLs and non-http protocols', () => {
    expect(isAllowedCustomApiUrl('http://api.example.com/v1')).toBe(false);
    expect(isAllowedCustomApiUrl('http://192.168.1.10/v1')).toBe(false);
    expect(isAllowedCustomApiUrl('file:///tmp/model')).toBe(false);
    expect(isAllowedCustomApiUrl('')).toBe(false);
  });
});
