import { describe, it, expect } from 'vitest';
import { AIProvider } from '../types';
import { normalizeAIProvider } from '../services/ai/credentials';

describe('normalizeAIProvider', () => {
  it('maps the removed GOOGLE provider to DEEPSEEK', () => {
    expect(normalizeAIProvider('GOOGLE')).toBe(AIProvider.DEEPSEEK);
  });

  it('defaults to DEEPSEEK for empty or unknown values', () => {
    expect(normalizeAIProvider(undefined)).toBe(AIProvider.DEEPSEEK);
    expect(normalizeAIProvider(null)).toBe(AIProvider.DEEPSEEK);
    expect(normalizeAIProvider('')).toBe(AIProvider.DEEPSEEK);
    expect(normalizeAIProvider('SOMETHING_ELSE')).toBe(AIProvider.DEEPSEEK);
  });

  it('keeps supported providers unchanged', () => {
    expect(normalizeAIProvider(AIProvider.DEEPSEEK)).toBe(AIProvider.DEEPSEEK);
    expect(normalizeAIProvider(AIProvider.CUSTOM)).toBe(AIProvider.CUSTOM);
  });
});
