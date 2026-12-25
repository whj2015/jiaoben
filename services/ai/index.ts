/**
 * AI 能力对外入口（popup / web 部署）。
 * Service Worker 侧直接使用 generation + credentials + task，避免重复解析输入。
 */

import { STREAM_HEADER_TIMEOUT } from './constants';
import { resolveProviderCredentials } from './credentials';
import { runChatGeneration, runScriptGeneration } from './generation';
import { sanitizeUserInput } from './prompt';

export { MAX_INPUT_LENGTH, MAX_RESPONSE_LENGTH, MAX_OUTPUT_TOKENS, MIN_API_KEY_LENGTH, SSE_IDLE_TIMEOUT } from './constants';
export { readSseStream, parseSseDataLine, SSE_DONE } from './sse';
export { isAllowedCustomApiUrl } from './http';
export {
  buildScriptPrompt,
  sanitizeUserInput,
  truncateCurrentCode,
  extractContextOrigin,
  CHAT_SYSTEM_INSTRUCTION,
  MAX_CURRENT_CODE_LENGTH
} from './prompt';
export { resolveProviderCredentials } from './credentials';
export type { AIProviderCredentials } from './credentials';
export { runScriptGeneration, runChatGeneration, ensureProviderCredentials } from './generation';
export type { ScriptGenerationRequest, ChatGenerationRequest } from './generation';
export {
  appendTaskChunk,
  createGenerationTask,
  markTaskCancelled,
  markTaskCompleted,
  markTaskFailed,
  markTaskTimedOut,
  setTaskProgress,
  toGenerationStatus,
  TASK_PROGRESS
} from './task';

/**
 * 使用已存储的凭据生成/改写用户脚本（popup 与 web 部署）。
 */
export async function generateScriptWithAI(
  requirement: string,
  onChunk: (text: string) => void,
  currentCode?: string,
  contextUrl?: string,
  signal?: AbortSignal
): Promise<void> {
  const sanitizedRequirement = sanitizeUserInput(requirement);
  if (!sanitizedRequirement) {
    throw new Error('Invalid requirement');
  }

  const credentials = await resolveProviderCredentials();
  await runScriptGeneration({
    requirement: sanitizedRequirement,
    currentCode,
    contextUrl,
    credentials,
    onChunk,
    signal,
    timeoutMs: STREAM_HEADER_TIMEOUT
  });
}

/**
 * 使用已存储的凭据进行流式对话。
 */
export async function streamChatResponse(
  message: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const sanitizedMessage = sanitizeUserInput(message);
  if (!sanitizedMessage) {
    throw new Error('Invalid message');
  }

  const credentials = await resolveProviderCredentials();
  await runChatGeneration({
    message: sanitizedMessage,
    credentials,
    onChunk,
    signal,
    timeoutMs: STREAM_HEADER_TIMEOUT
  });
}
