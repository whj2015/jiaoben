/**
 * AI provider 适配器的公共流式选项。
 */

export interface ProviderStreamOptions {
  systemInstruction: string;
  userContent: string;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
  /** 仅等响应头的超时；不传则不限时（Service Worker 长任务） */
  timeoutMs?: number;
}
