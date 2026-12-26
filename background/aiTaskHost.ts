/**
 * AI 生成任务宿主：任务生命周期、状态机、落盘与状态订阅。
 * 不触碰 tabs 与 GM 通道；只通过 chrome.storage.local 持久化当前任务。
 */

import { AIGenerationStatus, AIGenerationTask } from '../types';
import { resolveProviderCredentials } from '../services/settingsService';
import { runScriptGeneration } from '../services/ai/generation';
import {
  appendTaskChunk,
  createGenerationTask,
  isTaskGenerating,
  markTaskCancelled,
  markTaskCompleted,
  markTaskFailed,
  markTaskTimedOut,
  toGenerationStatus
} from '../services/ai/task';

/** 生成任务超过该时长没有新的流式活动则判定为超时（请求超时 120s + 30s 缓冲） */
const AI_TASK_STALE_TIMEOUT = 150000;
const SAVE_TASK_THROTTLE_MS = 300;

let currentTask: AIGenerationTask | null = null;
let currentGenerationId = 0;
let abortController: AbortController | null = null;
let saveTaskTimer: ReturnType<typeof setTimeout> | null = null;
let initialized = false;

type AITaskListener = (status: AIGenerationStatus) => void;
const listeners = new Set<AITaskListener>();

/** 订阅当前任务状态；任务启动、流式输出、完成、失败、取消、超时与清理时触发。 */
export function subscribeAITask(listener: AITaskListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyAITask(): void {
  const status = toGenerationStatus(currentTask);
  listeners.forEach((listener) => {
    try {
      listener(status);
    } catch (error) {
      console.warn('[Background] AI task listener failed:', error);
    }
  });
}

/** 模块级单例显式初始化（幂等）；任务仍按需从存储懒加载，不改变既有启动语义。 */
export function initAITaskHost(): void {
  if (initialized) return;
  initialized = true;
}

function isActiveGeneration(task: AIGenerationTask, generationId: number): boolean {
  return (
    currentGenerationId === generationId &&
    currentTask === task &&
    isTaskGenerating(task)
  );
}

async function saveGenerationTask(task: AIGenerationTask): Promise<void> {
  if (saveTaskTimer) {
    clearTimeout(saveTaskTimer);
    saveTaskTimer = null;
  }
  try {
    await chrome.storage.local.set({ ai_generation_task: task });
  } catch (e) {
    console.error('[Background] Failed to save generation task:', e);
  }
}

function scheduleSaveGenerationTask(task: AIGenerationTask): void {
  if (saveTaskTimer) return;
  saveTaskTimer = setTimeout(() => {
    saveTaskTimer = null;
    if (currentTask && currentTask.id === task.id) {
      chrome.storage.local.set({ ai_generation_task: currentTask }).catch((e) => {
        console.error('[Background] Failed to save generation task:', e);
      });
    }
  }, SAVE_TASK_THROTTLE_MS);
}

async function loadGenerationTask(): Promise<AIGenerationTask | null> {
  try {
    const result = await chrome.storage.local.get(['ai_generation_task']);
    return result.ai_generation_task || null;
  } catch {
    return null;
  }
}

async function clearGenerationTask(): Promise<void> {
  if (saveTaskTimer) {
    clearTimeout(saveTaskTimer);
    saveTaskTimer = null;
  }
  try {
    await chrome.storage.local.remove(['ai_generation_task']);
  } catch (e) {
    console.error('[Background] Failed to clear generation task:', e);
  }
}

async function executeAIGeneration(
  task: AIGenerationTask,
  generationId: number,
  signal: AbortSignal
): Promise<void> {
  const credentials = await resolveProviderCredentials();
  if (!isActiveGeneration(task, generationId)) return;

  await runScriptGeneration({
    requirement: task.requirement,
    currentCode: task.currentCode,
    contextUrl: task.contextUrl,
    credentials,
    signal,
    onChunk: (text: string) => {
      // 旧任务回调不得影响取消后启动的新任务
      if (!isActiveGeneration(task, generationId)) return;
      appendTaskChunk(task, text);
      scheduleSaveGenerationTask(task);
      notifyAITask();
    }
  });
}

export async function startAIGeneration(
  requirement: string,
  scriptId: string | null,
  scriptName: string,
  currentCode?: string,
  contextUrl?: string
): Promise<AIGenerationStatus> {
  if (currentTask && isTaskGenerating(currentTask)) {
    return toGenerationStatus(currentTask);
  }

  const generationId = ++currentGenerationId;
  const controller = new AbortController();
  abortController = controller;

  const task = createGenerationTask({
    scriptId,
    scriptName,
    requirement,
    currentCode,
    contextUrl
  });
  currentTask = task;

  await saveGenerationTask(task);
  notifyAITask();

  executeAIGeneration(task, generationId, controller.signal)
    .then(async () => {
      if (!isActiveGeneration(task, generationId)) return;
      markTaskCompleted(task);
      await saveGenerationTask(task);
      notifyAITask();
    })
    .catch(async (error) => {
      if (!isActiveGeneration(task, generationId)) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      markTaskFailed(task, error);
      await saveGenerationTask(task);
      notifyAITask();
    });

  return toGenerationStatus(task);
}

export function cancelAIGeneration(): AIGenerationStatus {
  // 使所有旧回调立即失效
  currentGenerationId += 1;

  if (abortController) {
    abortController.abort();
    abortController = null;
  }

  const task = currentTask;
  if (task && isTaskGenerating(task)) {
    markTaskCancelled(task);
    void saveGenerationTask(task);
  }

  notifyAITask();
  return toGenerationStatus(currentTask);
}

export async function getAIGenerationStatus(): Promise<AIGenerationStatus> {
  if (!currentTask) {
    currentTask = await loadGenerationTask();

    if (currentTask && markTaskTimedOut(currentTask, AI_TASK_STALE_TIMEOUT)) {
      await saveGenerationTask(currentTask);
    }
    if (currentTask) notifyAITask();
  }

  return toGenerationStatus(currentTask);
}

export async function completeAIGeneration(): Promise<AIGenerationStatus> {
  const status = await getAIGenerationStatus();

  if (currentTask && (currentTask.status === 'completed' || currentTask.status === 'error')) {
    const finalStatus = toGenerationStatus(currentTask);
    currentGenerationId += 1;
    currentTask = null;
    await clearGenerationTask();
    notifyAITask();
    return finalStatus;
  }

  return status;
}
