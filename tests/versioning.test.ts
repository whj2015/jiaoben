import { describe, it, expect } from 'vitest';
import { bumpSemver, bumpVersionInCode, prepareVersionedCode } from '../domain/versioning';

describe('bumpSemver', () => {
  it('increments the patch segment', () => {
    expect(bumpSemver('1.2.3')).toBe('1.2.4');
  });

  it('supports two-part versions', () => {
    expect(bumpSemver('0.1')).toBe('0.1.1');
  });

  it('drops prerelease suffixes', () => {
    expect(bumpSemver('2.0.0-beta.1')).toBe('2.0.1');
  });

  it('falls back for invalid versions', () => {
    expect(bumpSemver('abc')).toBe('0.1.1');
    expect(bumpSemver()).toBe('0.1.1');
  });
});

describe('bumpVersionInCode', () => {
  const code = [
    '// ==UserScript==',
    '// @name         Demo',
    '// @version      0.1',
    '// @match        *://example.com/*',
    '// ==/UserScript==',
    'console.log(1);',
    ''
  ].join('\n');

  it('rewrites the version line and keeps other metadata intact', () => {
    const result = bumpVersionInCode(code);

    expect(result.version).toBe('0.1.1');
    expect(result.code).toContain('// @version      0.1.1');
    expect(result.code).toContain('// @name         Demo');
    expect(result.code).toContain('// @match        *://example.com/*');
  });

  it('is idempotent in structure across repeated saves', () => {
    const first = bumpVersionInCode(code).code;
    const second = bumpVersionInCode(first);

    expect(second.version).toBe('0.1.2');
    expect(second.code.match(/@version/g)).toHaveLength(1);
  });

  it('returns an empty version when the header has no @version line', () => {
    const result = bumpVersionInCode('console.log(1);');

    expect(result.code).toBe('console.log(1);');
    expect(result.version).toBe('');
  });
});

describe('prepareVersionedCode', () => {
  const code = [
    '// ==UserScript==',
    '// @name         Demo',
    '// @version      1.0.0',
    '// ==/UserScript==',
    'console.log(1);',
    ''
  ].join('\n');

  it('does not bump when the body is unchanged', () => {
    const result = prepareVersionedCode(code, code, true);
    expect(result.code).toBe(code);
    expect(result.version).toBe('');
  });

  it('bumps @version when the body actually changed', () => {
    const changed = code.replace('console.log(1);', 'console.log(2);');
    const result = prepareVersionedCode(changed, code, true);
    expect(result.version).toBe('1.0.1');
    expect(result.code).toContain('// @version      1.0.1');
  });

  it('does not bump for brand new scripts', () => {
    const result = prepareVersionedCode(code, null, false);
    expect(result.code).toBe(code);
    expect(result.version).toBe('');
  });
});
