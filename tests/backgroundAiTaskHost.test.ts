import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFakeChrome, uninstallFakeChrome, type FakeChrome } from './helpers/fakeChrome';

const { runScriptGeneration } = vi.hoisted(() => ({ runScriptGeneration: vi.fn() }));
const { resolveProviderCredentials } = vi.hoisted(() => ({ resolveProviderCredentials: vi.fn() }));

vi.mock('../services/ai/generation', () => ({ runScriptGeneration }));
vi.mock('../services/settingsService', () => ({ resolveProviderCredentials }));

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

const createDeferred = (): Deferred => {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flush = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

let fake: FakeChrome;

describe('background AI task host', () => {
  beforeEach(() => {
    vi.resetModules();
    runScriptGeneration.mockReset();
    resolveProviderCredentials.mockReset();
    resolveProviderCredentials.mockResolvedValue({
      provider: 'DEEPSEEK',
      apiKey: 'test-key',
      customConfig: null
    });
    fake = installFakeChrome();
  });

  afterEach(() => {
    uninstallFakeChrome();
  });

  it('moves from generating to completed and persists streamed chunks', async () => {
    const deferred = createDeferred();
    let onChunk: ((text: string) => void) | undefined;
    runScriptGeneration.mockImplementation(async (request: { onChunk: (text: string) => void }) => {
      onChunk = request.onChunk;
      await deferred.promise;
    });

    const host = await import('../background/aiTaskHost');
    host.initAITaskHost();
    const listener = vi.fn();
    const unsubscribe = host.subscribeAITask(listener);

    const started = await host.startAIGeneration('build a script', 'script-1', 'Demo');
    expect(started.isGenerating).toBe(true);
    expect(fake.localStore.ai_generation_task.status).toBe('generating');
    await flush();

    onChunk?.('first chunk');
    const mid = await host.getAIGenerationStatus();
    expect(mid.isGenerating).toBe(true);
    expect(mid.generatedCode).toBe('first chunk');

    deferred.resolve();
    await flush();

    const done = await host.getAIGenerationStatus();
    expect(done.isGenerating).toBe(false);
    expect(done.generatedCode).toBe('first chunk');
    expect(fake.localStore.ai_generation_task.status).toBe('completed');
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it('cancels an active task and ignores late chunks and resolution', async () => {
    const deferred = createDeferred();
    let onChunk: ((text: string) => void) | undefined;
    runScriptGeneration.mockImplementation((request: { onChunk: (text: string) => void }) => {
      onChunk = request.onChunk;
      return deferred.promise;
    });

    const host = await import('../background/aiTaskHost');
    host.initAITaskHost();
    await host.startAIGeneration('build a script', 'script-1', 'Demo');
    await flush();

    const cancelled = host.cancelAIGeneration();
    expect(cancelled.isGenerating).toBe(false);
    expect(cancelled.error).toBe('USER_CANCELLED');
    expect(fake.localStore.ai_generation_task.error).toBe('USER_CANCELLED');

    onChunk?.('late chunk');
    deferred.resolve();
    await flush();

    const status = await host.getAIGenerationStatus();
    expect(status.isGenerating).toBe(false);
    expect(status.error).toBe('USER_CANCELLED');
    expect(status.generatedCode).toBe('');
  });

  it('times out stale persisted tasks, notifies subscribers, and clears on complete', async () => {
    fake.localStore.ai_generation_task = {
      id: 'stale-task',
      status: 'generating',
      scriptId: 'script-1',
      scriptName: 'Demo',
      progress: '',
      progressKey: 'aiGeneratingProgress',
      generatedCode: '',
      startTime: Date.now() - 200000,
      requirement: 'old task'
    };

    const host = await import('../background/aiTaskHost');
    host.initAITaskHost();
    const listener = vi.fn();
    const unsubscribe = host.subscribeAITask(listener);

    const loaded = await host.getAIGenerationStatus();
    expect(loaded.isGenerating).toBe(false);
    expect(loaded.error).toBe('AI_TIMEOUT');
    expect(fake.localStore.ai_generation_task.status).toBe('error');
    expect(listener).toHaveBeenCalled();

    const finalStatus = await host.completeAIGeneration();
    expect(finalStatus.error).toBe('AI_TIMEOUT');
    expect(fake.localStore.ai_generation_task).toBeUndefined();
    expect(listener).toHaveBeenCalled();

    const idle = await host.getAIGenerationStatus();
    expect(idle.isGenerating).toBe(false);
    expect(idle.generatedCode).toBe('');
    unsubscribe();
  });
});
