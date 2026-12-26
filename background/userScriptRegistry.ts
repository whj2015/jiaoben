/**
 * userScripts 注册中心：串行队列、差量/全量注册、签名持久化、
 * 包装代码构建与 @require/@resource 资产预取编排。
 */

import { buildWrappedUserScript } from '../domain/gmWrapper';
import { buildRegistrationPatterns, resolveCompatConfig } from '../domain/scriptMatch';
import {
  buildRegistrationOutcome,
  computeScriptRegistrationSignature,
  planRegistration
} from '../domain/registrationPlan';
import { createSerialQueue } from '../domain/serialQueue';
import { loadRuntimeAssets } from '../services/gmAssets';
import { APP_CONFIG } from '../config/appConfig';
import { ensureGmRuntimeTransport, rotateInstanceToken } from './gmBridge';
import { getStoredScripts, getUserScriptsApi } from './shared';
import type { ScriptInfo, UserScriptsApi } from './shared';

const REGISTRATION_SIGNATURES_KEY = 'script_registration_signatures';
const REGISTRATION_STRATEGY_KEY = 'registration_strategy_full';

function toChromeRunAt(runAt?: ScriptInfo['runAt']): 'document_start' | 'document_end' | 'document_idle' {
  if (runAt === 'document-start') return 'document_start';
  if (runAt === 'document-end') return 'document_end';
  return 'document_idle';
}

type UserScriptRegistration = Parameters<UserScriptsApi['register']>[0][number];

const registrationQueue = createSerialQueue();
let initialized = false;

/** 模块级单例显式初始化（幂等）；串行队列随模块加载创建。 */
export function initUserScriptRegistry(): void {
  if (initialized) return;
  initialized = true;
}

/** userScripts 注册 id 与本地脚本 id 的稳定映射 */
export function toRegistrationId(scriptId: string): string {
  return `eg_${scriptId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

/**
 * 注册签名持久化在 chrome.storage.session：
 * SW 冷启动后能恢复，不再因为内存丢失而全量重来；也保证已注册代码里的 token 仍然有效。
 */
async function loadRegistrationSignatures(): Promise<Record<string, string>> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return {};
    const data = await chrome.storage.session.get([REGISTRATION_SIGNATURES_KEY]);
    const stored = data[REGISTRATION_SIGNATURES_KEY];
    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function saveRegistrationSignatures(signatures: Record<string, string>): Promise<void> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
    await chrome.storage.session.set({ [REGISTRATION_SIGNATURES_KEY]: signatures });
  } catch {
    // 忽略 session storage 写入失败，下次会按未知签名重新注册
  }
}

/**
 * 回退开关：置为 true 时退回旧的全量 unregister + register 路径，
 * 注册出问题时可在扩展的 storage 里临时切回。
 */
async function isLegacyFullRegistrationEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.local.get([REGISTRATION_STRATEGY_KEY]);
    return result[REGISTRATION_STRATEGY_KEY] === true;
  } catch {
    return false;
  }
}

async function buildUserScriptRegistration(
  script: ScriptInfo,
  transport: 'runtime' | 'page'
): Promise<UserScriptRegistration | null> {
  const config = resolveCompatConfig(script);
  const patterns = buildRegistrationPatterns(config);
  if (patterns.matches.length === 0) return null;

  const token = await rotateInstanceToken(script.id);
  const assets = await loadRuntimeAssets(config.require, config.resources);
  if (assets.warnings.length > 0) {
    console.warn(`[EdgeGenius] Script "${script.name}" asset warnings:`, assets.warnings);
  }

  return {
    id: toRegistrationId(script.id),
    matches: patterns.matches,
    ...(patterns.excludeMatches.length > 0 ? { excludeMatches: patterns.excludeMatches } : {}),
    js: [{
      code: buildWrappedUserScript(script, {
        token,
        transport,
        requires: assets.requires,
        resources: assets.resources,
        appVersion: APP_CONFIG.APP_VERSION
      })
    }],
    runAt: toChromeRunAt(config.runAt),
    world: 'USER_SCRIPT' as const
  };
}

/**
 * 注册入口：所有调用都经过串行队列，避免并发 unregister 把刚注册的批次删掉。
 */
export function syncUserScriptsApi(force: boolean = false): Promise<{ ok: boolean; failedIds: string[] }> {
  return registrationQueue(() => syncUserScriptsApiOnce(force));
}

async function syncUserScriptsApiOnce(force: boolean): Promise<{ ok: boolean; failedIds: string[] }> {
  const userScriptsApi = getUserScriptsApi();
  if (!userScriptsApi) return { ok: false, failedIds: [] };

  try {
    const transport: 'runtime' | 'page' = (await ensureGmRuntimeTransport()) ? 'runtime' : 'page';
    const scripts = (await getStoredScripts()).filter((script) => script.enabled);
    const desired = scripts.map((script) => ({
      id: toRegistrationId(script.id),
      signature: computeScriptRegistrationSignature(script, transport),
      script
    }));

    const existing = await userScriptsApi.getScripts().catch(() => []);
    const knownSignatures = await loadRegistrationSignatures();
    const strategy = (await isLegacyFullRegistrationEnabled()) ? 'full' : 'diff';

    const plan = planRegistration({
      desired: desired.map((item) => ({ id: item.id, signature: item.signature })),
      existingIds: existing.map((item) => item.id),
      knownSignatures,
      strategy,
      force
    });

    if (plan.mode === 'skip') return { ok: true, failedIds: [] };

    if (plan.toUnregister.length > 0) {
      await userScriptsApi.unregister({ ids: plan.toUnregister });
    }

    const nextSignatures: Record<string, string> = { ...knownSignatures };
    for (const id of plan.toUnregister) {
      delete nextSignatures[id];
    }

    const desiredById = new Map(desired.map((item) => [item.id, item]));
    const failedIds = new Set<string>();

    // 先尝试批量注册；失败时逐个重试，避免一个脚本拖垮整批
    const pending: UserScriptRegistration[] = [];
    const pendingIds: string[] = [];
    for (const id of plan.toRegister) {
      const target = desiredById.get(id);
      if (!target) continue;
      const registration = await buildUserScriptRegistration(target.script, transport);
      if (!registration) {
        delete nextSignatures[id];
        failedIds.add(id);
        continue;
      }
      pending.push(registration);
      pendingIds.push(id);
    }

    if (pending.length > 0) {
      try {
        await userScriptsApi.register(pending);
        pendingIds.forEach((id) => {
          nextSignatures[id] = desiredById.get(id)?.signature || '';
        });
      } catch (batchError) {
        console.warn('[EdgeGenius] Batch userScripts registration failed, retrying one by one:', batchError);
        for (let index = 0; index < pending.length; index += 1) {
          const registration = pending[index];
          const id = pendingIds[index];
          try {
            await userScriptsApi.register([registration]);
            nextSignatures[id] = desiredById.get(id)?.signature || '';
          } catch (error) {
            delete nextSignatures[id];
            failedIds.add(id);
            console.warn(`[EdgeGenius] Failed to register user script ${registration.id}:`, error);
          }
        }
      }
    }

    // 只保留当前应有的签名，避免残留
    const desiredIds = new Set(desired.map((item) => item.id));
    for (const key of Object.keys(nextSignatures)) {
      if (!desiredIds.has(key)) delete nextSignatures[key];
    }
    await saveRegistrationSignatures(nextSignatures);

    // 只有全部应注册脚本都成功才视为原生可用；失败 id 交给调用方按脚本粒度回退
    return buildRegistrationOutcome(desired.map((item) => item.id), failedIds);
  } catch (e) {
    console.warn('[EdgeGenius] chrome.userScripts unavailable, falling back to executeScript:', e);
    return { ok: false, failedIds: [] };
  }
}
