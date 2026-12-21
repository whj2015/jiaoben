import { AIGenerationStatus } from '../types';
import { generateScriptWithAI } from './geminiService';
import { stripMarkdownCodeFences } from '../utils/aiCode';

const isExtensionRuntime =
  typeof chrome !== 'undefined' &&
  typeof chrome.runtime !== 'undefined' &&
  typeof chrome.runtime.sendMessage === 'function';

let webTask: AIGenerationStatus | null = null;
let webGenerationCancelled = false;
let webAbortController: AbortController | null = null;
let webRawOutput = '';

function getWebStatus(): AIGenerationStatus {
  if (!webTask) {
    return {
      isGenerating: false,
      scriptId: null,
      scriptName: '',
      progress: ''
    };
  }
  return { ...webTask };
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

  if (webTask?.isGenerating) {
    return getWebStatus();
  }

  webGenerationCancelled = false;
  webRawOutput = '';
  webAbortController = new AbortController();
  webTask = {
    isGenerating: true,
    scriptId,
    scriptName,
    progress: 'AI 正在生成...',
    generatedCode: ''
  };

  const controller = webAbortController;

  generateScriptWithAI(
    requirement,
    (chunk) => {
      if (webGenerationCancelled || !webTask) return;
      webRawOutput += chunk;
      const cleaned = stripMarkdownCodeFences(webRawOutput);
      webTask.generatedCode = cleaned;
      webTask.progress = `AI 正在生成... (${cleaned.split('\n').length} 行)`;
    },
    currentCode,
    contextUrl,
    controller.signal
  )
    .then(() => {
      if (!webGenerationCancelled && webTask) {
        webTask.generatedCode = stripMarkdownCodeFences(webRawOutput);
        webTask.isGenerating = false;
        webTask.progress = '生成完成';
      }
    })
    .catch((error: unknown) => {
      if (webGenerationCancelled || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      if (webTask) {
        const message = error instanceof Error ? error.message : String(error);
        webTask.isGenerating = false;
        webTask.error = message === 'MISSING_API_KEY' ? 'MISSING_API_KEY' : message;
        webTask.progress = '生成失败';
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
    webTask.isGenerating = false;
    webTask.error = '用户取消';
    webTask.progress = '已取消';
  }
  return getWebStatus();
}

export async function completeAIGeneration(): Promise<AIGenerationStatus> {
  if (isExtensionRuntime) {
    return sendMessage<AIGenerationStatus>('AI_GENERATE_COMPLETE');
  }
  const status = getWebStatus();
  if (webTask && !webTask.isGenerating) {
    webTask = null;
    webRawOutput = '';
  }
  return status;
}
