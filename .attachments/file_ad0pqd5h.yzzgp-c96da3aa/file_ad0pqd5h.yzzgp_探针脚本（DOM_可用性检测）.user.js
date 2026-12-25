// ==UserScript==
// @name         探针脚本（DOM 可用性检测）
// @namespace    https://www.acgline.org/
// @version      1.0.0
// @description  探测脚本运行时机：输出 console.log、检测 document.documentElement 是否可用的时间点，并向页面插入一个带 id 的标记元素，用于验证用户脚本是否正常注入和执行。
// @author       acgline
// @match        *://github.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // 记录脚本注入起始时间，便于对比不同时间点的 DOM 可用状态
  const startTime = performance.now();

  // 输出探针基本信息的辅助函数
  function logInfo(tag) {
    try {
      const docEl = document.documentElement;
      const docElAvailable = !!docEl;
      const readyState = document.readyState;
      const elapsed = (performance.now() - startTime).toFixed(2);
      console.log(
        `[探针] ${tag} | 用时: ${elapsed}ms | readyState: ${readyState} | document.documentElement 可用: ${docElAvailable}`
      );
      return docElAvailable;
    } catch (e) {
      console.error('[探针] 输出日志时出错:', e);
      return false;
    }
  }

  // 1) 脚本刚执行时立即检测（document-start 阶段）
  logInfo('脚本开始执行');

  // 2) DOMContentLoaded 时间点检测
  function onReady() {
    logInfo('DOMContentLoaded 触发');
    // READY 事件触发后打印 document.documentElement 的简要信息
    try {
      if (document.documentElement) {
        console.log(
          '[探针] document.documentElement 节点名:',
          document.documentElement.nodeName,
          '| 子节点数:',
          document.documentElement.childElementCount
        );
      } else {
        console.warn('[探针] DOMContentLoaded 时 document.documentElement 仍不可用');
      }
    } catch (e) {
      console.error('[探针] 输出节点信息失败:', e);
    }
  }

  if (document.readyState === 'loading') {
    // 尚未解析完成，监听 DOMContentLoaded
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  } else {
    // 已经越过该阶段，直接调用
    onReady();
  }

  // 3) load 事件时间点检测
  window.addEventListener(
    'load',
    function () {
      logInfo('window load 触发');
    },
    { once: true }
  );

  // 4) 向页面插入带 id 的标记元素
  // 由于 document-start 阶段 document.documentElement 可能不可用，
  // 使用轮询 + 短暂重试，确保元素最终被插入。
  function insertMarker() {
    try {
      const markerId = 'acgline-probe-marker';
      // 若已存在则避免重复插入
      if (document.getElementById(markerId)) {
        console.log('[探针] 标记元素已存在，跳过插入');
        return true;
      }

      const root = document.documentElement || document.body;
      if (!root) {
        return false; // 容器尚不可用，稍后重试
      }

      const marker = document.createElement('div');
      marker.id = markerId;
      marker.setAttribute('data-probe', 'acgline');
      marker.style.cssText = [
        'position:fixed',
        'bottom:8px',
        'right:8px',
        'z-index:2147483647',
        'padding:4px 8px',
        'font-size:12px',
        'line-height:1.4',
        'color:#fff',
        'background:#2ecc71',
        'border-radius:4px',
        'opacity:0.85',
        'pointer-events:none',
        'box-shadow:0 1px 4px rgba(0,0,0,0.3)'
      ].join(';');
      marker.textContent = '探针标记 ✓';

      // 优先追加到 body，其次追加到根节点
      (document.body || root).appendChild(marker);
      console.log('[探针] 标记元素已插入，id=' + markerId);
      return true;
    } catch (e) {
      console.error('[探针] 插入标记元素出错:', e);
      return false;
    }
  }

  // 轮询等待 DOM 容器可用，最多尝试约 10 秒
  let attempts = 0;
  const maxAttempts = 200;
  const pollTimer = setInterval(function () {
    try {
      attempts++;
      if (insertMarker() || attempts >= maxAttempts) {
        clearInterval(pollTimer);
        if (attempts >= maxAttempts) {
          console.warn('[探针] 达到最大重试次数，标记元素可能未插入成功');
        }
      }
    } catch (e) {
      console.error('[探针] 轮询插入标记元素出错:', e);
      clearInterval(pollTimer);
    }
  }, 50);

  // 额外使用 MutationObserver：当 body 出现时立即尝试插入
  try {
    const observer = new MutationObserver(function () {
      try {
        if (insertMarker()) {
          observer.disconnect();
          clearInterval(pollTimer);
        }
      } catch (e) {
        console.error('[探针] MutationObserver 回调出错:', e);
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true
    });

    // 兜底：若 15 秒后仍未成功，断开观察器
    setTimeout(function () {
      observer.disconnect();
    }, 15000);
  } catch (e) {
    console.error('[探针] 初始化 MutationObserver 失败:', e);
  }

  // 5) 额外补充：在 DOMContentLoaded 时再输出一次 readyState 变化
  document.addEventListener(
    'readystatechange',
    function () {
      try {
        console.log('[探针] readystatechange ->', document.readyState);
      } catch (e) {
        console.error('[探针] readystatechange 处理出错:', e);
      }
    },
    false
  );
})();