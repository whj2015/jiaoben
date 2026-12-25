import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIProvider, CustomAIConfig } from '../types';
import { generateScriptWithAI, streamChatResponse } from '../services/ai';
import { resolveProviderCredentials } from '../services/ai/credentials';

vi.mock('../services/ai/credentials', () => ({
  resolveProviderCredentials: vi.fn()
}));

const DEEPSEEK_KEY = 'sk-deepseek-123456';

function useProvider(
  provider: AIProvider,
  apiKey = '',
  customConfig: CustomAIConfig | null = null
): void {
  vi.mocked(resolveProviderCredentials).mockResolvedValue({ provider, apiKey, customConfig });
}

function createChatCompletionResponse(contents: string[], status: number = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const content of contents) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
        );
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

interface ChatBody {
  messages: Array<{ role: string; content: string }>;
  model?: string;
  stream?: boolean;
}

function getBody(init?: RequestInit): ChatBody {
  return JSON.parse(String(init?.body)) as ChatBody;
}

function getUserContent(init?: RequestInit): string {
  return getBody(init).messages.find((message) => message.role === 'user')?.content || '';
}

function getSystemContent(init?: RequestInit): string {
  return getBody(init).messages.find((message) => message.role === 'system')?.content || '';
}

describe('AI Service - Provider Routing', () => {
  const mockFetch = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockImplementation(async () =>
      createChatCompletionResponse(['// ==UserScript==\n// @name Test\n// ==/UserScript==\nconsole.log("ok");'])
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('Input Validation', () => {
    it('should reject empty requirements', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      await expect(generateScriptWithAI('', vi.fn())).rejects.toThrow('Invalid requirement');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject whitespace-only requirements', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      await expect(generateScriptWithAI('   ', vi.fn())).rejects.toThrow('Invalid requirement');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject empty chat messages', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      await expect(streamChatResponse('', vi.fn())).rejects.toThrow('Invalid message');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should truncate long input to 10000 characters', async () => {
      const longInput = 'a'.repeat(15000);
      const onChunk = vi.fn();
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);

      await generateScriptWithAI(longInput, onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(mockFetch.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
      expect(getUserContent(mockFetch.mock.calls[0][1]).length).toBe(10000);
    });
  });

  describe('Provider Routing & Key Handling', () => {
    it('should reject missing DeepSeek API key', async () => {
      useProvider(AIProvider.DEEPSEEK, '');

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject short DeepSeek API keys', async () => {
      useProvider(AIProvider.DEEPSEEK, 'short');

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });

    it('should send DeepSeek requests to the official endpoint', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockResolvedValueOnce(createChatCompletionResponse(['console.log(1);']));
      const onChunk = vi.fn();

      await generateScriptWithAI('test', onChunk);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
      const init = mockFetch.mock.calls[0][1];
      expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${DEEPSEEK_KEY}`);
      const body = getBody(init);
      expect(body.model).toBe('deepseek-chat');
      expect(body.stream).toBe(true);
      expect(body.messages[0].role).toBe('system');
      expect(onChunk).toHaveBeenCalledWith('console.log(1);');
    });

    it('should reject custom provider without api url', async () => {
      useProvider(AIProvider.CUSTOM, '', { apiUrl: '', apiKey: 'sk-custom-123456', model: '' });

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject custom provider with a non-http api url', async () => {
      useProvider(AIProvider.CUSTOM, '', {
        apiUrl: 'ftp://example.com/chat',
        apiKey: 'sk-custom-123456',
        model: ''
      });

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow(
        'Custom API URL must be http or https'
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should send custom provider requests to the configured url', async () => {
      useProvider(AIProvider.CUSTOM, '', {
        apiUrl: ' https://api.example.com/v1/chat/completions ',
        apiKey: 'sk-custom-123456',
        model: 'my-model'
      });
      mockFetch.mockResolvedValueOnce(createChatCompletionResponse(['ok']));

      await generateScriptWithAI('test', vi.fn());

      expect(mockFetch.mock.calls[0][0]).toBe('https://api.example.com/v1/chat/completions');
      expect(getBody(mockFetch.mock.calls[0][1]).model).toBe('my-model');
    });
  });

  describe('Prompt Content', () => {
    it('should include the full GM_xmlhttpRequest guidance in new-script mode', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);

      await generateScriptWithAI('test', vi.fn());

      expect(getSystemContent(mockFetch.mock.calls[0][1])).toContain('GM_xmlhttpRequest 用法示例');
    });

    it('should keep the detailed semver upgrade rules in update mode', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);

      await generateScriptWithAI('新增功能', vi.fn(), '// ==UserScript==\n// @version 1.0.0\n');

      const systemContent = getSystemContent(mockFetch.mock.calls[0][1]);
      expect(systemContent).toContain('补丁 (Patch)');
      expect(systemContent).toContain('次要 (Minor)');
      expect(getUserContent(mockFetch.mock.calls[0][1])).toContain('原始代码');
    });

    it('should append context url guidance when provided', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);

      await generateScriptWithAI('test', vi.fn(), undefined, 'https://example.com/page');

      const systemContent = getSystemContent(mockFetch.mock.calls[0][1]);
      expect(systemContent).toContain('https://example.com');
      expect(systemContent).not.toContain('https://example.com/page');
      expect(systemContent).toContain('上下文感知');
    });
  });

  describe('Response Length Limiting', () => {
    it('should limit streamed response to MAX_RESPONSE_LENGTH', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockResolvedValueOnce(
        createChatCompletionResponse(['x'.repeat(60000), 'y'.repeat(60000)])
      );

      let total = 0;
      const onChunk = vi.fn((text: string) => {
        total += text.length;
      });

      await generateScriptWithAI('test', onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(total).toBe(100000);
    });
  });

  describe('Error Handling', () => {
    it('should surface DeepSeek http errors', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow(/DeepSeek API Error: 401/);
    });

    it('should handle timeout errors', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockRejectedValueOnce(new Error('AI request timeout'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('AI request timeout');
    });

    it('should handle network errors', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('Network error');
    });

    it('should surface provider http errors for DeepSeek', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      mockFetch.mockResolvedValueOnce(new Response('rate limited', { status: 429 }));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow(/DeepSeek API Error: 429/);
    });
  });

  describe('Input Sanitization', () => {
    it('should remove control characters from input', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      const onChunk = vi.fn();

      await generateScriptWithAI('test\x00\x1F\x7F', onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(getUserContent(mockFetch.mock.calls[0][1])).toBe('test');
    });

    it('should trim whitespace from input', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      const onChunk = vi.fn();

      await generateScriptWithAI('  test  ', onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(getUserContent(mockFetch.mock.calls[0][1])).toBe('test');
    });
  });

  describe('Chat', () => {
    it('should use the chat system instruction instead of the script prompt', async () => {
      useProvider(AIProvider.DEEPSEEK, DEEPSEEK_KEY);
      const onChunk = vi.fn();

      await streamChatResponse('你好', onChunk);

      const init = mockFetch.mock.calls[0][1];
      expect(getSystemContent(init)).toContain('智能 AI 助手');
      expect(getUserContent(init)).toBe('你好');
      expect(onChunk).toHaveBeenCalled();
    });
  });
});
