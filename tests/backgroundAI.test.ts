import { describe, it, expect, vi, beforeEach } from 'vitest';

const { generateScriptWithAI } = vi.hoisted(() => ({
  generateScriptWithAI: vi.fn()
}));

vi.mock('../services/ai', () => ({ generateScriptWithAI }));

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

const createDeferred = (): Deferred => {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // 防止未处理的 rejection 影响测试进程
  promise.catch(() => {});
  return { promise, resolve, reject };
};

describe('web AI fallback generation guard', () => {
  beforeEach(() => {
    vi.resetModules();
    generateScriptWithAI.mockReset();
  });

  it('ignores late callbacks from a cancelled task after starting a new one', async () => {
    const first = createDeferred();
    const second = createDeferred();
    const chunkCallbacks: Array<(text: string) => void> = [];

    generateScriptWithAI.mockImplementation(
      (
        _requirement: string,
        onChunk: (text: string) => void
      ) => {
        chunkCallbacks.push(onChunk);
        return chunkCallbacks.length === 1 ? first.promise : second.promise;
      }
    );

    const ai = await import('../services/backgroundAI');
    await ai.startAIGeneration('first task', 'script-1', 'Demo');
    await ai.cancelAIGeneration();
    await ai.startAIGeneration('second task', 'script-1', 'Demo');

    // 旧任务的 chunk 与 resolve 不得影响新任务
    chunkCallbacks[0]('stale chunk');
    first.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    let status = await ai.getAIGenerationStatus();
    expect(status.isGenerating).toBe(true);
    expect(status.generatedCode).toBe('');

    chunkCallbacks[1]('fresh chunk');
    second.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    status = await ai.getAIGenerationStatus();
    expect(status.isGenerating).toBe(false);
    expect(status.generatedCode).toBe('fresh chunk');
    expect(status.error).toBeUndefined();
  });

  it('keeps cancelled status when the aborted task rejects later', async () => {
    const deferred = createDeferred();
    const callbacks: Array<(text: string) => void> = [];
    generateScriptWithAI.mockImplementation(
      (_requirement: string, onChunk: (text: string) => void) => {
        callbacks.push(onChunk);
        return deferred.promise;
      }
    );

    const ai = await import('../services/backgroundAI');
    await ai.startAIGeneration('task', 'script-1', 'Demo');
    await ai.cancelAIGeneration();
    callbacks[0]('late');
    deferred.reject(new Error('network down'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const status = await ai.getAIGenerationStatus();
    expect(status.isGenerating).toBe(false);
    expect(status.error).toBe('USER_CANCELLED');
    expect(status.generatedCode).toBe('');
  });
});
