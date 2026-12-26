import { describe, it, expect } from 'vitest';
import { planFallbackInjection } from '../domain/injectionPlan';

const candidates = [
  { id: 'start', runAt: 'document-start' as const },
  { id: 'end', runAt: 'document-end' as const },
  { id: 'idle', runAt: 'document-idle' as const }
];

describe('planFallbackInjection', () => {
  it('should only inject document-start scripts during loading', () => {
    const plan = planFallbackInjection(candidates, 'loading', []);

    expect(plan.toInject.map((item) => item.id)).toEqual(['start']);
    expect(plan.injectedIds).toEqual(['start']);
  });

  it('should inject the remaining scripts when the document completes', () => {
    const plan = planFallbackInjection(candidates, 'complete', ['start']);

    expect(plan.toInject.map((item) => item.id)).toEqual(['end', 'idle']);
    expect(plan.injectedIds).toEqual(['start', 'end', 'idle']);
  });

  it('should not re-inject the same script instance on SPA navigation', () => {
    const first = planFallbackInjection(candidates, 'complete', []);
    const second = planFallbackInjection(candidates, 'spa', first.injectedIds);

    expect(first.toInject).toHaveLength(3);
    expect(second.toInject).toEqual([]);
    expect(second.injectedIds).toEqual(['start', 'end', 'idle']);
  });

  it('should inject only newly added scripts on SPA navigation', () => {
    const plan = planFallbackInjection(
      [...candidates, { id: 'late', runAt: 'document-idle' as const }],
      'spa',
      ['start', 'end', 'idle']
    );

    expect(plan.toInject.map((item) => item.id)).toEqual(['late']);
  });
});
