import { describe, it, expect, vi } from 'vitest';
import { parseSseDataLine, readSseStream, SSE_DONE } from '../services/ai/sse';

function streamResponse(parts: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

const extractText = (payload: unknown): string | null => {
  const text = (payload as { text?: unknown } | null)?.text;
  return typeof text === 'string' ? text : null;
};

describe('SSE parser', () => {
  describe('parseSseDataLine', () => {
    it('accepts both "data: " and "data:" prefixes', () => {
      expect(parseSseDataLine('data: {"text":"a"}')).toBe('{"text":"a"}');
      expect(parseSseDataLine('data:{"text":"a"}')).toBe('{"text":"a"}');
    });

    it('returns null for comments, event lines and blank lines', () => {
      expect(parseSseDataLine(': ping')).toBeNull();
      expect(parseSseDataLine('event: message')).toBeNull();
      expect(parseSseDataLine('')).toBeNull();
      expect(parseSseDataLine('id: 42')).toBeNull();
    });

    it('extracts the [DONE] marker', () => {
      expect(parseSseDataLine(`data: ${SSE_DONE}`)).toBe(SSE_DONE);
    });
  });

  describe('readSseStream', () => {
    it('emits text deltas from each data event', async () => {
      const onDelta = vi.fn();
      const response = streamResponse([
        'data: {"text":"he"}\n\n',
        'data: {"text":"llo"}\n\n',
        'data: [DONE]\n\n'
      ]);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta.mock.calls.map((call) => call[0])).toEqual(['he', 'llo']);
    });

    it('handles CRLF line endings and data without a space', async () => {
      const onDelta = vi.fn();
      const response = streamResponse(['data:{"text":"a"}\r\n\r\ndata:{"text":"b"}\r\n\r\n']);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta.mock.calls.map((call) => call[0])).toEqual(['a', 'b']);
    });

    it('reassembles an event split across chunks', async () => {
      const onDelta = vi.fn();
      const response = streamResponse(['data: {"te', 'xt":"split"}\n\n', 'data: {"text":"next"}\n\n']);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta.mock.calls.map((call) => call[0])).toEqual(['split', 'next']);
    });

    it('stops at [DONE] and ignores trailing events', async () => {
      const onDelta = vi.fn();
      const response = streamResponse([
        'data: {"text":"a"}\n\n',
        'data: [DONE]\n\n',
        'data: {"text":"should-not-appear"}\n\n'
      ]);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta.mock.calls.map((call) => call[0])).toEqual(['a']);
    });

    it('flushes a trailing event without a final newline', async () => {
      const onDelta = vi.fn();
      const response = streamResponse(['data: {"text":"tail"}']);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta).toHaveBeenCalledWith('tail');
    });

    it('ignores comment lines and malformed JSON', async () => {
      const onDelta = vi.fn();
      const response = streamResponse([
        ': keep-alive\n\n',
        'data: not-json\n\n',
        'data: {"text":"ok"}\n\n'
      ]);

      await readSseStream(response, { extractDelta: extractText, onDelta });

      expect(onDelta).toHaveBeenCalledTimes(1);
      expect(onDelta).toHaveBeenCalledWith('ok');
    });

    it('throws when an event carries an error field', async () => {
      const response = streamResponse(['data: {"error":"MISSING_API_KEY"}\n\n']);

      await expect(readSseStream(response, { extractDelta: extractText, onDelta: vi.fn() })).rejects.toThrow(
        'MISSING_API_KEY'
      );
    });

    it('caps output at maxLength and stops reading', async () => {
      const onDelta = vi.fn();
      const response = streamResponse([
        'data: {"text":"abc"}\n\n',
        'data: {"text":"def"}\n\n',
        'data: {"text":"ghi"}\n\n'
      ]);

      await readSseStream(response, { extractDelta: extractText, onDelta, maxLength: 5 });

      expect(onDelta.mock.calls.map((call) => call[0])).toEqual(['abc', 'de']);
    });

    it('rejects with AbortError when the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const response = streamResponse(['data: {"text":"a"}\n\n']);

      await expect(
        readSseStream(response, {
          extractDelta: extractText,
          onDelta: vi.fn(),
          signal: controller.signal
        })
      ).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('throws when the response has no body', async () => {
      const response = new Response(null, { status: 200 });

      await expect(
        readSseStream(response, { extractDelta: extractText, onDelta: vi.fn() })
      ).rejects.toThrow('No response body');
    });

    it('rejects when the stream stays idle beyond the idle timeout', async () => {
      const cancel = vi.fn(async () => undefined);
      const reader = {
        read: vi.fn(() => new Promise<ReadableStreamReadResult<Uint8Array>>(() => undefined)),
        cancel
      };
      const response = {
        body: { getReader: () => reader }
      } as unknown as Response;

      await expect(
        readSseStream(response, {
          extractDelta: extractText,
          onDelta: vi.fn(),
          idleTimeoutMs: 20
        })
      ).rejects.toThrow(/idle timeout/i);
      expect(cancel).toHaveBeenCalled();
    });
  });
});
