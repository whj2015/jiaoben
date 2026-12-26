/**
 * DeepSeek 适配器：OpenAI 兼容协议 + 固定端点与模型。
 */

import { DEEPSEEK_ENDPOINT, DEEPSEEK_MODEL } from './constants';
import type { ProviderStreamOptions } from './types';
import { streamChatCompletions } from './openaiCompatible';

export interface DeepSeekStreamOptions extends ProviderStreamOptions {
  apiKey: string;
}

export function streamDeepSeek(options: DeepSeekStreamOptions): Promise<void> {
  return streamChatCompletions({
    ...options,
    apiUrl: DEEPSEEK_ENDPOINT,
    apiKey: options.apiKey,
    model: DEEPSEEK_MODEL,
    label: 'DeepSeek'
  });
}
