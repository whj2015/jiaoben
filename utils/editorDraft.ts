const DRAFT_KEY_PREFIX = 'edgegenius.editorDraft.';

export interface EditorDraft {
  scriptId: string | null;
  code: string;
  updatedAt: number;
}

const hasSessionStorage = (): boolean => typeof sessionStorage !== 'undefined';

const draftKey = (scriptId?: string | null): string => `${DRAFT_KEY_PREFIX}${scriptId || 'new'}`;

export const saveEditorDraft = (scriptId: string | null | undefined, code: string): void => {
  if (!hasSessionStorage()) return;
  try {
    const draft: EditorDraft = {
      scriptId: scriptId || null,
      code,
      updatedAt: Date.now()
    };
    sessionStorage.setItem(draftKey(scriptId), JSON.stringify(draft));
  } catch {
    // 忽略存储配额或禁用 sessionStorage 的情况
  }
};

export const loadEditorDraft = (scriptId?: string | null): EditorDraft | null => {
  if (!hasSessionStorage()) return null;
  try {
    const raw = sessionStorage.getItem(draftKey(scriptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EditorDraft;
    if (!parsed || typeof parsed.code !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
};

export const clearEditorDraft = (scriptId?: string | null): void => {
  if (!hasSessionStorage()) return;
  try {
    sessionStorage.removeItem(draftKey(scriptId));
  } catch {
    // 忽略移除失败
  }
};
