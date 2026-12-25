import { Language } from '../types';

interface TemplateCopy {
  name: string;
  description: string;
  running: string;
  hint: string;
}

const TEMPLATE_COPY: Record<Language, TemplateCopy> = {
  [Language.ZH_CN]: {
    name: '新脚本',
    description: '尝试接管世界！',
    running: 'EdgeGenius 脚本正在运行...',
    hint: '在此处编写代码...'
  },
  [Language.EN]: {
    name: 'New Script',
    description: 'Try to take over the world!',
    running: 'EdgeGenius script is running...',
    hint: 'Write your code here...'
  },
  [Language.JA]: {
    name: '新しいスクリプト',
    description: '世界を支配してみよう！',
    running: 'EdgeGenius スクリプトを実行中...',
    hint: 'ここにコードを書きます...'
  },
  [Language.ES]: {
    name: 'Nuevo script',
    description: '¡Intenta dominar el mundo!',
    running: 'El script de EdgeGenius se está ejecutando...',
    hint: 'Escribe tu código aquí...'
  }
};

/**
 * 按界面语言生成默认模板，并把 @match 收窄到当前站点，默认 @grant none。
 */
export const buildDefaultScriptTemplate = (
  language: Language = Language.ZH_CN,
  domain?: string
): string => {
  const copy = TEMPLATE_COPY[language] ?? TEMPLATE_COPY[Language.ZH_CN];
  const host = (domain || '').trim().toLowerCase();
  const matchRule = /^[a-z0-9.-]+$/i.test(host) ? `*://${host}/*` : '*://*/*';

  return `// ==UserScript==
// @name         ${copy.name}
// @namespace    https://www.acgline.org/
// @version      0.1
// @description  ${copy.description}
// @match        ${matchRule}
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    console.log('${copy.running}');

    // ${copy.hint}
})();`;
};

export const APP_CONFIG = {
  APP_NAME: 'EdgeGenius',
  APP_VERSION: '4.0.10',
  
  GITHUB: {
    DEFAULT_REPO_NAME: 'jiaoben-scripts',
    DEFAULT_REPO_DESCRIPTION: 'EdgeGenius 脚本同步仓库',
    API_BASE: 'https://api.github.com',
    USER_AGENT: 'EdgeGenius/4.0.10'
  },

  SCRIPT: {
    MAX_SIZE: 1024 * 1024,
    MAX_NAME_LENGTH: 200,
    MAX_COUNT: 500,
    MAX_HISTORY_VERSIONS: 30,
    MAX_STORAGE_BYTES: 10 * 1024 * 1024,
    HISTORY_BYTE_BUDGET: 2 * 1024 * 1024,
    VALID_EXTENSIONS: ['.js', '.ts', '.mjs']
  },

  LOG: {
    MAX_PER_SCRIPT: 100,
    MAX_TOTAL: 1000
  },

  SYNC: {
    DEFAULT_CONCURRENCY: 5
  },

  DIFF: {
    LCS_THRESHOLD: 1000,
    CONTEXT_LINES: 3
  },

  AI: {
    MAX_INPUT_LENGTH: 10000,
    MAX_RESPONSE_LENGTH: 100000,
    MAX_OUTPUT_TOKENS: 8192,
    DEFAULT_TIMEOUT: 120000
  }
} as const;

export const DEFAULT_SCRIPT_TEMPLATE = buildDefaultScriptTemplate(Language.ZH_CN);
