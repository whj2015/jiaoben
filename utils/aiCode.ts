/**
 * Utilities for cleaning LLM-generated UserScript output.
 * Kept dependency-free so it bundles cleanly into background service workers.
 */

const OPENING_FENCE_RE = /^```(?:javascript|js|typescript|ts|ecmascript|userscript)?\s*\r?\n/i;
const FENCED_BLOCK_RE = /```(?:javascript|js|typescript|ts|ecmascript|userscript)?\s*\r?\n([\s\S]*?)```/i;
const USERSCRIPT_HEADER_RE = /\/\/\s*==UserScript==/;

/**
 * Strip markdown code fences and leading explanatory prose outside a UserScript block.
 * Safe to run both on finalized responses and partially streamed chunks.
 */
export function stripMarkdownCodeFences(raw: string): string {
  if (!raw) return '';

  const trimmed = raw.trim();

  // Case 1: Complete fenced code block (possibly surrounded by explanatory prose)
  const fencedMatch = trimmed.match(FENCED_BLOCK_RE);
  if (fencedMatch && fencedMatch[1]) {
    const inner = fencedMatch[1].trim();
    if (USERSCRIPT_HEADER_RE.test(inner) || trimmed.startsWith('```')) {
      return inner;
    }
  }

  // Case 2: Streaming or unclosed opening fence
  let cleaned = trimmed;
  if (OPENING_FENCE_RE.test(cleaned)) {
    cleaned = cleaned.replace(OPENING_FENCE_RE, '');
    cleaned = cleaned.replace(/\r?\n```\s*$/, '');
    return cleaned.trim();
  }

  // Case 3: No fences, but model prepended prose before // ==UserScript==
  const headerIdx = cleaned.search(USERSCRIPT_HEADER_RE);
  if (headerIdx > 0) {
    const prefix = cleaned.slice(0, headerIdx).trim();
    if (prefix.length > 0) {
      cleaned = cleaned.slice(headerIdx);
    }
  }

  // Remove any trailing solitary closing fence
  cleaned = cleaned.replace(/\r?\n```\s*$/, '');
  return cleaned.trim();
}

/**
 * Estimate byte size of a UTF-8 string without requiring Node Buffer.
 */
export function getByteSize(text: string): number {
  if (!text) return 0;
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
