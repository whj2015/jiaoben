/**
 * 统一的 SSE 解析器。
 * 兼容各家的格式差异：
 * - `data: {...}` 与 `data:{...}`（有无空格）
 * - `\n` 与 `\r\n` 换行、事件被 chunk 边界切断
 * - `[DONE]` 结束标记、注释行（`: ping`）与非 data 行
 * - 最后一个事件没有换行结尾
 */

import { MAX_RESPONSE_LENGTH, SSE_IDLE_TIMEOUT } from './constants';
import { TimeoutError } from './http';

export const SSE_DATA_PREFIX = 'data:';
export const SSE_DONE = '[DONE]';

export interface SseReadOptions {
  /** 从单条 JSON 事件里提取增量文本，返回空表示忽略该事件 */
  extractDelta: (payload: unknown) => string | null | undefined;
  onDelta: (text: string) => void;
  signal?: AbortSignal;
  /** 累积文本上限，达到后停止读取 */
  maxLength?: number;
  /** 两次数据之间的空闲超时，默认 30s */
  idleTimeoutMs?: number;
}

/**
 * 解析一行 SSE，返回 data 内容；非 data 行返回 null，空 data 返回空字符串。
 */
export function parseSseDataLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith(SSE_DATA_PREFIX)) return null;
  return trimmed.slice(SSE_DATA_PREFIX.length).trim();
}

function createAbortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

/**
 * 读取 SSE 响应流并逐段回调文本，返回时代表流已结束或被主动截断。
 */
export async function readSseStream(response: Response, options: SseReadOptions): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('No response body');
  }

  const decoder = new TextDecoder();
  const maxLength = options.maxLength ?? MAX_RESPONSE_LENGTH;
  const idleTimeoutMs = options.idleTimeoutMs ?? SSE_IDLE_TIMEOUT;
  let buffer = '';
  let total = 0;
  let finished = false;

  const readNext = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    if (options.signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    if (!idleTimeoutMs || idleTimeoutMs <= 0) {
      return reader.read();
    }
    return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        options.signal?.removeEventListener('abort', onAbort);
      };

      const settle = (callback: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        callback();
      };

      const onAbort = () => settle(() => reject(createAbortError()));

      timer = setTimeout(() => {
        settle(() =>
          reject(new TimeoutError(`SSE stream idle timeout after ${idleTimeoutMs}ms`))
        );
      }, idleTimeoutMs);
      options.signal?.addEventListener('abort', onAbort, { once: true });

      reader.read().then(
        (result) => settle(() => resolve(result)),
        (error) => settle(() => reject(error))
      );
    });
  };

  const handleLine = (line: string): boolean => {
    const data = parseSseDataLine(line);
    if (!data) return false;
    if (data === SSE_DONE) return true;

    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return false;
    }

    if (payload && typeof payload === 'object' && (payload as { error?: unknown }).error) {
      throw new Error(String((payload as { error: unknown }).error));
    }

    const delta = options.extractDelta(payload);
    if (!delta) return false;

    const remaining = maxLength - total;
    if (delta.length > remaining) {
      if (remaining > 0) {
        options.onDelta(delta.substring(0, remaining));
        total = maxLength;
      }
      return true;
    }

    options.onDelta(delta);
    total += delta.length;
    return false;
  };

  while (!finished) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }

    let readResult: ReadableStreamReadResult<Uint8Array>;
    try {
      readResult = await readNext();
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    }
    const { done, value } = readResult;
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (handleLine(line)) {
        finished = true;
        break;
      }
    }
  }

  if (!finished && buffer) {
    finished = handleLine(buffer);
  }

  if (finished) {
    await reader.cancel().catch(() => undefined);
  }
}
