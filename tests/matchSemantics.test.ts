import { describe, it, expect } from 'vitest';
import { buildRegistrationPatterns, scriptMatchesUrl } from '../domain/scriptMatch';

const emptyRules = { match: [], include: [], exclude: [], excludeMatch: [] };

describe('empty match semantics', () => {
  it('should treat no rules as match-all in both runtime and registration', () => {
    expect(buildRegistrationPatterns(emptyRules).matches).toEqual(['<all_urls>']);
    expect(scriptMatchesUrl('https://github.com/', emptyRules)).toBe(true);
    expect(scriptMatchesUrl('file:///tmp/a.html', emptyRules)).toBe(true);
  });

  it('should keep the resolved *://*/* fallback aligned with badge matching (http/https)', () => {
    // resolveCompatConfig 会把空 match 归一成 *://*/*，注册不能再扩成 <all_urls>
    const resolved = { ...emptyRules, match: ['*://*/*'] };

    expect(buildRegistrationPatterns(resolved).matches).toEqual(['*://*/*']);
    expect(scriptMatchesUrl('https://github.com/', resolved)).toBe(true);
    expect(scriptMatchesUrl('http://example.com/', resolved)).toBe(true);
    expect(scriptMatchesUrl('file:///tmp/a.html', resolved)).toBe(false);
    expect(scriptMatchesUrl('ftp://example.com/a', resolved)).toBe(false);
  });

  it('should keep an explicit * rule as <all_urls>', () => {
    const patterns = buildRegistrationPatterns({ ...emptyRules, match: ['*'] });

    expect(patterns.matches).toEqual(['<all_urls>']);
    expect(scriptMatchesUrl('file:///tmp/a.html', { ...emptyRules, match: ['*'] })).toBe(true);
  });

  it('should still use <all_urls> for non-convertible include rules', () => {
    const patterns = buildRegistrationPatterns({ ...emptyRules, include: ['/example\\.com/'] });

    expect(patterns.matches).toEqual(['<all_urls>']);
  });
});
