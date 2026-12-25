/**
 * 生成/对话的统一入口：校验凭据 → 选择 provider → 消费流式响应。
 * Service Worker 与 popup 都走这里，只传入各自已解析的凭据。
 */

import { AIProvider } from '../../types';
import type { AIProviderCredentials } from './credentials';
import { streamCustomOpenAI } from './customOpenAI';
import { streamDeepSeek } from './deepseek';
import { TimeoutError, validateApiKey } from './http';
import { buildScriptPrompt, CHAT_SYSTEM_INSTRUCTION, sanitizeUserInput } from './prompt';

export interface StreamGenerationBase {
  credentials: AIProviderCredentials;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
  /** 仅等响应头的超时；Service Worker 不传 */
  timeoutMs?: number;
}

export interface ScriptGenerationRequest extends StreamGenerationBase {
  requirement: string;
  currentCode?: string;
  contextUrl?: string;
}

export interface ChatGenerationRequest extends StreamGenerationBase {
  message: string;
}

/**
 * 各 provider 的凭据前置校验，错误文案与既有实现保持一致。
 */
export function ensureProviderCredentials(credentials: AIProviderCredentials): void {
  if (credentials.provider === AIProvider.CUSTOM) {
    const config = credentials.customConfig;
    if (!config?.apiUrl?.trim() || !validateApiKey(config.apiKey)) {
      throw new Error('MISSING_API_KEY');
    }
    return;
  }

  if (credentials.provider === AIProvider.DEEPSEEK && !validateApiKey(credentials.apiKey)) {
    throw new Error('MISSING_API_KEY');
  }
}

async function streamWithProvider(
  base: StreamGenerationBase,
  systemInstruction: string,
  userContent: string
): Promise<void> {
  ensureProviderCredentials(base.credentials);

  const options = {
    systemInstruction,
    userContent,
    onChunk: base.onChunk,
    signal: base.signal,
    timeoutMs: base.timeoutMs
  };

  try {
    if (base.credentials.provider === AIProvider.CUSTOM && base.credentials.customConfig) {
      await streamCustomOpenAI({ ...options, config: base.credentials.customConfig });
    } else if (base.credentials.provider === AIProvider.DEEPSEEK) {
      await streamDeepSeek({ ...options, apiKey: base.credentials.apiKey });
    } else {
      throw new Error('Unsupported AI provider');
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    console.error('[AIService] Stream error:', error);
    if (error instanceof TimeoutError) {
      throw new Error('AI request timeout');
    }
    throw error;
  }
}

export async function runScriptGeneration(request: ScriptGenerationRequest): Promise<void> {
  const requirement = sanitizeUserInput(request.requirement);
  if (!requirement) {
    throw new Error('Invalid requirement');
  }

  const { systemInstruction, userContent } = buildScriptPrompt({
    requirement,
    currentCode: request.currentCode,
    contextUrl: request.contextUrl
  });

  await streamWithProvider(request, systemInstruction, userContent);
}

export async function runChatGeneration(request: ChatGenerationRequest): Promise<void> {
  const message = sanitizeUserInput(request.message);
  if (!message) {
    throw new Error('Invalid message');
  }

  await streamWithProvider(request, CHAT_SYSTEM_INSTRUCTION, message);
}
