/**
 * 回退注入计划：同一文档内按脚本 id 去重。
 * 之前用 `${scriptId}@${url}`，SPA 每次 URL 变化都会换 key 导致重复注入。
 */

import type { InjectionPhase } from './injectionPolicy';

export interface FallbackCandidate {
  id: string;
  runAt: 'document-start' | 'document-end' | 'document-idle';
}

export interface FallbackInjectionPlan {
  toInject: FallbackCandidate[];
  injectedIds: string[];
}

export function planFallbackInjection(
  candidates: FallbackCandidate[],
  phase: InjectionPhase,
  alreadyInjected: Iterable<string>
): FallbackInjectionPlan {
  const injected = new Set(alreadyInjected);
  const toInject: FallbackCandidate[] = [];

  for (const candidate of candidates) {
    if (injected.has(candidate.id)) continue;
    if (phase === 'loading' && candidate.runAt !== 'document-start') continue;
    injected.add(candidate.id);
    toInject.push(candidate);
  }

  return { toInject, injectedIds: Array.from(injected) };
}
