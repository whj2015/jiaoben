import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateScriptWithAI,
  streamChatResponse
} from '../services/geminiService';
import {
  getStoredDeepSeekKey,
  getStoredAIProvider
} from '../services/scriptService';

vi.mock('../services/scriptService', () => ({
  getStoredApiKey: vi.fn(),
  setStoredApiKey: vi.fn(),
  getStoredDeepSeekKey: vi.fn(),
  setStoredDeepSeekKey: vi.fn(),
  getStoredAIProvider: vi.fn(),
  getStoredCustomAIConfig: vi.fn()
}));

function createSseResponse(chunks: string[], status: number = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const text of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`));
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

describe('GeminiService - Server Proxy Tests', () => {
  const mockFetch = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockImplementation(async () =>
      createSseResponse(['// ==UserScript==\n// @name Test\n// ==/UserScript==\nconsole.log("ok");'])
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('Input Validation', () => {
    it('should reject empty requirements', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      await expect(generateScriptWithAI('', vi.fn())).rejects.toThrow('Invalid requirement');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject whitespace-only requirements', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      await expect(generateScriptWithAI('   ', vi.fn())).rejects.toThrow('Invalid requirement');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should reject empty chat messages', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      await expect(streamChatResponse('', vi.fn())).rejects.toThrow('Invalid message');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should truncate long input to 10000 characters', async () => {
      const longInput = 'a'.repeat(15000);
      const onChunk = vi.fn();
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await generateScriptWithAI(longInput, onChunk);

      expect(onChunk).toHaveBeenCalled();
      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe('/api/gemini/stream');
      const body = JSON.parse(String(init?.body));
      expect(body.input.length).toBe(10000);
    });
  });

  describe('Provider Routing & Key Handling', () => {
    it('should route Google Gemini requests to /api/gemini/stream without client API key', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      const onChunk = vi.fn();

      await generateScriptWithAI('test script', onChunk);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toBe('/api/gemini/stream');
      expect(onChunk).toHaveBeenCalled();
    });

    it('should reject missing DeepSeek API key', async () => {
      vi.mocked(getStoredDeepSeekKey).mockResolvedValue('');
      vi.mocked(getStoredAIProvider).mockResolvedValue('DEEPSEEK' as any);

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });

    it('should reject short DeepSeek API keys', async () => {
      vi.mocked(getStoredDeepSeekKey).mockResolvedValue('short');
      vi.mocked(getStoredAIProvider).mockResolvedValue('DEEPSEEK' as any);

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });
  });

  describe('Response Length Limiting', () => {
    it('should limit streamed response to MAX_RESPONSE_LENGTH', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockFetch.mockResolvedValueOnce(
        createSseResponse(['x'.repeat(60000), 'y'.repeat(60000)])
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
    it('should propagate server MISSING_API_KEY error', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'MISSING_API_KEY' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });

    it('should handle timeout errors', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockFetch.mockRejectedValueOnce(new Error('AI request timeout'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('AI request timeout');
    });

    it('should handle network errors', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('Network error');
    });
  });

  describe('Input Sanitization', () => {
    it('should remove control characters from input', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      const onChunk = vi.fn();

      await generateScriptWithAI('test\x00\x1F\x7F', onChunk);

      expect(onChunk).toHaveBeenCalled();
      const body = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
      expect(body.input).toBe('test');
    });

    it('should trim whitespace from input', async () => {
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      const onChunk = vi.fn();

      await generateScriptWithAI('  test  ', onChunk);

      expect(onChunk).toHaveBeenCalled();
      const body = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
      expect(body.input).toBe('test');
    });
  });
});
