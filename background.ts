// background.ts
// 该文件在 Service Worker 环境中运行：只保留模块初始化、事件注册与消息路由。

import {
  initAITaskHost,
  startAIGeneration,
  cancelAIGeneration,
  getAIGenerationStatus,
  completeAIGeneration
} from './background/aiTaskHost';
import {
  initGmBridge,
  handleGmXhrAbort,
  handleGmXhrRequest,
  handleScriptLogMessage,
  invalidateScriptLoggingCache,
  SCRIPT_LOG_ENABLED_KEY,
  type GMXhrPayload
} from './background/gmBridge';
import { initUserScriptRegistry, syncUserScriptsApi } from './background/userScriptRegistry';
import {
  initTabInjection,
  handleTabUpdated,
  handleTabActivated,
  handleTabRemoved
} from './background/tabInjection';

initAITaskHost();
initGmBridge();
initUserScriptRegistry();
initTabInjection();

if (typeof chrome !== 'undefined' && chrome.tabs) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.user_scripts) {
      syncUserScriptsApi().catch(() => {});
    }
    if (changes[SCRIPT_LOG_ENABLED_KEY]) {
      invalidateScriptLoggingCache();
    }
  });

  chrome.tabs.onUpdated.addListener(handleTabUpdated);
  chrome.tabs.onActivated.addListener(handleTabActivated);
  chrome.tabs.onRemoved.addListener(handleTabRemoved);

  const extensionMessageListener = (
    message: { type: string; payload: unknown },
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ) => {
    if (sender.id && sender.id !== chrome.runtime.id) {
      return false;
    }

    if (message.type === 'SCRIPT_LOG') {
      const payload = message.payload as { scriptId?: string; scriptName?: string; level?: string; message?: string; url?: string; nonce?: string };
      void handleScriptLogMessage(payload, sender)
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'GM_XHR_ABORT') {
      const payload = message.payload as { requestId?: string; scriptId?: string; nonce?: string };
      void handleGmXhrAbort(payload, sender)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'GM_XHR') {
      const payload = message.payload as GMXhrPayload;
      handleGmXhrRequest(payload, sender)
        .then((response) => {
          sendResponse(response);
        })
        .catch((error) => {
          sendResponse({
            error: error instanceof Error ? error.message : 'Unknown error',
            status: 0,
            statusText: 'Error'
          });
        });
      return true;
    }

    if (message.type === 'AI_GENERATE_START') {
      const payload = message.payload as { requirement: string; scriptId: string | null; scriptName: string; currentCode?: string; contextUrl?: string };
      startAIGeneration(payload.requirement, payload.scriptId, payload.scriptName, payload.currentCode, payload.contextUrl)
        .then((status) => {
          sendResponse(status);
        });
      return true;
    }

    if (message.type === 'AI_GENERATE_STATUS') {
      getAIGenerationStatus().then((status) => {
        sendResponse(status);
      });
      return true;
    }

    if (message.type === 'AI_GENERATE_CANCEL') {
      const status = cancelAIGeneration();
      sendResponse(status);
      return true;
    }

    if (message.type === 'AI_GENERATE_COMPLETE') {
      completeAIGeneration().then((status) => {
        sendResponse(status);
      });
      return true;
    }
  };

  chrome.runtime.onMessage.addListener(extensionMessageListener);

  // 原生 userScripts messaging 直连：USER_SCRIPT world 通过 runtime.sendMessage 直达 background
  const runtimeWithUserScriptMessages = chrome.runtime as unknown as {
    onUserScriptMessage?: {
      addListener: (listener: typeof extensionMessageListener) => void;
    };
  };
  if (runtimeWithUserScriptMessages.onUserScriptMessage?.addListener) {
    runtimeWithUserScriptMessages.onUserScriptMessage.addListener(extensionMessageListener);
  }
}
