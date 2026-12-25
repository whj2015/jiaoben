import { describe, it, expect } from 'vitest';
import { 
  analyzeScriptPermissions, 
  getSecurityWarning, 
  extractExternalDomains,
  generateSecurityReport 
} from '../domain/scriptSecurity';
import { buildDefaultScriptTemplate } from '../config/appConfig';
import { Language } from '../types';

describe('scriptSecurity', () => {
  describe('analyzeScriptPermissions', () => {
    it('should detect eval usage', () => {
      const code = `eval('dangerous code');`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.some(p => p.type === 'unsafe' && p.description.includes('eval'))).toBe(true);
      expect(permissions.some(p => p.level === 'danger')).toBe(true);
    });

    it('should detect fetch requests', () => {
      const code = `fetch('https://api.example.com/data');`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.some(p => p.type === 'network')).toBe(true);
    });

    it('should detect cookie access', () => {
      const code = `const cookies = document.cookie;`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.some(p => p.type === 'cookies')).toBe(true);
    });

    it('should detect localStorage usage', () => {
      const code = `localStorage.setItem('key', 'value');`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.some(p => p.type === 'storage')).toBe(true);
    });

    it('should detect innerHTML assignment', () => {
      const code = `element.innerHTML = '<script>alert(1)</script>';`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.some(p => p.description.includes('innerHTML'))).toBe(true);
    });

    it('should return empty array for safe code', () => {
      const code = `console.log('Hello, World!');`;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions).toHaveLength(0);
    });

    it('should detect multiple permissions', () => {
      const code = `
        eval('code');
        fetch('https://api.example.com');
        localStorage.setItem('key', 'value');
      `;
      const permissions = analyzeScriptPermissions(code);
      
      expect(permissions.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('getSecurityWarning', () => {
    it('should return danger warning for dangerous permissions', () => {
      const permissions = [
        { type: 'unsafe' as const, level: 'danger' as const, description: 'eval usage', descriptionKey: 'securityEval' }
      ];
      
      const warning = getSecurityWarning(permissions);
      
      expect(warning?.key).toBe('securityDangerWarning');
      expect(warning?.descriptions).toEqual(['securityEval']);
    });

    it('should return warning for warning-level permissions', () => {
      const permissions = [
        { type: 'network' as const, level: 'warning' as const, description: 'network requests', descriptionKey: 'securityNetwork' }
      ];
      
      const warning = getSecurityWarning(permissions);
      
      expect(warning).not.toBeNull();
    });

    it('should return null for safe permissions', () => {
      const permissions: never[] = [];
      
      const warning = getSecurityWarning(permissions);
      
      expect(warning).toBeNull();
    });
  });

  describe('extractExternalDomains', () => {
    it('should extract domains from URLs', () => {
      const code = `
        fetch('https://api.example.com/data');
        fetch('https://cdn.another-site.org/script.js');
      `;
      
      const domains = extractExternalDomains(code);
      
      expect(domains).toContain('api.example.com');
      expect(domains).toContain('cdn.another-site.org');
    });

    it('should return empty array for no URLs', () => {
      const code = `console.log('no urls here');`;
      
      const domains = extractExternalDomains(code);
      
      expect(domains).toHaveLength(0);
    });

    it('should deduplicate domains', () => {
      const code = `
        fetch('https://api.example.com/1');
        fetch('https://api.example.com/2');
      `;
      
      const domains = extractExternalDomains(code);
      
      expect(domains.filter(d => d === 'api.example.com')).toHaveLength(1);
    });
  });

  describe('generateSecurityReport', () => {
    it('should generate complete security report', () => {
      const code = `// ==UserScript==
// @name Test
// ==/UserScript==
eval('code');
fetch('https://api.example.com/data');
`;
      
      const report = generateSecurityReport(code);
      
      expect(report.externalDomains).toContain('api.example.com');
      expect(report.riskLevel).toBe('high');
    });

    it('should return low risk for safe code', () => {
      const code = `console.log('safe');`;
      
      const report = generateSecurityReport(code);
      
      expect(report.riskLevel).toBe('low');
      expect(report.permissions).toHaveLength(0);
    });
  });

  describe('comment and string sanitization', () => {
    it('should not flag patterns that only live in comments', () => {
      const code = `// fetch('https://api.example.com/data') and eval('x')
/* localStorage.setItem('a', 'b') */
console.log('safe');`;

      const report = generateSecurityReport(code);

      expect(report.permissions).toHaveLength(0);
      expect(report.riskLevel).toBe('low');
    });

    it('should not flag patterns that only live in string literals', () => {
      const code = `const hint = 'use eval( for dynamic code';
console.log(hint);`;

      const report = generateSecurityReport(code);

      expect(report.permissions).toHaveLength(0);
    });

    it('should not treat the classic IIFE wrapper as Function constructor usage', () => {
      const code = `(function() {
  'use strict';
  console.log('wrapped');
})();`;

      const report = generateSecurityReport(code);

      expect(report.riskLevel).toBe('low');
    });

    it('should still flag new Function construction', () => {
      const report = generateSecurityReport(`const fn = new Function('return 1');`);

      expect(report.riskLevel).toBe('high');
      expect(report.permissions.some(p => p.description.includes('Function'))).toBe(true);
    });

    it('should still flag real eval calls', () => {
      const report = generateSecurityReport(`eval('1 + 1');`);

      expect(report.riskLevel).toBe('high');
    });
  });

  describe('default template', () => {
    const languages = [Language.ZH_CN, Language.EN, Language.JA, Language.ES];

    it.each(languages)('should not be high risk for %s', (language) => {
      const code = buildDefaultScriptTemplate(language);
      const report = generateSecurityReport(code);

      expect(report.riskLevel).not.toBe('high');
      expect(report.permissions.filter(p => p.level === 'danger')).toHaveLength(0);
    });

    it('should not report external domains for the default template', () => {
      const report = generateSecurityReport(buildDefaultScriptTemplate(Language.ZH_CN));

      expect(report.externalDomains).toHaveLength(0);
    });

    it('should scope @match to the current site and grant nothing', () => {
      const code = buildDefaultScriptTemplate(Language.EN, 'example.com');

      expect(code).toContain('@match        *://example.com/*');
      expect(code).toContain('@grant        none');
      expect(code).not.toContain('GM_xmlhttpRequest');
    });

    it('should fall back to all sites when no domain is known', () => {
      const code = buildDefaultScriptTemplate(Language.EN);

      expect(code).toContain('@match        *://*/*');
    });
  });

  describe('external domains', () => {
    it('should ignore urls written in comments', () => {
      const code = `// ==UserScript==
// @name Test
// @namespace https://www.acgline.org/
// @match *://*/*
// ==/UserScript==
// see https://docs.example.com/guide
console.log('safe');`;

      const report = generateSecurityReport(code);

      expect(report.externalDomains).toHaveLength(0);
    });

    it('should keep urls written in code strings', () => {
      const code = `fetch('https://api.real-host.com/v1');`;
      const domains = extractExternalDomains(code);

      expect(domains).toEqual(['api.real-host.com']);
    });

    it('should exclude @namespace host from external domains', () => {
      const code = `// ==UserScript==
// @name Test
// @namespace https://www.acgline.org/
// ==/UserScript==
fetch('https://www.acgline.org/api');
fetch('https://api.other-host.com/x');`;

      const report = generateSecurityReport(code);

      expect(report.externalDomains).toContain('api.other-host.com');
      expect(report.externalDomains).not.toContain('www.acgline.org');
    });

    it('should support an explicit allowlist', () => {
      const code = `fetch('https://cdn.trusted.com/a.js');`;
      const domains = extractExternalDomains(code, { allowlist: ['cdn.trusted.com'] });

      expect(domains).toHaveLength(0);
    });
  });
});
