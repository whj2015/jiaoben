import { AIGenerationStatus, AIGenerationTask } from '../types';
import { generateScriptWithAI } from './ai';
import {
  createGenerationTask,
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
let webGenerationCancelled = false;
let webAbortController: AbortController | null = null;
let webRawOutput = '';

function getWebStatus(): AIGenerationStatus {
  return toGenerationStatus(webTask);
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

  if (webTask?.status === 'generating') {
    return getWebStatus();
  }

  webGenerationCancelled = false;
  webRawOutput = '';
  webAbortController = new AbortController();
  webTask = createGenerationTask({ scriptId, scriptName, requirement, currentCode, contextUrl });

  const controller = webAbortController;

  generateScriptWithAI(
    requirement,
    (chunk) => {
      if (webGenerationCancelled || !webTask) return;
      webRawOutput += chunk;
      webTask.generatedCode = stripMarkdownCodeFences(webRawOutput);
      setTaskProgress(webTask);
    },
    currentCode,
    contextUrl,
    controller.signal
  )
    .then(() => {
      if (!webGenerationCancelled && webTask) {
        markTaskCompleted(webTask);
      }
    })
    .catch((error: unknown) => {
      if (webGenerationCancelled || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      if (webTask) {
        markTaskFailed(webTask, error);
      }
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
  webGenerationCancelled = true;
  if (webAbortController) {
    webAbortController.abort();
    webAbortController = null;
  }
  if (webTask) {
    markTaskCancelled(webTask);
  }
  return getWebStatus();
}

export async function completeAIGeneration(): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_COMPLETE');
  }
  const status = getWebStatus();
  if (webTask && webTask.status !== 'generating') {
    webTask = null;
    webRawOutput = '';
  }
  return status;
}
