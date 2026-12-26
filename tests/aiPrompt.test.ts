import { describe, it, expect } from 'vitest';
import {
  CODE_TRUNCATION_MARKER,
  MAX_CURRENT_CODE_LENGTH,
  buildScriptPrompt,
  extractContextOrigin,
  truncateCurrentCode
} from '../services/ai/prompt';

describe('AI prompt safeguards', () => {
  it('keeps head and tail of oversized current code with a truncation marker', () => {
    const code = `HEAD-MARKER\n${'x'.repeat(30000)}\nTAIL-MARKER`;
    const truncated = truncateCurrentCode(code);

    expect(truncated.length).toBeLessThanOrEqual(MAX_CURRENT_CODE_LENGTH);
    expect(truncated).toContain(CODE_TRUNCATION_MARKER);
    expect(truncated.startsWith('HEAD-MARKER')).toBe(true);
    expect(truncated.endsWith('TAIL-MARKER')).toBe(true);
    expect(truncated).not.toContain('x'.repeat(30000));
  });

  it('leaves short current code untouched', () => {
    expect(truncateCurrentCode('console.log(1);')).toBe('console.log(1);');
  });

  it('truncates currentCode inside the generated prompt', () => {
    const code = `// start\n${'y'.repeat(25000)}\n// end`;
    const prompt = buildScriptPrompt({
      requirement: 'update it',
      currentCode: code,
      contextUrl: 'https://example.com/page?token=secret#frag'
    });

    expect(prompt.userContent).toContain(CODE_TRUNCATION_MARKER);
    expect(prompt.userContent).toContain('// start');
    expect(prompt.userContent).toContain('// end');
    expect(prompt.userContent.length).toBeLessThan(code.length);
  });

  it('only passes the origin of the context URL to the model', () => {
    const prompt = buildScriptPrompt({
      requirement: 'add feature',
      contextUrl: 'https://example.com/private/path?token=secret#section'
    });

    expect(prompt.systemInstruction).toContain('https://example.com');
    expect(prompt.systemInstruction).not.toContain('/private/path');
    expect(prompt.systemInstruction).not.toContain('token=secret');
  });

  it('extracts origins and ignores non-http(s) URLs', () => {
    expect(extractContextOrigin('https://example.com/a/b?x=1')).toBe('https://example.com');
    expect(extractContextOrigin('http://localhost:3000/app')).toBe('http://localhost:3000');
    expect(extractContextOrigin('chrome://extensions')).toBe('');
    expect(extractContextOrigin('not a url')).toBe('');
    expect(extractContextOrigin(undefined)).toBe('');
  });
});
