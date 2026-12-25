import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ErrorCodes } from '../utils/errors';

const { getGitHubSession } = vi.hoisted(() => ({
  getGitHubSession: vi.fn()
}));

vi.mock('../services/githubAuth', () => ({ getGitHubSession }));

import {
  GITHUB_REQUEST_TIMEOUT_MS,
  checkRepoExists,
  checkScriptExistsInRepo,
  createScriptRepo,
  deleteScriptFromRepo,
  getFileContent,
  getRepoContents,
  uploadSingleScript
} from '../services/githubRepo';

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers }
  });

describe('GitHub service error semantics', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
    vi.mocked(getGitHubSession).mockResolvedValue({
      user: { login: 'owner', id: 1, avatar_url: '', html_url: '' },
      accessToken: 'token',
      createdAt: 1,
      expiresAt: Date.now() + 100000
    } as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('returns null only for 404 on getFileContent', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(404, { message: 'Not Found' }));
    await expect(getFileContent('missing.user.js')).resolves.toBeNull();
  });

  it('throws structured auth/rate-limit/network/timeout errors', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(401, { message: 'Bad credentials' }));
    await expect(getFileContent('a.user.js')).rejects.toMatchObject({ code: ErrorCodes.AUTH_ERROR });

    mockFetch.mockResolvedValueOnce(
      jsonResponse(403, { message: 'API rate limit exceeded' }, { 'X-RateLimit-Remaining': '0' })
    );
    await expect(getRepoContents('')).rejects.toMatchObject({ code: ErrorCodes.RATE_LIMIT_ERROR });

    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(checkRepoExists()).rejects.toMatchObject({ code: ErrorCodes.NETWORK_ERROR });

    mockFetch.mockImplementationOnce((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      })
    );
    vi.useFakeTimers();
    const timeoutPromise = getFileContent('slow.user.js').catch((error) => error);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(GITHUB_REQUEST_TIMEOUT_MS);
    const timeoutError = await timeoutPromise;
    expect(timeoutError).toMatchObject({ code: ErrorCodes.TIMEOUT_ERROR });
  });

  it('reads a 422 body only once when creating a repository', async () => {
    const json = vi.fn().mockResolvedValue({ message: 'Repository creation failed' });
    mockFetch.mockResolvedValueOnce({ ok: false, status: 422, json } as unknown as Response);

    await expect(createScriptRepo('demo')).rejects.toThrow('Repository creation failed');
    expect(json).toHaveBeenCalledTimes(1);
  });

  it('propagates non-404 existence check failures instead of treating file as absent', async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(403, { message: 'API rate limit exceeded' }, { 'X-RateLimit-Remaining': '0' })
    );
    await expect(checkScriptExistsInRepo('demo')).rejects.toMatchObject({
      code: ErrorCodes.RATE_LIMIT_ERROR
    });

    mockFetch.mockResolvedValueOnce(jsonResponse(404, { message: 'Not Found' }));
    await expect(checkScriptExistsInRepo('demo')).resolves.toEqual({ exists: false });

    mockFetch.mockResolvedValueOnce(
      jsonResponse(403, { message: 'API rate limit exceeded' }, { 'X-RateLimit-Remaining': '0' })
    );
    const deletion = await deleteScriptFromRepo('demo');
    expect(deletion.success).toBe(false);
    expect(deletion.error).toContain('rate limit');
  });

  it('does not treat a rate-limited GET as a missing file during upload', async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(403, { message: 'API rate limit exceeded' }, { 'X-RateLimit-Remaining': '0' })
    );
    const result = await uploadSingleScript({ name: 'demo', code: 'console.log(1)' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('rate limit');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
