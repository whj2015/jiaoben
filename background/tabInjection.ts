/**
 * 标签页注入调度：tabs.onUpdated 阶段判断、按 tab 去重、
 * executeScript(MAIN) 回退注入、badge 与脚本计数。
 */

import { buildWrappedUserScript, sanitizeScriptName } from '../domain/gmWrapper';
import {
  resolveCompatConfig,
  scriptMatchesUrl,
  ScriptCompatConfig
} from '../domain/scriptMatch';
import { decideFallbackInjection, InjectionPhase } from '../domain/injectionPolicy';
import { planFallbackInjection } from '../domain/injectionPlan';
import { loadRuntimeAssets } from '../services/gmAssets';
import { APP_CONFIG } from '../config/appConfig';
import { getOrCreateTabToken } from './gmBridge';
import { syncUserScriptsApi, toRegistrationId } from './userScriptRegistry';
import { getStoredScripts, isValidUrl } from './shared';
import type { ScriptInfo } from './shared';

const TAB_COUNTS_SESSION_KEY = 'tab_script_counts';

// Track injected scripts per tab navigation to prevent duplicate injection
const tabScriptCounts: Record<number, number> = {};
const tabInjectedScripts: Record<number, Set<string>> = {};
let initialized = false;

/** 模块级单例显式初始化（幂等）；tabs 事件由 background.ts 按原顺序注册。 */
export function initTabInjection(): void {
  if (initialized) return;
  initialized = true;
}

async function persistTabScriptCounts(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
  try {
    await chrome.storage.session.set({ [TAB_COUNTS_SESSION_KEY]: tabScriptCounts });
  } catch {
    // Ignore session storage errors on older environments
  }
}

async function loadTabScriptCount(tabId: number): Promise<number> {
  if (tabScriptCounts[tabId] !== undefined) {
    return tabScriptCounts[tabId];
  }
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    try {
      const data = await chrome.storage.session.get([TAB_COUNTS_SESSION_KEY]);
      const counts = (data[TAB_COUNTS_SESSION_KEY] || {}) as Record<string, number>;
      Object.entries(counts).forEach(([id, count]) => {
        tabScriptCounts[Number(id)] = count;
      });
    } catch {
      // Ignore
    }
  }
  return tabScriptCounts[tabId] || 0;
}

export async function updateBadge(tabId: number): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.action) return;

  const count = await loadTabScriptCount(tabId);

  if (count > 0) {
    chrome.action.setBadgeText({ text: count.toString(), tabId });
    chrome.action.setBadgeBackgroundColor({ color: '#DC2626', tabId });
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ color: '#FFFFFF', tabId });
    }
  } else {
    chrome.action.setBadgeText({ text: '', tabId });
  }
}

export async function checkAndInjectScripts(tabId: number, url: string, phase: InjectionPhase): Promise<void> {
  try {
    const scripts = await getStoredScripts();

    const matchedScripts = scripts.filter((script) => {
      if (!script.enabled) return false;
      return scriptMatchesUrl(url, resolveCompatConfig(script));
    });

    tabScriptCounts[tabId] = matchedScripts.length;
    await persistTabScriptCounts();
    await updateBadge(tabId);

    // Prefer native chrome.userScripts (bypasses strict CSP, supports exact runAt)
    const syncOutcome = await syncUserScriptsApi();
    const userScriptsActive = syncOutcome.ok;
    if (syncOutcome.failedIds.length > 0) {
      console.warn('[EdgeGenius] Some user scripts failed to register; falling back for failed scripts:', syncOutcome.failedIds);
    }
    const decision = decideFallbackInjection(userScriptsActive, phase);
    if (!decision.useFallback) {
      if (decision.reason === 'native-active-spa') {
        console.info(
          '[EdgeGenius] chrome.userScripts is active; skipping inline fallback re-injection for SPA navigation:',
          url
        );
      }
      return;
    }

    if (decision.reason === 'native-unavailable' && phase !== 'loading') {
      console.info(
        `[EdgeGenius] chrome.userScripts unavailable; using executeScript fallback injection (phase: ${phase}). Enable "Allow User Scripts" to avoid page CSP restrictions.`
      );
    }

    if (!tabInjectedScripts[tabId]) {
      tabInjectedScripts[tabId] = new Set();
    }

    // 同一文档内按脚本 id 去重（不再用 scriptId@url，避免 SPA 换 URL 后重复注入）
    const allCandidates = matchedScripts.map((script) => ({
      script,
      config: resolveCompatConfig(script)
    }));
    const failedRegistrationIds = new Set(syncOutcome.failedIds);
    const candidates = failedRegistrationIds.size > 0
      ? allCandidates.filter((item) => failedRegistrationIds.has(toRegistrationId(item.script.id)))
      : allCandidates;
    const injectionPlan = planFallbackInjection(
      candidates.map((item) => ({ id: item.script.id, runAt: item.config.runAt })),
      phase,
      tabInjectedScripts[tabId]
    );
    tabInjectedScripts[tabId] = new Set(injectionPlan.injectedIds);

    for (const candidate of injectionPlan.toInject) {
      const target = candidates.find((item) => item.script.id === candidate.id);
      if (!target) continue;
      void injectScriptFallback(tabId, target.script, target.config);
    }
  } catch (e) {
    console.error('[EdgeGenius] Injection failed:', e);
  }
}

async function injectScriptFallback(tabId: number, script: ScriptInfo, config: ScriptCompatConfig) {
  const sanitizedName = sanitizeScriptName(script.name);
  const injectImmediately = config.runAt === 'document-start';

  try {
    const token = await getOrCreateTabToken(script.id, tabId);
    const assets = await loadRuntimeAssets(config.require, config.resources);
    const wrappedCode = buildWrappedUserScript(script, {
      token,
      transport: 'page',
      requires: assets.requires,
      resources: assets.resources,
      appVersion: APP_CONFIG.APP_VERSION
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      injectImmediately,
      world: 'MAIN',
      func: (code: string, name: string) => {
        try {
          const scriptEl = document.createElement('script');
          scriptEl.textContent = code;
          (document.head || document.documentElement).appendChild(scriptEl);
          scriptEl.remove();
        } catch (e) {
          console.error(`[GM:${name}] Injection failed (may be blocked by page CSP; enable User Scripts permission in edge://extensions):`, e);
        }
      },
      args: [wrappedCode, sanitizedName]
    });
  } catch (err) {
    console.error(`[EdgeGenius] Failed to inject script ${sanitizedName}:`, err);
  }
}

export function handleTabUpdated(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  tab: chrome.tabs.Tab
): void {
  if (changeInfo.status === 'loading') {
    tabScriptCounts[tabId] = 0;
    tabInjectedScripts[tabId] = new Set();
    persistTabScriptCounts();
    updateBadge(tabId);
    if (tab.url && isValidUrl(tab.url)) {
      checkAndInjectScripts(tabId, tab.url, 'loading');
    }
    return;
  }

  if (changeInfo.url && isValidUrl(changeInfo.url)) {
    checkAndInjectScripts(tabId, changeInfo.url, 'spa');
    return;
  }

  if (changeInfo.status === 'complete' && tab.url && isValidUrl(tab.url)) {
    checkAndInjectScripts(tabId, tab.url, 'complete');
  }
}

export function handleTabActivated(activeInfo: chrome.tabs.TabActiveInfo): void {
  updateBadge(activeInfo.tabId);
}

export function handleTabRemoved(tabId: number): void {
  delete tabScriptCounts[tabId];
  delete tabInjectedScripts[tabId];
  persistTabScriptCounts();
}
