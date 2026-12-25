import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIProvider } from '../types';
import { streamDeepSeek } from '../services/ai/deepseek';
import { streamCustomOpenAI } from '../services/ai/customOpenAI';
import { runScriptGeneration } from '../services/ai/generation';

function sseResponse(events: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(event));
      }
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

function openAiEvents(contents: string[]): string[] {
  return [
    ...contents.map(
      (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
    ),
    'data: [DONE]\n\n'
  ];
}

const baseOptions = {
  systemInstruction: 'sys',
  userContent: 'user',
  onChunk: () => undefined
};

describe('AI provider adapters', () => {
  const mockFetch = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('deepseek adapter', () => {
    it('sends an OpenAI-compatible streaming request', async () => {
      mockFetch.mockResolvedValueOnce(sseResponse(openAiEvents(['a', 'b'])));
      const onChunk = vi.fn();

      await streamDeepSeek({ ...baseOptions, onChunk, apiKey: 'sk-deepseek-123456' });

      expect(mockFetch.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
      const init = mockFetch.mock.calls[0][1];
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-deepseek-123456');
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({ model: 'deepseek-chat', stream: true, max_tokens: 8192 });
      expect(body.messages).toEqual([
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'user' }
      ]);
      expect(onChunk.mock.calls.map((call) => call[0])).toEqual(['a', 'b']);
    });

    it('rejects with AbortError when aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      mockFetch.mockResolvedValueOnce(sseResponse(openAiEvents(['a'])));

      await expect(
        streamDeepSeek({ ...baseOptions, apiKey: 'sk-deepseek-123456', signal: controller.signal })
      ).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('reports http errors with the provider label', async () => {
      mockFetch.mockResolvedValueOnce(new Response('boom', { status: 502 }));

      await expect(streamDeepSeek({ ...baseOptions, apiKey: 'sk-deepseek-123456' })).rejects.toThrow(
        /DeepSeek API Error: 502/
      );
    });
  });

  describe('custom OpenAI-compatible adapter', () => {
    it('trims the configured url and uses the configured model', async () => {
      mockFetch.mockResolvedValueOnce(sseResponse(openAiEvents(['x'])));

      await streamCustomOpenAI({
        ...baseOptions,
        config: { apiUrl: ' https://api.example.com/v1/chat ', apiKey: 'sk-custom-123456', model: '' }
      });

      expect(mockFetch.mock.calls[0][0]).toBe('https://api.example.com/v1/chat');
      const body = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
      expect(body.model).toBe('gpt-3.5-turbo');
    });

    it('rejects non-http urls before fetching', async () => {
      await expect(
        streamCustomOpenAI({
          ...baseOptions,
          config: { apiUrl: 'file:///tmp/x', apiKey: 'sk-custom-123456', model: 'm' }
        })
      ).rejects.toThrow('Custom API URL must be http or https');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('rejects insecure http endpoints for non-local hosts', async () => {
      await expect(
        streamCustomOpenAI({
          ...baseOptions,
          config: { apiUrl: 'http://api.example.com/v1/chat', apiKey: 'sk-custom-123456', model: 'm' }
        })
      ).rejects.toThrow(/must use https/i);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('allows http endpoints on localhost', async () => {
      mockFetch.mockResolvedValueOnce(sseResponse(openAiEvents(['ok'])));

      await streamCustomOpenAI({
        ...baseOptions,
        config: { apiUrl: 'http://localhost:11434/v1/chat', apiKey: 'sk-custom-123456', model: 'm' }
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:11434/v1/chat');
    });
  });

  describe('generation layer', () => {
    it('converts provider timeouts to "AI request timeout"', async () => {
      mockFetch.mockImplementationOnce(() => new Promise<Response>(() => undefined));

      await expect(
        runScriptGeneration({
          requirement: 'test',
          credentials: { provider: AIProvider.DEEPSEEK, apiKey: 'sk-deepseek-123456', customConfig: null },
          onChunk: vi.fn(),
          timeoutMs: 5
        })
      ).rejects.toThrow('AI request timeout');
    });

    it('rejects empty requirements before touching the network', async () => {
      await expect(
        runScriptGeneration({
          requirement: '   ',
          credentials: { provider: AIProvider.DEEPSEEK, apiKey: 'sk-deepseek-123456', customConfig: null },
          onChunk: vi.fn()
        })
      ).rejects.toThrow('Invalid requirement');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('requires a usable custom provider configuration', async () => {
      await expect(
        runScriptGeneration({
          requirement: 'test',
          credentials: {
            provider: AIProvider.CUSTOM,
            apiKey: 'sk-custom-123456',
            customConfig: { apiUrl: '', apiKey: 'sk-custom-123456', model: '' }
          },
          onChunk: vi.fn()
        })
      ).rejects.toThrow('MISSING_API_KEY');
    });
  });
});
