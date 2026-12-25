import { UserScript } from '../types';
import { parseScriptMetadata } from './metadata';
import { diffLines } from '../utils/simpleDiff';

export interface CloudScriptFile {
  name: string;
  path: string;
  code: string;
}

export interface SyncConflict {
  name: string;
  fileName: string;
  localId: string;
  localVersion: string;
  cloudVersion: string;
  added: number;
  removed: number;
  localCode: string;
  cloudCode: string;
}

const countDiff = (oldCode: string, newCode: string): { added: number; removed: number } => {
  let added = 0;
  let removed = 0;
  for (const line of diffLines(oldCode, newCode)) {
    if (line.added) added += 1;
    else if (line.removed) removed += 1;
  }
  return { added, removed };
};

/**
 * 找出「云端按 @name 会覆盖、但本地已有改动」的脚本，供同步前预览确认。
 * 只有同名且内容不同才算冲突；内容一致视为无改动，可直接跳过。
 */
export const findSyncConflicts = (
  files: CloudScriptFile[],
  scripts: UserScript[]
): SyncConflict[] => {
  const localByName = new Map<string, UserScript[]>();
  for (const script of scripts) {
    if (!script?.name) continue;
    const key = script.name.trim();
    if (!key) continue;
    const list = localByName.get(key);
    if (list) list.push(script);
    else localByName.set(key, [script]);
  }

  const conflicts: SyncConflict[] = [];
  for (const file of files) {
    const metadata = parseScriptMetadata(file.code);
    const name = (metadata.name || '').trim();
    if (!name) continue;

    const locals = localByName.get(name);
    if (!locals || locals.length === 0) continue;
    // 同名多条本地脚本时，只要有一条与云端一致就视为已同步，避免互相覆盖
    if (locals.some((local) => local.code === file.code)) continue;
    const local = locals[0];

    const diff = countDiff(local.code, file.code);
    conflicts.push({
      name,
      fileName: file.name,
      localId: local.id,
      localVersion: local.version || metadata.version || '0.1',
      cloudVersion: metadata.version || local.version || '0.1',
      added: diff.added,
      removed: diff.removed,
      localCode: local.code,
      cloudCode: file.code
    });
  }

  return conflicts;
};

/** 冲突项对应的 @name 集合，跳过低风险覆盖时使用 */
export const getConflictNames = (conflicts: SyncConflict[]): Set<string> =>
  new Set(conflicts.map((item) => item.name));
