/**
 * AI 提示词与输入清洗。
 * 以更完整的一份为准（包含 semver 升级细则与 GM_xmlhttpRequest 示例），
 * Service Worker 与 popup 共用，避免能力回退。
 */

import { MAX_INPUT_LENGTH } from './constants';

/** 当前代码传给模型时的字符预算：超出时保留首尾并插入截断标记 */
export const MAX_CURRENT_CODE_LENGTH = 20000;
export const CODE_TRUNCATION_MARKER = '\n... [已截断 / truncated] ...\n';

export const CHAT_SYSTEM_INSTRUCTION =
  '你是一个浏览器扩展管理器中的智能 AI 助手。请使用中文协助用户完成网页浏览任务、总结内容、解释脚本代码或回答技术问题。';

export interface ScriptPromptInput {
  requirement: string;
  currentCode?: string;
  contextUrl?: string;
}

export interface ScriptPrompt {
  systemInstruction: string;
  userContent: string;
}

export function sanitizeUserInput(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .substring(0, MAX_INPUT_LENGTH);
}

/** 保留首尾字符并插入截断标记；未超限时原样返回。 */
export function truncateCurrentCode(
  code: string,
  maxLength: number = MAX_CURRENT_CODE_LENGTH
): string {
  if (!code || code.length <= maxLength) return code;
  const available = Math.max(0, maxLength - CODE_TRUNCATION_MARKER.length);
  const headLength = Math.ceil(available / 2);
  const tailLength = available - headLength;
  const head = code.slice(0, headLength);
  const tail = tailLength > 0 ? code.slice(code.length - tailLength) : '';
  return `${head}${CODE_TRUNCATION_MARKER}${tail}`;
}

/** 上下文 URL 只保留 origin，避免把查询参数/路径里的敏感信息发给模型。 */
export function extractContextOrigin(contextUrl: string | undefined | null): string {
  const sanitized = sanitizeUserInput(contextUrl);
  if (!sanitized) return '';
  try {
    const origin = new URL(sanitized).origin;
    return origin === 'null' ? '' : origin;
  } catch {
    return '';
  }
}

/**
 * 构建用户脚本生成 / 改写的系统提示词与用户消息。
 */
export function buildScriptPrompt(input: ScriptPromptInput): ScriptPrompt {
  const sanitizedRequirement = sanitizeUserInput(input.requirement);
  const sanitizedContextUrl = extractContextOrigin(input.contextUrl);
  const currentCode = input.currentCode ? truncateCurrentCode(input.currentCode) : '';

  let systemInstruction = `你是一位精通 UserScript (Tampermonkey/Violentmonkey) 的 JavaScript 开发专家。
    你的任务是根据用户的需求编写完整、有效的 UserScript。
    
    关键规则：
    1. **元数据**：必须以 // ==UserScript== 代码块开头。
       - 必须设置 @namespace 为 'https://www.acgline.org/'
       - 如果脚本需要发送网络请求，必须添加 @grant GM_xmlhttpRequest
    2. **语言**：**所有的注释和 @description 元数据必须使用中文。**
    3. **纯代码**：仅返回有效的 JavaScript 代码。不要使用 markdown 代码块 (\`\`\`)。
    4. **网络请求 (重要)**：
       - **绝对禁止**使用 fetch() 或 XMLHttpRequest 进行跨域请求，会被 CORS 策略阻止。
       - 必须使用 GM_xmlhttpRequest 进行所有外部网络请求。
       - GM_xmlhttpRequest 用法示例：
         \`\`\`javascript
         GM_xmlhttpRequest({
           method: 'GET',
           url: 'https://api.example.com/data',
           onload: (response) => {
             const data = JSON.parse(response.responseText);
             console.log(data);
           },
           onerror: (error) => {
             console.error('请求失败:', error);
           }
         });
         \`\`\`
       - 如需 Promise 版本，使用 GM.xmlHttpRequest(details) 返回 Promise。
    5. **健壮性**：
       - 现代网站 (SPA, React, Vue) 内容加载是异步的。
       - **绝对不要**假设元素在 'document-end' 时立即存在。
       - 必须使用 'MutationObserver' 或 'setInterval' 等待元素出现后再操作。
       - 始终将逻辑包裹在 try-catch 块中，防止页面崩溃。
    6. **安全性**：将代码包裹在 IIFE (立即调用函数表达式) 中，避免污染全局命名空间。
    `;

  if (sanitizedContextUrl) {
    systemInstruction += `\n
      上下文感知：
      用户正在浏览：${sanitizedContextUrl}
      - 设置 @match 以匹配此域名 (例如 *://example.com/*)。
      - 针对此网站的结构编写逻辑。
      `;
  } else {
    systemInstruction += `\n根据需求包含智能的 @match 规则。`;
  }

  let userContent = sanitizedRequirement;

  if (currentCode) {
    systemInstruction = `你是一位 UserScript 开发专家。
      你的任务是修改现有的 UserScript 以满足新的需求，同时严格保留现有功能。
      
      更新模式的关键规则：
      1. **禁止回退 (最重要)**：除非与新需求直接冲突，否则**绝对不要**删除或破坏现有的逻辑。当前代码被认为是有效且有价值的。
      2. **增量式方法**：优先添加新函数、变量或事件监听器，而不是重写整个脚本结构。
      3. **命名空间完整性**：确保 @namespace 保持为 'https://www.acgline.org/'。
      4. **元数据保留**：除非明确要求更改，否则保留现有的 @name, @match 和其他元数据。
         - 如果新增网络请求功能，确保添加 @grant GM_xmlhttpRequest
      5. **完整输出**：返回**完整的**更新后脚本代码，而不仅仅是修改部分。
      6. **格式**：仅返回有效的 JavaScript。不要使用 markdown 代码块 (\`\`\`)。
      7. **语言**：**代码中的所有注释和解释必须使用中文。**
      8. **网络请求**：
         - **绝对禁止**使用 fetch() 或 XMLHttpRequest 进行跨域请求。
         - 必须使用 GM_xmlhttpRequest 进行外部网络请求。
      9. **健壮性**：确保新旧逻辑都能优雅地处理动态 DOM 加载 (SPA)。
      10. **版本控制**：分析所做的更改。根据语义化版本控制自动增加元数据块中的 @version 号：
         - **补丁 (Patch)** (例如 0.1.0 -> 0.1.1): 用于错误修复、微调或小调整。
         - **次要 (Minor)** (例如 0.1.0 -> 0.2.0): 用于新功能、新函数或重大逻辑更改。
         - **主要 (Major)** (例如 1.0.0 -> 2.0.0): 用于完全重写或破坏性更改。
      `;

    if (sanitizedContextUrl) {
      systemInstruction += `\n上下文 URL: ${sanitizedContextUrl} (使用此 URL 验证逻辑是否符合当前站点)`;
    }

    userContent = `原始代码：\n${currentCode}\n\n新需求：\n${sanitizedRequirement}\n\n指令：\n将新需求应用于原始代码，且不丢失现有功能。适当更新 @version。返回完整的更新后代码。`;
  }

  return { systemInstruction, userContent };
}
