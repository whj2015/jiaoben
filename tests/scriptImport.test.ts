import { describe, it, expect } from 'vitest';
import { importScriptToLocal } from '../services/scriptImport';
import { createScriptFromCode, saveScript, getScripts, deleteScript } from '../services/scriptService';

const NAME = 'Directive Delete Test';

const buildCode = (name: string, body: string) =>
  `// ==UserScript==
// @name         ${name}
// @match        *://example.com/*
// ==/UserScript==
${body}`;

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

  it('does not let duplicate local names overwrite each other during import', async () => {
    const duplicateName = `Duplicate Name Test ${Date.now()}`;
    const firstCode = buildCode(duplicateName, "console.log('first');");
    const secondCode = buildCode(duplicateName, "console.log('second');");
    const thirdCode = buildCode(duplicateName, "console.log('third');");

    const first = createScriptFromCode(firstCode, `dup-first-${Date.now()}`);
    const second = createScriptFromCode(secondCode, `dup-second-${Date.now()}`);
    await saveScript(first, true);
    await saveScript(second, true);

    try {
      // 未指定目标时优先匹配内容一致的一条
      const imported = await importScriptToLocal(secondCode, 'dup.user.js', true);
      expect(imported.id).toBe(second.id);

      // 指定目标时只更新目标脚本，其余同名脚本保持不变
      const targeted = await importScriptToLocal(thirdCode, 'dup.user.js', true, first.id);
      expect(targeted.id).toBe(first.id);

      const stored = (await getScripts()).filter((item) => item.name === duplicateName);
      expect(stored.find((item) => item.id === first.id)?.code).toBe(thirdCode);
      expect(stored.find((item) => item.id === second.id)?.code).toBe(secondCode);
    } finally {
      await deleteScript(first.id);
      await deleteScript(second.id);
    }
  });
});
