import { AIGenerationStatus, AIGenerationTask } from '../types';
import { generateScriptWithAI } from './ai';
import {
  createGenerationTask,
  isTaskGenerating,
  markTaskCancelled,
  markTaskCompleted,
  markTaskFailed,
  setTaskProgress,
  toGenerationStatus
} from './ai/task';
import { stripMarkdownCodeFences } from '../utils/aiCode';

const isExtensionRuntime =
  typeof chrome !== 'undefined' &&
  typeof chrome.runtime !== 'undefined' &&
  typeof chrome.runtime.sendMessage === 'function';

let webTask: AIGenerationTask | null = null;
let webGenerationId = 0;
let webAbortController: AbortController | null = null;
let webRawOutput = '';

function getWebStatus(): AIGenerationStatus {
  return toGenerationStatus(webTask);
}

function isActiveWebTask(task: AIGenerationTask, generationId: number): boolean {
  return webGenerationId === generationId && webTask === task && isTaskGenerating(task);
}

async function sendMessage<T>(type: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

export async function startAIGeneration(
  requirement: string,
  scriptId: string | null,
  scriptName: string,
  currentCode?: string,
  contextUrl?: string
): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_START', {
      requirement,
      scriptId,
      scriptName,
      currentCode,
      contextUrl
    });
  }

  if (webTask && isTaskGenerating(webTask)) {
    return getWebStatus();
  }

  const generationId = ++webGenerationId;
  webRawOutput = '';
  const controller = new AbortController();
  webAbortController = controller;
  const task = createGenerationTask({ scriptId, scriptName, requirement, currentCode, contextUrl });
  webTask = task;

  generateScriptWithAI(
    requirement,
    (chunk) => {
      if (!isActiveWebTask(task, generationId)) return;
      webRawOutput += chunk;
      task.generatedCode = stripMarkdownCodeFences(webRawOutput);
      setTaskProgress(task);
    },
    currentCode,
    contextUrl,
    controller.signal
  )
    .then(() => {
      if (!isActiveWebTask(task, generationId)) return;
      markTaskCompleted(task);
    })
    .catch((error: unknown) => {
      if (!isActiveWebTask(task, generationId)) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      markTaskFailed(task, error);
    })
    .finally(() => {
      if (webAbortController === controller) {
        webAbortController = null;
      }
    });

  return getWebStatus();
}

export async function getAIGenerationStatus(): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_STATUS');
  }
  return getWebStatus();
}

export async function cancelAIGeneration(): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_CANCEL');
  }
  webGenerationId += 1;
  if (webAbortController) {
    webAbortController.abort();
    webAbortController = null;
  }
  const task = webTask;
  if (task && isTaskGenerating(task)) {
    markTaskCancelled(task);
  }
  return getWebStatus();
}

export async function completeAIGeneration(): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_COMPLETE');
  }
  const status = getWebStatus();
  if (webTask && !isTaskGenerating(webTask)) {
    webGenerationId += 1;
    webTask = null;
    webRawOutput = '';
  }
  return status;
}
