/**
 * AI 生成任务状态机（统一 Service Worker 的 currentTask 与 web 端 webTask）。
 * 只做纯函数式的状态流转，持久化由调用方负责。
 */

import { AIGenerationStatus, AIGenerationTask } from '../../types';
import { stripMarkdownCodeFences } from '../../utils/aiCode';

export const TASK_PROGRESS = {
  generating: 'aiGeneratingProgress',
  completed: 'aiGenerateComplete',
  failed: 'aiGenerateFailed',
  cancelled: 'aiGenerateCancelled'
} as const;

export const TASK_ERROR = {
  cancelled: 'USER_CANCELLED',
  timeout: 'AI_TIMEOUT'
} as const;

export interface CreateTaskParams {
  scriptId: string | null;
  scriptName: string;
  requirement: string;
  currentCode?: string;
  contextUrl?: string;
  now?: number;
}

export function createGenerationTask(params: CreateTaskParams): AIGenerationTask {
  const now = params.now ?? Date.now();
  return {
    id: now.toString() + Math.random().toString(36).substring(2, 9),
    status: 'generating',
    scriptId: params.scriptId,
    scriptName: params.scriptName,
    progress: '',
    progressKey: TASK_PROGRESS.generating,
    generatedCode: '',
    startTime: now,
    lastActivityAt: now,
    requirement: params.requirement,
    currentCode: params.currentCode,
    contextUrl: params.contextUrl
  };
}

export function isTaskGenerating(task: AIGenerationTask | null | undefined): boolean {
  return Boolean(task && task.status === 'generating');
}

export function setTaskProgress(task: AIGenerationTask, now: number = Date.now()): void {
  if (!isTaskGenerating(task)) return;
  task.progressKey = TASK_PROGRESS.generating;
  task.progressMeta = task.generatedCode.split('\n').length;
  task.lastActivityAt = now;
}

/** 追加流式片段（保留原始输出，完成时统一剥离代码围栏）。 */
export function appendTaskChunk(task: AIGenerationTask, text: string, now: number = Date.now()): void {
  if (!isTaskGenerating(task)) return;
  task.generatedCode += text;
  setTaskProgress(task, now);
}

export function markTaskCompleted(task: AIGenerationTask): void {
  if (!isTaskGenerating(task)) return;
  task.generatedCode = stripMarkdownCodeFences(task.generatedCode);
  task.status = 'completed';
  task.progressKey = TASK_PROGRESS.completed;
  task.progressMeta = undefined;
}

export function markTaskFailed(task: AIGenerationTask, error: unknown): void {
  if (!isTaskGenerating(task)) return;
  const message = error instanceof Error ? error.message : String(error);
  task.status = 'error';
  task.error = message === 'MISSING_API_KEY' ? 'MISSING_API_KEY' : message;
  task.progressKey = TASK_PROGRESS.failed;
  task.progressMeta = undefined;
}

export function markTaskCancelled(task: AIGenerationTask): void {
  if (!isTaskGenerating(task)) return;
  task.status = 'error';
  task.error = TASK_ERROR.cancelled;
  task.progressKey = TASK_PROGRESS.cancelled;
  task.progressMeta = undefined;
}

/** 任务超过 staleMs 仍未结束则判定超时，返回是否发生了流转。 */
export function markTaskTimedOut(
  task: AIGenerationTask,
  staleMs: number,
  now: number = Date.now()
): boolean {
  if (task.status !== 'generating') return false;
  const lastActivity = task.lastActivityAt ?? task.startTime;
  if (now - lastActivity <= staleMs) return false;
  task.status = 'error';
  task.error = TASK_ERROR.timeout;
  return true;
}

export function toGenerationStatus(task: AIGenerationTask | null): AIGenerationStatus {
  if (!task) {
    return {
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: '',
      generatedCode: ''
    };
  }
  return {
    isGenerating: task.status === 'generating',
    scriptId: task.scriptId,
    scriptName: task.scriptName,
    progress: task.progress,
    progressKey: task.progressKey,
    progressMeta: task.progressMeta,
    generatedCode: task.generatedCode,
    error: task.error
  };
}
