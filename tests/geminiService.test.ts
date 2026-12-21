import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateScriptWithAI,
  streamChatResponse
} from '../services/geminiService';
import {
  getStoredApiKey,
  getStoredAIProvider
} from '../services/scriptService';

const mockGenerateContentStream = vi.fn();
const mockSendMessageStream = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn().mockImplementation(() => ({
    models: {
      generateContentStream: mockGenerateContentStream
    },
    chats: {
      create: vi.fn().mockReturnValue({
        sendMessageStream: mockSendMessageStream
      })
    }
  }))
}));

vi.mock('../services/scriptService', () => ({
  getStoredApiKey: vi.fn(),
  setStoredApiKey: vi.fn(),
  getStoredDeepSeekKey: vi.fn(),
  setStoredDeepSeekKey: vi.fn(),
  getStoredAIProvider: vi.fn(),
  getStoredCustomAIConfig: vi.fn()
}));

async function* createMockStream(chunks: string[]) {
  for (const text of chunks) {
    yield { text };
  }
}

describe('GeminiService - Security Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateContentStream.mockImplementation(async () =>
      createMockStream(['// ==UserScript==\n// @name Test\n// ==/UserScript==\nconsole.log("ok");'])
    );
    mockSendMessageStream.mockImplementation(async () =>
      createMockStream(['hello'])
    );
  });

  describe('Input Validation', () => {
    it('should reject empty requirements', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await expect(generateScriptWithAI('', vi.fn())).rejects.toThrow('Invalid requirement');
    });

    it('should reject whitespace-only requirements', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await expect(generateScriptWithAI('   ', vi.fn())).rejects.toThrow('Invalid requirement');
    });

    it('should reject empty chat messages', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await expect(streamChatResponse('', vi.fn())).rejects.toThrow('Invalid message');
    });

    it('should truncate long input to 10000 characters', async () => {
      const longInput = 'a'.repeat(15000);
      const onChunk = vi.fn();

      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await generateScriptWithAI(longInput, onChunk);

      expect(onChunk).toHaveBeenCalled();
      const sentContents = mockGenerateContentStream.mock.calls[0][0].contents as string;
      expect(sentContents.length).toBe(10000);
    });
  });

  describe('API Key Validation', () => {
    it('should reject missing API key', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });

    it('should reject short API keys', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('short');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('MISSING_API_KEY');
    });

    it('should accept valid API keys', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      const onChunk = vi.fn();

      await generateScriptWithAI('test', onChunk);

      expect(onChunk).toHaveBeenCalled();
    });
  });

  describe('Response Length Limiting', () => {
    it('should limit response to MAX_RESPONSE_LENGTH', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      mockGenerateContentStream.mockImplementationOnce(async () =>
        createMockStream(['x'.repeat(60000), 'y'.repeat(60000)])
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
    it('should handle timeout errors', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockGenerateContentStream.mockRejectedValueOnce(new Error('AI request timeout'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('AI request timeout');
    });

    it('should handle network errors', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);
      mockGenerateContentStream.mockRejectedValueOnce(new Error('Network error'));

      await expect(generateScriptWithAI('test', vi.fn())).rejects.toThrow('Network error');
    });
  });

  describe('Input Sanitization', () => {
    it('should remove control characters from input', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      const onChunk = vi.fn();

      await generateScriptWithAI('test\x00\x1F\x7F', onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(mockGenerateContentStream.mock.calls[0][0].contents).toBe('test');
    });

    it('should trim whitespace from input', async () => {
      vi.mocked(getStoredApiKey).mockResolvedValue('valid-api-key-12345');
      vi.mocked(getStoredAIProvider).mockResolvedValue('GOOGLE' as any);

      const onChunk = vi.fn();

      await generateScriptWithAI('  test  ', onChunk);

      expect(onChunk).toHaveBeenCalled();
      expect(mockGenerateContentStream.mock.calls[0][0].contents).toBe('test');
    });
  });
});
