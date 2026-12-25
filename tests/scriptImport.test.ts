import { describe, it, expect } from 'vitest';
import { importScriptToLocal } from '../services/scriptImport';
import { createScriptFromCode, saveScript, getScripts, deleteScript } from '../services/scriptService';

const NAME = 'Directive Delete Test';

describe('scriptImport metadata sync', () => {
  it('clears stored directives removed from the UserScript header', async () => {
    const existingCode = `// ==UserScript==
// @name         ${NAME}
// @match        *://example.com/*
// @exclude      *://example.com/admin/*
// @grant        GM_xmlhttpRequest
// @connect      api.example.com
// @require      https://cdn.example.com/lib.js
// @resource     logo https://cdn.example.com/logo.png
// @noframes
// @run-at       document-start
// ==/UserScript==
console.log('old');`;
    const existing = createScriptFromCode(existingCode, `import-existing-${Date.now()}`);
    await saveScript(existing, true);

    const cloudCode = `// ==UserScript==
// @name         ${NAME}
// ==/UserScript==
console.log('new');`;

    try {
      const imported = await importScriptToLocal(cloudCode, 'test.user.js', true);
      expect(imported.id).toBe(existing.id);
      expect(imported.match).toEqual([]);
      expect(imported.exclude).toEqual([]);
      expect(imported.grant).toEqual([]);
      expect(imported.connect).toEqual([]);
      expect(imported.require).toEqual([]);
      expect(imported.resource).toEqual([]);
      expect(imported.noFrames).toBe(false);
      expect(imported.runAt).toBe('document-idle');

      const stored = (await getScripts()).find((item) => item.id === existing.id);
      expect(stored?.grant).toEqual([]);
      expect(stored?.connect).toEqual([]);
      expect(stored?.match).toEqual([]);
      expect(stored?.noFrames).toBe(false);
    } finally {
      await deleteScript(existing.id);
    }
  });
});
