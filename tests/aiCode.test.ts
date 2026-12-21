import { describe, it, expect } from 'vitest';
import { stripMarkdownCodeFences, getByteSize, formatBytes } from '../utils/aiCode';

describe('aiCode utilities', () => {
  describe('stripMarkdownCodeFences', () => {
    it('returns plain UserScript code untouched', () => {
      const code = `// ==UserScript==
// @name Test
// ==/UserScript==
(function() { console.log('hi'); })();`;
      expect(stripMarkdownCodeFences(code)).toBe(code);
    });

    it('strips complete javascript markdown code fence', () => {
      const raw = `\`\`\`javascript
// ==UserScript==
// @name Fenced
// ==/UserScript==
console.log('ok');
\`\`\``;
      expect(stripMarkdownCodeFences(raw)).toBe(`// ==UserScript==
// @name Fenced
// ==/UserScript==
console.log('ok');`);
    });

    it('extracts fenced code block surrounded by explanatory prose', () => {
      const raw = `以下是生成的脚本：

\`\`\`js
// ==UserScript==
// @name Prose Wrapped
// ==/UserScript==
(function() {})();
\`\`\`

希望对你有帮助！`;
      expect(stripMarkdownCodeFences(raw)).toBe(`// ==UserScript==
// @name Prose Wrapped
// ==/UserScript==
(function() {})();`);
    });

    it('strips unclosed opening fence while streaming', () => {
      const partial = `\`\`\`javascript
// ==UserScript==
// @name Streaming`;
      expect(stripMarkdownCodeFences(partial)).toBe(`// ==UserScript==
// @name Streaming`);
    });

    it('strips leading prose before // ==UserScript== when unfenced', () => {
      const raw = `Sure! Here is your script:\n// ==UserScript==\n// @name Clean\n// ==/UserScript==\nalert(1);`;
      expect(stripMarkdownCodeFences(raw)).toBe(
        `// ==UserScript==\n// @name Clean\n// ==/UserScript==\nalert(1);`
      );
    });

    it('handles empty strings gracefully', () => {
      expect(stripMarkdownCodeFences('')).toBe('');
      expect(stripMarkdownCodeFences('   ')).toBe('');
    });
  });

  describe('getByteSize and formatBytes', () => {
    it('calculates UTF-8 byte sizes accurately for ASCII and CJK text', () => {
      expect(getByteSize('abc')).toBe(3);
      expect(getByteSize('中文')).toBe(6);
      expect(getByteSize('')).toBe(0);
    });

    it('formats bytes cleanly', () => {
      expect(formatBytes(512)).toBe('512 B');
      expect(formatBytes(2048)).toBe('2.0 KB');
    });
  });
});
