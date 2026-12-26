/**
 * userScripts 注册计划：纯函数，便于单测。
 * - 默认按差量注册（只处理新增/变更/删除）
 * - legacy full 策略或 force 时退回「全量 unregister + register」
 */

export type RegistrationStrategy = 'diff' | 'full';

export interface DesiredRegistration {
  id: string;
  signature: string;
}

export interface RegistrationPlanInput {
  desired: DesiredRegistration[];
  existingIds: string[];
  knownSignatures: Record<string, string>;
  strategy?: RegistrationStrategy;
  force?: boolean;
}

export interface RegistrationPlan {
  mode: 'skip' | 'diff' | 'full';
  toUnregister: string[];
  toRegister: string[];
}

export interface RegistrationOutcome {
  ok: boolean;
  failedIds: string[];
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export interface RegistrationSignatureSource {
  id: string;
  enabled: boolean;
  updatedAt?: number;
  name?: string;
  version?: string;
  code?: string;
  runAt?: string;
  match?: string[];
  exclude?: string[];
  include?: string[];
  excludeMatch?: string[];
  grant?: string[];
  require?: string[];
  connect?: string[];
  noFrames?: boolean;
  transport?: string;
}

/**
 * 脚本注册签名：只随「会影响注册内容」的字段变化。
 * 不含注册时随机生成的 token，因此可跨 Service Worker 冷启动复用。
 */
export function computeScriptRegistrationSignature(
  script: RegistrationSignatureSource,
  transport: string = ''
): string {
  const relevant = {
    id: script.id,
    enabled: Boolean(script.enabled),
    updatedAt: script.updatedAt || 0,
    name: script.name || '',
    version: script.version || '',
    code: script.code || '',
    runAt: script.runAt || '',
    match: script.match || [],
    exclude: script.exclude || [],
    include: script.include || [],
    excludeMatch: script.excludeMatch || [],
    grant: script.grant || [],
    require: script.require || [],
    connect: script.connect || [],
    noFrames: Boolean(script.noFrames),
    transport
  };
  return `${relevant.updatedAt}:${fnv1a(JSON.stringify(relevant))}`;
}

export function planRegistration(input: RegistrationPlanInput): RegistrationPlan {
  const strategy = input.strategy ?? 'diff';
  const desired = input.desired;
  const existingIds = input.existingIds;
  const existing = new Set(existingIds);
  const desiredIds = new Set(desired.map((item) => item.id));
  const stale = existingIds.filter((id) => !desiredIds.has(id));

  if (strategy === 'full' || input.force) {
    return {
      mode: 'full',
      toUnregister: Array.from(existing),
      toRegister: desired.map((item) => item.id)
    };
  }

  const changed = desired.filter(
    (item) => !existing.has(item.id) || input.knownSignatures[item.id] !== item.signature
  );
  if (changed.length === 0 && stale.length === 0) {
    return { mode: 'skip', toUnregister: [], toRegister: [] };
  }

  const changedExisting = changed
    .filter((item) => existing.has(item.id))
    .map((item) => item.id);

  return {
    mode: 'diff',
    toUnregister: Array.from(new Set([...stale, ...changedExisting])),
    toRegister: changed.map((item) => item.id)
  };
}

/** 只有全部应注册脚本都成功时才返回 ok=true，并给出失败 id 列表。 */
export function buildRegistrationOutcome(
  desiredIds: string[],
  failedIds: Iterable<string>
): RegistrationOutcome {
  const failedSet = new Set(failedIds);
  const failed = desiredIds.filter((id) => failedSet.has(id));
  return {
    ok: desiredIds.length === 0 || failed.length === 0,
    failedIds: failed
  };
}
