import { APP_CONFIG } from '../../config/appConfig';

/** AI 链路的数值上限统一从 APP_CONFIG 取，避免多处硬编码漂移 */
export const MAX_RESPONSE_LENGTH = APP_CONFIG.AI.MAX_RESPONSE_LENGTH;
export const MAX_OUTPUT_TOKENS = APP_CONFIG.AI.MAX_OUTPUT_TOKENS;
export const MAX_INPUT_LENGTH = APP_CONFIG.AI.MAX_INPUT_LENGTH;
export const MIN_API_KEY_LENGTH = 10;

/** DeepSeek 官方接口与模型 */
export const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
export const DEEPSEEK_MODEL = 'deepseek-chat';

export const DEFAULT_CUSTOM_MODEL = 'gpt-3.5-turbo';

/** popup / web 端等待响应头的超时（Service Worker 不设该超时，避免长任务被误杀） */
export const STREAM_HEADER_TIMEOUT = 60000;

/** SSE 流两次数据之间的最大空闲时间，超过则中止请求 */
export const SSE_IDLE_TIMEOUT = 30000;
