import { describe, it, expect } from 'vitest';
import { decideFallbackInjection } from '../domain/injectionPolicy';

describe('Injection fallback policy', () => {
  it('should skip inline fallback for SPA navigation when native userScripts is active', () => {
    const decision = decideFallbackInjection(true, 'spa');

    expect(decision.useFallback).toBe(false);
    expect(decision.reason).toBe('native-active-spa');
  });

  it('should keep SPA fallback when native userScripts is unavailable', () => {
    const decision = decideFallbackInjection(false, 'spa');

    expect(decision.useFallback).toBe(true);
    expect(decision.reason).toBe('native-unavailable');
  });

  it('should let native userScripts handle the first full page load', () => {
    expect(decideFallbackInjection(true, 'loading')).toEqual({
      useFallback: false,
      reason: 'native-active'
    });
    expect(decideFallbackInjection(true, 'complete')).toEqual({
      useFallback: false,
      reason: 'native-active'
    });
  });

  it('should fall back on full page load when native userScripts is unavailable', () => {
    expect(decideFallbackInjection(false, 'loading').useFallback).toBe(true);
    expect(decideFallbackInjection(false, 'complete')).toEqual({
      useFallback: true,
      reason: 'native-unavailable'
    });
  });
});
