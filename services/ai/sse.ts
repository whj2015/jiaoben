/**
 * 统一的 SSE 解析器。
 * 兼容各家的格式差异：
 * - `data: {...}` 与 `data:{...}`（有无空格）
 * - `\n` 与 `\r\n` 换行、事件被 chunk 边界切断
 * - `[DONE]` 结束标记、注释行（`: ping`）与非 data 行
 * - 最后一个事件没有换行结尾
 */

import { MAX_RESPONSE_LENGTH } from './constants';

export const SSE_DATA_PREFIX = 'data:';
export const SSE_DONE = '[DONE]';

export interface SseReadOptions {
  /** 从单条 JSON 事件里提取增量文本，返回空表示忽略该事件 */
  extractDelta: (payload: unknown) => string | null | undefined;
  onDelta: (text: string) => void;
  signal?: AbortSignal;
  /** 累积文本上限，达到后停止读取 */
  maxLength?: number;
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
  let buffer = '';
  let total = 0;
  let finished = false;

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

    const { done, value } = await reader.read();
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
