import { GitHubRepo, GitHubContent, GitHubFileCommit, UserScript } from '../types';
import { getGitHubSession } from './githubAuth';
import { getScripts } from './scriptService';
import { createGitHubError, createRateLimitError, createAuthError, createNetworkError, createTimeoutError } from '../utils/errors';
import { APP_CONFIG } from '../config/appConfig';

const GITHUB_API_BASE = APP_CONFIG.GITHUB.API_BASE;
const USER_AGENT = APP_CONFIG.GITHUB.USER_AGENT;

const DEFAULT_REPO_NAME = APP_CONFIG.GITHUB.DEFAULT_REPO_NAME;
const DEFAULT_REPO_DESCRIPTION = APP_CONFIG.GITHUB.DEFAULT_REPO_DESCRIPTION;

export const GITHUB_REQUEST_TIMEOUT_MS = 15000;

const shortHash = (value: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

/** 脚本名 → 仓库文件名，上传/删除/存在性检查共用同一套清洗规则；发生清洗时追加短哈希防撞。 */
export function toScriptFileName(name: string): string {
  const raw = name || '';
  const sanitized = raw.replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_');
  const base = sanitized || 'script';
  const needsHash = sanitized !== raw || !sanitized;
  return `${base}${needsHash ? `-${shortHash(raw)}` : ''}.user.js`;
}

let configuredRepoName: string = DEFAULT_REPO_NAME;

export function getScriptRepoName(): string {
  return configuredRepoName;
}

export function setScriptRepoName(name: string): void {
  configuredRepoName = name || DEFAULT_REPO_NAME;
}

function encodeRepoPath(path: string): string {
  if (!path) return '';
  return path
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function toBase64(content: string): string {
  try {
    if (typeof btoa === 'function') {
      return btoa(unescape(encodeURIComponent(content)));
    }
    return Buffer.from(content, 'utf-8').toString('base64');
  } catch (error) {
    console.error('[GitHubRepo] Failed to encode to Base64:', error);
    throw new Error('Failed to encode content to Base64');
  }
}

export function fromBase64(encoded: string): string {
  try {
    if (typeof atob === 'function') {
      return decodeURIComponent(escape(atob(encoded)));
    }
    return Buffer.from(encoded, 'base64').toString('utf-8');
  } catch (error) {
    console.error('[GitHubRepo] Failed to decode from Base64:', error);
    throw new Error('Failed to decode content from Base64');
  }
}

async function getAccessToken(): Promise<string> {
  const session = await getGitHubSession();
  if (!session || !session.accessToken) {
    throw createAuthError('Not authenticated with GitHub');
  }
  return session.accessToken;
}

async function getOwner(): Promise<string> {
  const session = await getGitHubSession();
  if (!session || !session.user) {
    throw createAuthError('Not authenticated with GitHub');
  }
  return session.user.login;
}

/** 统一 GitHub 请求入口：超时/网络失败转为结构化错误。 */
async function fetchGitHub(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GITHUB_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw createTimeoutError('GitHub request timeout');
    }
    if (error instanceof Error && error.name === 'AppError') {
      throw error;
    }
    throw createNetworkError(error instanceof Error ? error.message : 'GitHub network error');
  } finally {
    clearTimeout(timeout);
  }
}

interface GitHubApiError {
  message: string;
  documentation_url?: string;
}

function createHeaders(accessToken: string): HeadersInit {
  return {
    'Authorization': `token ${accessToken}`,
    'Accept': 'application/vnd.github.v3+json',
    'User-Agent': USER_AGENT,
    'Content-Type': 'application/json'
  };
}

async function handleApiError(response: Response, operation: string): Promise<never> {
  let errorMessage = `${operation} failed with status ${response.status}`;
  
  try {
    const errorData = await response.json() as GitHubApiError;
    if (errorData.message) {
      errorMessage = errorData.message;
    }
  } catch {
    // Ignore JSON parse errors
  }

  if (response.status === 401) {
    throw createAuthError('GitHub authentication expired. Please log in again.');
  }

  if (response.status === 403) {
    const rateLimitRemaining = response.headers.get('X-RateLimit-Remaining');
    if (rateLimitRemaining === '0' || /rate limit/i.test(errorMessage)) {
      const resetTime = response.headers.get('X-RateLimit-Reset');
      const resetDate = resetTime ? new Date(parseInt(resetTime) * 1000) : null;
      throw createRateLimitError(`GitHub API rate limit exceeded. Resets at ${resetDate?.toLocaleString() || 'unknown'}`, resetTime ? parseInt(resetTime) * 1000 : undefined);
    }
    throw createGitHubError(`Permission denied: ${errorMessage}`, response.status);
  }

  throw createGitHubError(errorMessage, response.status);
}

export async function checkRepoExists(owner?: string, repo?: string): Promise<GitHubRepo | null> {
  const accessToken = await getAccessToken();
  const repoOwner = owner || await getOwner();
  const repoName = repo || getScriptRepoName();

  const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${repoOwner}/${repoName}`, {
    method: 'GET',
    headers: createHeaders(accessToken)
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    return await handleApiError(response, 'Check repository existence');
  }

  const repoData: GitHubRepo = await response.json();
  return repoData;
}

export async function createScriptRepo(name?: string, description?: string): Promise<GitHubRepo> {
  try {
    const accessToken = await getAccessToken();
    const repoName = name || getScriptRepoName();
    const repoDescription = description || DEFAULT_REPO_DESCRIPTION;

    const response = await fetchGitHub(`${GITHUB_API_BASE}/user/repos`, {
      method: 'POST',
      headers: createHeaders(accessToken),
      body: JSON.stringify({
        name: repoName,
        description: repoDescription,
        private: true,
        auto_init: true
      })
    });

    if (!response.ok) {
      if (response.status === 422) {
        // 422 只读取一次 body，避免 handleApiError 再次消费导致错误信息丢失
        const errorData = await response.json().catch(() => ({})) as GitHubApiError;
        if (errorData.message?.includes('already exists')) {
          throw createGitHubError(`Repository '${repoName}' already exists`, 422);
        }
        throw createGitHubError(errorData.message || `Create repository failed with status 422`, 422);
      }
      return await handleApiError(response, 'Create repository');
    }

    const repoData: GitHubRepo = await response.json();
    return repoData;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('Failed to create repository');
  }
}

export async function getRepoContents(
  path: string = '',
  owner?: string,
  repo?: string,
  ref?: string
): Promise<GitHubContent[] | GitHubContent> {
  const accessToken = await getAccessToken();
  const repoOwner = owner || await getOwner();
  const repoName = repo || getScriptRepoName();

  let url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`;
  if (ref) {
    url += `?ref=${encodeURIComponent(ref)}`;
  }

  const response = await fetchGitHub(url, {
    method: 'GET',
    headers: createHeaders(accessToken)
  });

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    return await handleApiError(response, 'Get repository contents');
  }

  const data = await response.json();
  return data;
}

export async function getFileContent(
  path: string,
  owner?: string,
  repo?: string,
  ref?: string
): Promise<string | null> {
  const accessToken = await getAccessToken();
  const repoOwner = owner || await getOwner();
  const repoName = repo || getScriptRepoName();

  let url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`;
  if (ref) {
    url += `?ref=${encodeURIComponent(ref)}`;
  }

  const response = await fetchGitHub(url, {
    method: 'GET',
    headers: createHeaders(accessToken)
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    return await handleApiError(response, 'Get file content');
  }

  const data: GitHubContent = await response.json();
  
  if (data.type !== 'file' || !data.content) {
    return null;
  }

  return fromBase64(data.content.replace(/\n/g, ''));
}

export async function uploadFile(
  path: string,
  message: string,
  content: string,
  sha?: string,
  owner?: string,
  repo?: string
): Promise<GitHubFileCommit> {
  try {
    const accessToken = await getAccessToken();
    const repoOwner = owner || await getOwner();
    const repoName = repo || getScriptRepoName();

    const body: Record<string, string> = {
      message,
      content: toBase64(content)
    };

    if (sha) {
      body.sha = sha;
    }

    const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
      method: 'PUT',
      headers: createHeaders(accessToken),
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      if (response.status === 409) {
        throw createGitHubError('File conflict - please retry', 409);
      }
      return await handleApiError(response, sha ? 'Update file' : 'Upload file');
    }

    const result: GitHubFileCommit = await response.json();
    return result;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('Failed to upload file');
  }
}

export async function uploadAllScripts(
  owner?: string,
  repo?: string,
  concurrency: number = 5
): Promise<{ uploaded: number; errors: string[] }> {
  const result = {
    uploaded: 0,
    errors: [] as string[]
  };

  try {
    const scripts = await getScripts();
    
    if (scripts.length === 0) {
      return result;
    }

    const accessToken = await getAccessToken();
    const repoOwner = owner || await getOwner();
    const repoName = repo || getScriptRepoName();

    const uploadSingleScriptWithRetry = async (script: typeof scripts[0]): Promise<{ success: boolean; error?: string }> => {
      const fileName = toScriptFileName(script.name);
      const path = fileName;

      const getExistingFileSha = async (): Promise<string | null> => {
        const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
          method: 'GET',
          headers: createHeaders(accessToken)
        });
        if (response.status === 404) return null;
        if (!response.ok) return await handleApiError(response, 'Get existing file');
        const existingFile = await response.json() as GitHubContent;
        return existingFile?.sha || null;
      };

      const uploadWithSha = async (sha: string | null): Promise<{ success: boolean; error?: string; needRetry?: boolean }> => {
        const message = sha 
          ? `Update script: ${script.name}` 
          : `Add script: ${script.name}`;

        const body: Record<string, string> = {
          message,
          content: toBase64(script.code)
        };

        if (sha) {
          body.sha = sha;
        }

        const uploadResponse = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
          method: 'PUT',
          headers: createHeaders(accessToken),
          body: JSON.stringify(body)
        });

        if (!uploadResponse.ok) {
          const errorData = await uploadResponse.json().catch(() => ({}));
          const errorMsg = errorData.message || `HTTP ${uploadResponse.status}`;
          
          if (uploadResponse.status === 409 || 
              (uploadResponse.status === 422 && errorMsg.includes('sha'))) {
            return { success: false, error: errorMsg, needRetry: true };
          }
          
          return { success: false, error: errorMsg };
        }

        return { success: true };
      };

      let existingSha = await getExistingFileSha();
      let result = await uploadWithSha(existingSha);
      
      if (result.needRetry) {
        existingSha = await getExistingFileSha();
        if (existingSha) {
          result = await uploadWithSha(existingSha);
        }
      }

      return { success: result.success, error: result.error };
    };

    const chunks: UserScript[][] = [];
    for (let i = 0; i < scripts.length; i += concurrency) {
      chunks.push(scripts.slice(i, i + concurrency));
    }

    for (const chunk of chunks) {
      const results = await Promise.allSettled(
        chunk.map(script => uploadSingleScriptWithRetry(script))
      );

      results.forEach((settledResult, index) => {
        const script = chunk[index];
        if (settledResult.status === 'fulfilled') {
          if (settledResult.value.success) {
            result.uploaded++;
          } else {
            result.errors.push(`Failed to upload '${script.name}': ${settledResult.value.error}`);
          }
        } else {
          const errorMsg = settledResult.reason instanceof Error ? settledResult.reason.message : 'Unknown error';
          result.errors.push(`Failed to upload '${script.name}': ${errorMsg}`);
          console.error(`[GitHubRepo] Failed to upload script '${script.name}':`, settledResult.reason);
        }
      });
    }

    return result;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('Failed to upload scripts');
  }
}

export async function deleteFile(
  path: string,
  message: string,
  sha: string,
  owner?: string,
  repo?: string
): Promise<void> {
  try {
    const accessToken = await getAccessToken();
    const repoOwner = owner || await getOwner();
    const repoName = repo || getScriptRepoName();

    const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
      method: 'DELETE',
      headers: createHeaders(accessToken),
      body: JSON.stringify({
        message,
        sha
      })
    });

    if (!response.ok) {
      return await handleApiError(response, 'Delete file');
    }
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('Failed to delete file');
  }
}

export async function getFileSha(
  path: string,
  owner?: string,
  repo?: string
): Promise<string | null> {
  const contents = await getRepoContents(path, owner, repo) as GitHubContent;
  return contents && contents.sha ? contents.sha : null;
}

export async function ensureRepoExists(): Promise<GitHubRepo> {
  let repo = await checkRepoExists();
  
  if (!repo) {
    repo = await createScriptRepo();
  }
  
  return repo;
}

export async function uploadSingleScript(
  script: { name: string; code: string },
  owner?: string,
  repo?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const accessToken = await getAccessToken();
    const repoOwner = owner || await getOwner();
    const repoName = repo || getScriptRepoName();

    const fileName = toScriptFileName(script.name);
    const path = fileName;

    const getExistingFileSha = async (): Promise<string | null> => {
      const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
        method: 'GET',
        headers: createHeaders(accessToken)
      });
      if (response.status === 404) return null;
      if (!response.ok) return await handleApiError(response, 'Get existing file');
      const existingFile = await response.json() as GitHubContent;
      return existingFile?.sha || null;
    };

    let existingSha = await getExistingFileSha();

    const uploadWithSha = async (sha: string | null): Promise<{ success: boolean; error?: string; needRetry?: boolean }> => {
      const message = sha 
        ? `Update script: ${script.name}` 
        : `Add script: ${script.name}`;

      const body: Record<string, string> = {
        message,
        content: toBase64(script.code)
      };

      if (sha) {
        body.sha = sha;
      }

      const uploadResponse = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
        method: 'PUT',
        headers: createHeaders(accessToken),
        body: JSON.stringify(body)
      });

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json().catch(() => ({}));
        const errorMsg = errorData.message || `HTTP ${uploadResponse.status}`;
        
        if (uploadResponse.status === 409 || 
            (uploadResponse.status === 422 && errorMsg.includes('sha'))) {
          return { success: false, error: errorMsg, needRetry: true };
        }
        
        return { success: false, error: errorMsg };
      }

      return { success: true };
    };

    let result = await uploadWithSha(existingSha);
    
    if (result.needRetry) {
      existingSha = await getExistingFileSha();
      if (existingSha) {
        result = await uploadWithSha(existingSha);
      }
    }

    return { success: result.success, error: result.error };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[GitHubRepo] Failed to upload script '${script.name}':`, error);
    return { success: false, error: errorMsg };
  }
}

export async function checkScriptExistsInRepo(
  scriptName: string,
  owner?: string,
  repo?: string
): Promise<{ exists: boolean; sha?: string }> {
  const accessToken = await getAccessToken();
  const repoOwner = owner || await getOwner();
  const repoName = repo || getScriptRepoName();

  const fileName = toScriptFileName(scriptName);
  const path = fileName;

  const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
    method: 'GET',
    headers: createHeaders(accessToken)
  });

  if (response.status === 404) {
    return { exists: false };
  }

  if (!response.ok) {
    return await handleApiError(response, 'Check script existence');
  }

  const file = await response.json() as GitHubContent;
  return { exists: true, sha: file.sha };
}

export async function deleteScriptFromRepo(
  scriptName: string,
  owner?: string,
  repo?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const accessToken = await getAccessToken();
    const repoOwner = owner || await getOwner();
    const repoName = repo || getScriptRepoName();

    const fileName = toScriptFileName(scriptName);
    const path = fileName;

    const checkResult = await checkScriptExistsInRepo(scriptName, owner, repo);
    if (!checkResult.exists) {
      return { success: true };
    }
    if (!checkResult.sha) {
      return { success: false, error: 'Unable to determine existing file sha' };
    }

    const response = await fetchGitHub(`${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${encodeRepoPath(path)}`, {
      method: 'DELETE',
      headers: createHeaders(accessToken),
      body: JSON.stringify({
        message: `Delete script: ${scriptName}`,
        sha: checkResult.sha
      })
    });

    if (!response.ok) {
      await handleApiError(response, 'Delete script');
    }

    return { success: true };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[GitHubRepo] Failed to delete script '${scriptName}':`, error);
    return { success: false, error: errorMsg };
  }
}
