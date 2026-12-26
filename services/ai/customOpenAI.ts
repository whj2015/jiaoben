/**
 * 自定义 OpenAI 兼容服务商适配器。
 */

import { CustomAIConfig } from '../../types';
import { DEFAULT_CUSTOM_MODEL } from './constants';
import type { ProviderStreamOptions } from './types';
import { isAllowedCustomApiUrl, isHttpUrl } from './http';
import { streamChatCompletions } from './openaiCompatible';

export interface CustomOpenAIStreamOptions extends ProviderStreamOptions {
  config: CustomAIConfig;
}

export async function streamCustomOpenAI(options: CustomOpenAIStreamOptions): Promise<void> {
  const apiUrl = (options.config.apiUrl || '').trim();
  if (!isHttpUrl(apiUrl)) {
    throw new Error('Custom API URL must be http or https');
  }
  if (!isAllowedCustomApiUrl(apiUrl)) {
    throw new Error('Custom API URL must use https (http is only allowed for localhost)');
  }

  await streamChatCompletions({
    systemInstruction: options.systemInstruction,
    userContent: options.userContent,
    onChunk: options.onChunk,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    apiUrl,
    apiKey: options.config.apiKey,
    model: options.config.model || DEFAULT_CUSTOM_MODEL,
    label: 'Custom'
  });
}
