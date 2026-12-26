/**
 * OpenAI 兼容（chat/completions + stream）的公共实现，
 * DeepSeek 与自定义服务商都复用这一段。
 */

import { MAX_OUTPUT_TOKENS } from './constants';
import { readErrorBody, withTimeout } from './http';
import { readSseStream } from './sse';
import type { ProviderStreamOptions } from './types';

export interface ChatCompletionsOptions extends ProviderStreamOptions {
  apiUrl: string;
  apiKey: string;
  model: string;
  /** 错误信息前缀，例如 DeepSeek / Custom */
  label: string;
}

interface ChatCompletionChunk {
  choices?: Array<{ delta?: { content?: string | null } }>;
}

function buildMessages(systemInstruction: string, userContent: string): Array<{ role: string; content: string }> {
  const messages: Array<{ role: string; content: string }> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: userContent });
  return messages;
}

export async function streamChatCompletions(options: ChatCompletionsOptions): Promise<void> {
  const fetchPromise = fetch(options.apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${options.apiKey}`
    },
    body: JSON.stringify({
      model: options.model,
      messages: buildMessages(options.systemInstruction, options.userContent),
      stream: true,
      max_tokens: MAX_OUTPUT_TOKENS
    }),
    signal: options.signal
  });

  const response = options.timeoutMs
    ? await withTimeout(fetchPromise, options.timeoutMs, options.signal)
    : await fetchPromise;

  if (!response.ok) {
    const errText = await readErrorBody(response);
    throw new Error(`${options.label} API Error: ${response.status} ${response.statusText} - ${errText}`);
  }

  await readSseStream(response, {
    signal: options.signal,
    extractDelta: (payload) =>
      (payload as ChatCompletionChunk | null)?.choices?.[0]?.delta?.content ?? null,
    onDelta: options.onChunk
  });
}
