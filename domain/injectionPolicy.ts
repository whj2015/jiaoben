/**
 * 注入调度策略：决定某个导航阶段是否需要 executeScript 内联回退。
 * 原生 chrome.userScripts 生效时整页导航由它负责；SPA 路由变化也不再
 * 走内联回退（严格 CSP 站点会拦截内联 <script>，且会重复执行脚本）。
 * 抽成纯函数便于单测，避免注入分支被误改。
 */

export type InjectionPhase = 'loading' | 'complete' | 'spa';

export type FallbackReason =
  | 'native-active'
  | 'native-active-spa'
  | 'native-unavailable';

export interface InjectionDecision {
  useFallback: boolean;
  reason: FallbackReason;
}

export function decideFallbackInjection(
  userScriptsActive: boolean,
  phase: InjectionPhase
): InjectionDecision {
  if (userScriptsActive) {
    return {
      useFallback: false,
      reason: phase === 'spa' ? 'native-active-spa' : 'native-active'
    };
  }

  return { useFallback: true, reason: 'native-unavailable' };
}
