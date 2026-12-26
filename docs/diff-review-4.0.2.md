# EdgeGenius 4.0.2 恢复保真度与 4.0.10 差距审查

- 审查对象：`/home/trae/recover`（分支 `trae/edgegenius-4.x`，恢复提交 `eb88727`，父提交 `f076c57`）
- 基准补丁：`/trae/shared/agv2_3d237ed415b0fc650f0d31ce942bee81d5b61a08/review-4.0.2/full-4.0.2.patch`
- 补丁 sha256：`b294570151d21b2e2c35ad6d5a6173623a00f5e21e0dc9286598ff5b68190b52`
- 本次只做审查与报告，未修改业务代码、未升版本、未新建提交。

## 1. 恢复保真度结论

### 1.1 补丁应用完整性

结论：**无 fuzz、无半应用，76 个非 release 文件与补丁逐文件完全一致。**

| 检查项 | 实测结果 |
|---|---|
| 补丁 `diff --git` 条目 | 80 个；其中 `release/*` 4 个，按 `--exclude='release/*'` 排除 |
| 实际应用文件数 | 76 个（含被引号转义的 `.attachments/...` 路径） |
| 补丁非 release 增删行 | `git apply --numstat --exclude=release/*` 汇总 **9043 行新增 / 3568 行删除** |
| 恢复提交增删行 | `git diff --numstat f076c57 eb88727` 汇总 **9043 / 3568**，76 个文件 |
| 逐文件对比 | 补丁 numstat 与提交 numstat 的 `{文件: (新增, 删除)}` 映射完全相等 |
| 反向校验 | `git apply --check -R --exclude='release/*' full-4.0.2.patch` 退出码 0，说明工作树与补丁结果一致 |
| 应用告警 | 仅原有的 trailing whitespace 提示，无 fuzz/offset 提示 |

说明：补丁中有 4 个 `release/*` 文件被明确排除，未恢复到 4.0.2 仓库；其余 76 个文件全部按补丁落地。

### 1.2 版本号四处一致性

| 位置 | 实测值 |
|---|---|
| `package.json:4` | `4.0.2` |
| `manifest.json:4` | `4.0.2` |
| `config/appConfig.ts:68` `APP_VERSION` | `4.0.2` |
| `config/appConfig.ts:74` `GITHUB.USER_AGENT` | `EdgeGenius/4.0.2` |
| `package-lock.json:3` 根 `version` | `4.0.2` |
| `package-lock.json:9` `packages[""].version` | `4.0.2` |

四处（package / manifest / appConfig / package-lock）一致为 **4.0.2**。

### 1.3 构建与测试实测

在 `/home/trae/recover` 执行：

| 命令 | 结果 |
|---|---|
| `npm ci` | 成功 |
| `npx tsc --noEmit` | 通过（无输出错误） |
| `npx vitest run` | **22 个测试文件 / 205 例全部通过** |
| `npx vite build` | 成功，生成 `dist/` |
| `dist/manifest.json` | `version: 4.0.2` |

### 1.4 新增文件与明显残缺检查

| 检查项 | 结果 |
|---|---|
| `services/ai/` | 12 个文件齐全：`constants.ts`、`credentials.ts`、`customOpenAI.ts`、`deepseek.ts`、`generation.ts`、`http.ts`、`index.ts`、`openaiCompatible.ts`、`prompt.ts`、`sse.ts`、`task.ts`、`types.ts` |
| `domain/` | 不存在（4.0.2 尚未拆 domain，符合预期） |
| `hooks/useAIGeneration.tsx` | 存在 |
| `utils/gmAuth.ts` / `utils/gmWrapper.ts` / `utils/scriptMatch.ts` | 均存在 |
| 其他关键文件 | `utils/injectionPlan.ts`、`injectionPolicy.ts`、`registrationPlan.ts`、`scriptSecurity.ts`、`syncConflict.ts`、`versioning.ts`、`serialQueue.ts`、`editorDraft.ts`、`services/gmAssets.ts`、`docs/smoke-test-4.0.2.md` 均存在 |
| 0 字节文件 | 未发现 |
| 冲突标记（`<<<<<<<` / `=======` / `>>>>>>>`） | 未发现 |
| 仓库卫生（4.0.2 基线状态） | `LICENSE` 不存在；`bun.lock` 存在且被 git 跟踪；`.attachments/` 探针脚本被跟踪；`scripts/` 目录不存在 |

## 2. 3.5.0 → 4.0.2 改动概览（按目录）

基线 `f076c57`（3.5.0）到恢复提交 `eb88727`（4.0.2）共 **76 个文件，+9043 / -3568**：

| 目录 | 文件数 | 新增 | 删除 | 主要内容 |
|---|---:|---:|---:|---|
| `(root)` | 13 | 2509 | 2112 | `App.tsx`、`background.ts`、`content.ts`、`server.ts`、`package.json`、`manifest.json`、`README.md`、构建配置等 |
| `services/` | 18 | 1130 | 668 | `services/ai/` 12 个文件、`scriptService`、`scriptImport`、`githubRepo`、`githubAuth`、`gmAssets` 等 |
| `utils/` | 15 | 2133 | 264 | GM 兼容层 `gmAuth`/`gmWrapper`/`scriptMatch`、注入计划、注册计划、安全分析、diff、版本、串行队列、草稿等 |
| `tests/` | 18 | 1894 | 186 | 22 个测试文件（含 setup），覆盖 GM 兼容、AI、diff、安全、导入、同步冲突等 |
| `components/` | 7 | 524 | 305 | 编辑器、列表、GitHub 状态/同步、Toast 等 |
| `config/` | 1 | 70 | 33 | 版本号、配额、默认模板、AI/GitHub 配置 |
| `hooks/` | 1 | 90 | 0 | `useAIGeneration.tsx` |
| `docs/` | 1 | 476 | 0 | `smoke-test-4.0.2.md` |
| `.github/` | 1 | 39 | 0 | GitHub 模板/配置 |
| `.attachments/` | 1 | 178 | 0 | 探针脚本（`--exclude='release/*'` 未排除，属于补丁内容） |

**与当初交付的一致性判断**：

- 与 `commits.txt` 记录的 3.5.1 → 3.6.0 → … → 4.0.2 链路一致；4.0.2 交付的核心事实全部吻合：版本 4.0.2、22 个测试文件 / 205 例、`services/ai/` 12 个模块、GM 兼容层、注入计划/注册计划、移除 Gemini（README 已声明 4.0.0 起移除）。
- 补丁是 4.0.2 工作树的完整快照（排除 `release/*` 后），逐文件 numstat 与提交完全一致，反向应用无 fuzz，因此可视为**与补丁来源的 4.0.2 交付一致**。
- 注意：补丁本身包含 `.attachments` 探针脚本与 `bun.lock`，`LICENSE` 在 4.0.2 中缺失（README 已链接 `[MIT](LICENSE)`）；这些是 4.0.2 的真实状态，不是恢复遗漏。

## 3. 4.0.2 → 4.0.10 差距清单

状态定义：`已存在` = 4.0.2 已完整实现；`部分存在` = 已有雏形/部分逻辑但目标项未完成；`缺失` = 目标项基本未做。工作量：`S` 单文件小改、`M` 多文件/需补测试、`L` 结构性拆分或跨模块改造。

### 4.0.3（13 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.3 | i18n 占位符统一 `{{}}` 且 `t()` 全局替换 | 部分存在 | `utils/i18n.tsx:847-854` 的 `t()` 已支持 `{{k}}`，但用 `text.replace(...)` 只替换首次出现；`syncConflictMeta`（80/285/488/691）与 `securityDangerWarning`/`securityPermissionWarning`（180-181/383-384/586-587/789-790）仍用单花括号；`tests/i18n.test.ts:9-12` 只校验单花括号占位符 | S |
| 4.0.3 | `sanitizeScriptCode` 已删除 | 缺失 | `services/scriptService.ts:38-44` 仍定义 `<script>` 正则删除；`saveScript` 在 `63-64` 调用 | S |
| 4.0.3 | 同步元数据严格以脚本头为准，空即空 | 缺失 | `services/scriptImport.ts:63-88` 缺省时回退 `existingScript` 或 `*://*/*`；`utils/metadata.ts:174` 无 `@name` 时回退 `无标题脚本`；`scriptImport.ts:69` 再回退 `Untitled script` | M |
| 4.0.3 | 注册返回值只在全部成功时为 true | 缺失 | `background.ts:637-638` 为 `return desired.length === 0 \|\| registered + alreadyRegistered > 0`，部分成功仍返回 true | S/M |
| 4.0.3 | AI 任务 generationId 守卫 | 缺失 | `background.ts:367-369` 与 `400-408` 只判断 `if (currentTask)`；`services/backgroundAI.ts:70-89` 使用全局 `webTask`/`webGenerationCancelled`；`services/ai/task.ts` 无 generationId 字段 | M |
| 4.0.3 | diff 尾部折叠修复 + 大文件降级预算 | 部分存在 | `utils/simpleDiff.ts:176-232` 已有 `processDiffWithContext` 尾部折叠分支；但 `diffLines`（103-122）仍是无预算 Myers，`trace` 随 `D` 增长；`diffLinesLCS`（124-130）仅在 >1000 行时回退到同一 `diffLines`，无显式降级预算 | M |
| 4.0.3 | GitHub 只有 404 返回空、其余抛结构化错误、请求超时 | 部分存在 | `services/githubRepo.ts:91-112` `handleApiError` 对 404 返回 `null as never`，其余抛普通 `Error`；上传内联 `getExistingFileSha`（342-360、514+）任何非 2xx/catch 都返回 null；`checkScriptExistsInRepo:607-618` 非 404 也返回 `exists:false`；`githubRepo.ts`/`githubAuth.ts` 无请求超时/`AbortController` | M |
| 4.0.3 | 云删除失败不误报成功、改名删旧文件 | 缺失 | `components/ScriptList.tsx:96-110` 云端删除失败只 `console.warn`，随后仍弹 `deletedNamed` 成功提示；`App.tsx` 与 `ScriptEditor.tsx` 保存改名后无删除旧云端文件逻辑；`services/githubRepo.ts:636-640` 存在性检查失败直接返回 `{success:true}` | M |
| 4.0.3 | 列表云徽标走缓存不逐脚本请求 | 缺失 | `components/ScriptList.tsx:46-61` 对每个脚本 `Promise.all(... checkScriptExistsInRepo(script.name))`；`utils/` 无 cloudCache 模块 | M |
| 4.0.3 | `@name` 允许 `:` `/` | 缺失 | `utils/helpers.ts:13-24` `validateFilename` 的非法字符集包含 `:` 与 `/`；`services/scriptService.ts:30-32` 直接用它校验脚本名 | S |
| 4.0.3 | `@grant GM_download` 授权 | 部分存在 | `utils/gmWrapper.ts:630-678` 已定义 `GM_download`，但内部走 `GM_xmlhttpRequest`；`background.ts:785-790` 只校验 `@grant GM_xmlhttpRequest`，`utils/scriptMatch.ts:255` 只有 `grantsGMXmlHttpRequest`；没有针对 `GM_download` 的授权判定 | S/M |
| 4.0.3 | 保存前配额预检 + 历史 2MB 预算 | 缺失 | `services/scriptService.ts:75-110` 历史只按条数 `MAX_HISTORY_VERSIONS=30` 截断，无字节预算；保存前无 `storage` 配额预检；`config/appConfig.ts:60-66` 仅定义 `MAX_HISTORY_VERSIONS` | M |
| 4.0.3 | 加密密钥以 `chrome.storage.local` 为唯一源并共享 Promise | 缺失 | `utils/encryption.ts:13-58` 优先 `memoryKey`/`localStorage` 并异步同步到 `chrome.storage`；`getDeviceKeyForServiceWorker:68-91` 与 `initEncryptionKey:93-111` 各自独立读写，无共享 Promise，也未清理旧 localStorage 密钥 | M |

### 4.0.4（6 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.4 | `configureWorld({messaging:true})` + `onUserScriptMessage` 原生直连 | 缺失 | 全仓无 `configureWorld`/`onUserScriptMessage`；`background.ts:520-545` 仍注册 `world:'USER_SCRIPT'` 并由 `content.ts` postMessage 转发 | M/L |
| 4.0.4 | 请求/响应/abort/日志均不含 token | 部分存在 | `utils/gmWrapper.ts:588-592` 请求 payload 含 `token: egCfg.token`；`484-490` abort 也带 token；`content.ts:107-175` 继续转发 token 给 background；响应 `postResponse` 不含 token，`egEmitLog` 与 background `SCRIPT_LOG` 也不含 token | M |
| 4.0.4 | token 分实例与 tab 两类、tab 覆盖复用 + TTL | 部分存在 | `utils/gmAuth.ts:57-107` 已支持实例/tab 两类记录与 `expiresAt`；`background.ts:186-196` 实例 token 复用；`201-206` `getOrCreateTabToken` 每次注入都新建 token，没有按 `scriptId+tabId` 覆盖复用 | S/M |
| 4.0.4 | nonce 绑定 token + scriptId + 参数哈希 | 部分存在 | `utils/gmAuth.ts:118-133` `consumeNonce` 仅按 `${scriptId}:${nonce}` 防重放；`utils/gmWrapper.ts:460-461` 随机生成 requestId/nonce，未绑定 token、scriptId 与参数哈希 | M |
| 4.0.4 | `@connect` 逐跳手动重定向校验 | 缺失 | `background.ts:825-833` `fetch(..., redirect:'follow')`；`authorizeGmXhrRequest` 只在 `789` 校验初始 URL 的 `isConnectAllowed`，无逐跳重定向检查 | M |
| 4.0.4 | SCRIPT_LOG 鉴权 + 字段校验 + 节流 | 部分存在 | `content.ts:83-103` 已校验 scriptId/level/message 长度；`background.ts:942-959` 校验 sender.id 与 scriptId/message 后落库；但无 token/脚本匹配鉴权，也无写入节流；默认 `isScriptLoggingEnabled` 关闭仅降低暴露面 | M |

### 4.0.5（1 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.5 | 存在 `domain/` 层（12 模块）与 `scripts/check-boundaries.mjs` 接入 verify | 部分存在 | `domain/` 目录不存在；对应逻辑散落在 `utils/`：`metadata.ts`、`scriptMatch.ts`、`gmAuth.ts`、`gmWrapper.ts`、`registrationPlan.ts`、`injectionPlan.ts`、`injectionPolicy.ts`、`scriptSecurity.ts`、`syncConflict.ts`、`versioning.ts`、`serialQueue.ts`；`gmRedirect` 无对应实现；`scripts/` 不存在，`package.json:16` verify 只有 typecheck+test+build | L |

### 4.0.6（5 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.6 | 存在 `services/settingsService.ts`、`utils/settingsStorage.ts` | 缺失 | 两文件均不存在；`services/scriptService.ts:330-460` 仍包含 DeepSeek Key、AI provider、language、custom config 的读写，`services/ai/credentials.ts` 另行读凭据 | M |
| 4.0.6 | i18n 不再依赖 services | 缺失 | `utils/i18n.tsx:3` 仍 `import { getStoredLanguage, setStoredLanguage } from '../services/scriptService'` | S |
| 4.0.6 | scriptImport 无动态 import | 缺失 | `services/scriptImport.ts:57`、`:91` 仍 `await import('./scriptService')` | S |
| 4.0.6 | 零引用导出已清理 | 缺失 | 仍存在 `services/githubRepo.ts:24 setScriptRepoName`、`:276 uploadFile`、`:446 deleteFile`、`:478 getFileSha`；`services/githubAuth.ts:206 getRedirectUriForDisplay`；`services/scriptImport.ts:96 decodeGitHubContent`、`:113 importScriptsFromGitHub`、`:172 isScriptFile` | S |
| 4.0.6 | 边界脚本覆盖 services/utils | 缺失 | `scripts/check-boundaries.mjs` 不存在；`package.json` 无 boundaries 脚本，verify 未接入 | M |

### 4.0.7（1 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.7 | `background/` 下 aiTaskHost、gmBridge、userScriptRegistry、tabInjection 四模块；`background.ts` 约 122 行；fakeChrome + 四模块测试 | 缺失 | `background/` 不存在；`background.ts` 共 **1047 行**（wc -l）；`tests/helpers/` 不存在，无四个模块级测试（现有测试见 `tests/` 22 个文件） | L |

### 4.0.8（7 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.8 | 存在 `services/syncService.ts`、`hooks/useGitHubSync.ts`、`components/SettingsView.tsx`，`App.tsx` 约 365 行 | 缺失 | 三文件均不存在；`App.tsx` 共 **959 行**，内联 `SettingsView`（139 起）与同步编排（`applySync` 719、`startSync` 780） | L |
| 4.0.8 | 设置页保存竞态修复 | 缺失 | `App.tsx:171-186` 异步加载 key 无 `loaded` 状态；`handleSaveKeys` 无 try/catch；`183-185` 的 `setTimeout` 未在卸载时清理；保存按钮只在 `saving` 时禁用（338-340） | S/M |
| 4.0.8 | 登出清空设置页 PAT 输入框 | 缺失 | `App.tsx:159` `gitHubToken` 状态；`handleGitHubLogout`（699-709）只清 `gitHubUser`/同步状态，未清 PAT 输入；SettingsView 仍在设置视图挂载 | S |
| 4.0.8 | 同步并发保护与中止后续步骤 | 缺失 | `App.tsx:780` `startSync` 无 `isSyncing` 守卫；`applySync`（719-777）循环无取消检查；`closeSyncModal`（866-871）只重置状态，不中止正在进行的下载/上传 | M |
| 4.0.8 | 冲突面板展示本地/云端代码差异预览 | 部分存在 | `utils/syncConflict.ts:11-20` 已带 `localCode`/`cloudCode` 与增删行数；但 `App.tsx:393-401` 只渲染名称、版本、`+added -removed`，未渲染 diff 预览 | S/M |
| 4.0.8 | `getStoredLanguage` 校验枚举 | 缺失 | `services/scriptService.ts:392-399` 直接 `return result.app_language \|\| Language.ZH_CN`，未校验枚举；`utils/i18n.tsx:838` 直接 `setLanguageState(lang)` | S |
| 4.0.8 | `t` 与 Provider value 用 memo/callback 稳定 | 缺失 | `utils/i18n.tsx:835-858` 每次渲染新建 `t` 函数与 `{language,setLanguage,t}` 对象，无 `useMemo`/`useCallback` | S |

### 4.0.9（11 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.9 | 元数据不预转义 | 缺失 | `utils/metadata.ts:2` 引入 `escapeHtml`；`:95` 转义 version、`:174` 转义 name、`:179` 转义 description | S |
| 4.0.9 | 备份导入 schema 校验 + 容量预检 | 缺失 | `services/scriptService.ts:258-310` 直接 `const scriptsToImport = data.scripts \|\| []` 后逐条 `saveScript`，无字段类型/必填校验、无非法跳过计数、无容量/配额预检；仅检查总数 `> MAX_SCRIPT_COUNT` | M |
| 4.0.9 | `@version` 仅正文变化时递增 | 缺失 | `components/ScriptEditor.tsx:402-405` 只要 `localScriptId` 存在就 `bumpVersionInCode(cleanedCode)`；`scriptService.ts:80-93` 历史虽只在代码变化时追加，但版本已被递增 | S |
| 4.0.9 | 放弃未保存修改时清草稿 | 缺失 | `App.tsx:643-650` `guardDirty` 确认动作直接执行 `action`，未 `clearEditorDraft`；`components/ScriptEditor.tsx:762-773` 的 `handleBack` 放弃分支只 `onCancel()`；草稿在 `604-606` 持续写入 | S |
| 4.0.9 | 离开编辑器/卸载释放 AI 任务；重连用恢复后的草稿而非 `initialCode` | 缺失 | `components/ScriptEditor.tsx:368-378` 卸载只清 timer，未 `completeAIGeneration`；重连时 `574` 用 `initialCode` 作为快照，`586-589` 审阅 diff 也用 `initialCode` 而非 `restoredCode` | S/M |
| 4.0.9 | 安全扫描/域名提取防抖或保存前计算；行号渲染上限/虚拟化 | 缺失 | `components/ScriptEditor.tsx:324-327` 每次 `code` 变化 `useMemo` 全量 `generateSecurityReport` 与 `code.split('\n')`；`945-949` 生成全部行号，`1214-1216` 全量渲染；无防抖、无 1000 行上限 | S/M |
| 4.0.9 | `parseDisplayMetadata` 复用领域解析；`buildMetadataHeader` 中文走 i18n | 缺失 | `components/ScriptEditor.tsx:81-115` 手写正则解析；`:117-131` 硬编码 `@description  用户自定义脚本` | S |
| 4.0.9 | `withTimeout` settle 清定时器并支持取消 fetch；SSE 空闲超时；stale 用 `lastActivityAt` | 缺失 | `services/ai/http.ts:14-21` `Promise.race` 的 `setTimeout` 从不清理、不支持 `AbortSignal`；`services/ai/sse.ts:40-105` 无空闲超时；`services/ai/task.ts:80-91` 用 `now - task.startTime`，`background.ts:34` 固定 150s stale 判定 | M |
| 4.0.9 | 自定义 provider 默认要求 https，`localhost` 例外，保存时校验提示 | 部分存在 | `services/ai/http.ts:28-37` `isHttpUrl` 同时允许 http/https；`services/ai/customOpenAI.ts:16-19` 仅做 `isHttpUrl`；`App.tsx:178-186` 保存设置无 URL 校验/提示 | S |
| 4.0.9 | `prompt.ts` 按预算截断 `currentCode`，上下文 URL 只传 origin | 缺失 | `services/ai/prompt.ts:36` 只做控制字符清洗；`:76`/`:110` 直接传完整 URL；`:113` 直接拼接完整 `input.currentCode`，无 20000 字符截断 | S/M |
| 4.0.9 | GitHub 上传逻辑合并重试、`handleApiError` 返回 AppError、文件名短哈希、存在性检查失败不报成功 | 部分存在 | `services/githubRepo.ts:342-...` 与 `514-...` 内联重复上传+重试逻辑；`:91-112` `handleApiError` 返回 `null as never` 且抛普通 Error；`:14-16` `toScriptFileName` 仅替换非法字符无短哈希；`:636-640` 存在性检查失败返回成功；已有 409/422 sha 重试雏形 | M/L |

### 4.0.10（10 项）

| 批次 | 项目 | 状态 | 证据 | 工作量 |
|---|---|---|---|---|
| 4.0.10 | `start` 改 `tsx server.ts` + `engines.node >=18`；移除 `sharp` 等未用依赖；`@types/express` 移到 devDependencies | 缺失 | `package.json:8` `"start": "node server.ts"`；无 `engines`；`:19` `@types/express` 在 `dependencies`；devDeps 仍含 `sharp`、`@testing-library/jest-dom`、`@testing-library/user-event`（27/29/39）；verify 仅 typecheck+test+build（16） | S/M |
| 4.0.10 | `server.ts` 安全响应头、去掉未用 `express.json`、生产缺失带扩展名资源 404、HOST 可配置 | 缺失 | `server.ts:10` `HOST = '0.0.0.0'` 硬编码；`:14` 使用 `express.json({limit:'1mb'})`；`:18-25` 静态后对所有 GET 一律回 `index.html`；无安全头、未禁用 `x-powered-by` | S/M |
| 4.0.10 | `manifest.json` CSP 去掉 `'wasm-unsafe-eval'`（权限不动） | 缺失 | `manifest.json:42` 仍为 `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`；权限块 `storage/scripting/userScripts/tabs/activeTab` 保持原样 | S |
| 4.0.10 | `scripts/check-build.mjs` 检查 background/content 无顶层 import/export 并 `node --check`，接入 verify | 缺失 | `scripts/` 目录不存在；`package.json:16` verify 无构建断言 | S |
| 4.0.10 | 可访问性：ConfirmDialog 焦点陷阱；登出弹层 dialog/aria-modal/Escape；下拉按钮 `aria-expanded`；补 `type="button"` | 部分存在 | `components/Toast.tsx:108-137` 已有 Escape、恢复焦点、初始聚焦，但无 Tab 焦点陷阱；`components/GitHubUserStatus.tsx:117-147` 登出弹层无 `role="dialog"`/`aria-modal`/Escape；`ScriptEditor.tsx:1009,1057` 已有 `aria-expanded`，但 `GitHubUserStatus.tsx:58` 下拉按钮无 `aria-expanded`/`aria-haspopup`；App/ScriptEditor/ScriptList/Toast/GitHubUserStatus/GitHubSync 的 `<button>` 均未写 `type="button"`（分别 16/23/6/3/6/4 个） | S/M |
| 4.0.10 | 硬编码文案走 i18n；`formatTimestamp` 按语言；服务层英文错误映射错误码→i18n key | 部分存在 | 硬编码：`App.tsx:468` `Personal Access Token`、`:475` `创建 Token`、`:503` `需要勾选 repo 和 user 权限`、`:514` `验证中...`、`:519` `连接 GitHub`；`ScriptEditor.tsx:1233/1346/1352/1363` 英文 aria-label；`ScriptList.tsx:70/86/112/129/160/173` `'Unknown error'`、`:304` `'Disable script'/'Enable script'`；`Toast.tsx:75` `'Close notification'`；`utils/helpers.ts:46-54` 固定 `zh-CN`；`utils/i18n.tsx:870-876` `translateMessage` 只做精确 key 翻译，无错误码映射；`utils/errors.ts` 已有 `ErrorCodes`/`AppError` 可复用 | M |
| 4.0.10 | README 与冒烟清单 SPA 语义与 `domain/injectionPlan.ts` 实现对齐 | 部分存在 | `README.md:296` 只写了原生 userScripts 下 SPA 不重注入，未说明回退路径按脚本 id 去重；`docs/smoke-test-4.0.2.md:97` 仍写“URL 变化后脚本会针对新 URL 再执行…按 `脚本 id + URL` 去重”，与 `utils/injectionPlan.ts:1-4`（同一文档内按脚本 id 去重）和 `background.ts:676` 注释矛盾 | S |
| 4.0.10 | 补 `LICENSE`（MIT） | 缺失 | 根目录无 `LICENSE`，但 `README.md:334` 已写 `[MIT](LICENSE)` | S |
| 4.0.10 | 删除 `bun.lock` | 缺失 | `bun.lock` 仍存在（127,913 字节）且被 git 跟踪 | S |
| 4.0.10 | 移除误提交的 `.attachments` 探针脚本 | 缺失 | `.attachments/file_ad0pqd5h.yzzgp-c96da3aa/file_ad0pqd5h.yzzgp_探针脚本（DOM_可用性检测）.user.js` 仍被 git 跟踪 | S |

## 4. 4.0.2 中已存在、重做时避免重复劳动的项

以下能力在 4.0.2 已落地，后续批次多数是**增强/迁移/接线**，不要从零重写：

1. **i18n 占位符**：`utils/i18n.tsx:847-854` 已支持 `{{k}}`，`tests/i18n.test.ts` 已有四语言 key/占位符一致性测试。重做 4.0.3 时只需统一单花括号 key 并改为全局替换。
2. **ConfirmDialog 可访问性**：`components/Toast.tsx:108-137` 已有 `role="dialog"`、`aria-modal`、`aria-labelledby`、Escape 关闭、关闭后焦点恢复、初始聚焦确认按钮。4.0.10 只需补 Tab 焦点陷阱。
3. **`aria-expanded`**：`components/ScriptEditor.tsx:1009,1057` 安全面板/历史按钮已有 `aria-expanded`；只需补 `GitHubUserStatus` 等缺失的下拉按钮。
4. **结构化错误基础设施**：`utils/errors.ts:1-115` 已有 `AppError`、`ErrorCodes`、`createGitHubError`、`createRateLimitError`、`createAuthError`、`createTimeoutError`。4.0.3/4.0.9/4.0.10 应复用它们，而不是另建错误体系。
5. **GM 鉴权守卫**：`utils/gmAuth.ts:57-167` 已有 `GmRequestGuard`、实例/tab token 记录、TTL、nonce 防重放、序列化/恢复、token 格式校验；`background.ts:760-793` 已有 token+nonce+启用+匹配+`@grant`+`@connect` 完整校验。4.0.4 只需补 tab token 复用、nonce 参数绑定、逐跳重定向与去 token 传输。
6. **content 侧校验**：`content.ts:83-175` 已有请求字段、URL、方法、body 大小、header 数量、日志字段长度校验；日志已不带 token。4.0.4 只需补 SCRIPT_LOG 鉴权/节流，并移除 XHR/abort 中的 token。
7. **元数据解析器**：`utils/metadata.ts:1-205` 已支持 Tampermonkey 全量指令、本地化 name/description、`parseScriptMetadata`、`normalizeRunAt`。4.0.9 只需去掉 `escapeHtml` 并让编辑器复用。
8. **安全分析器**：`utils/scriptSecurity.ts:18-207` 已有注释/字符串剥离、危险 API 检测、域名提取、`generateSecurityReport` 和 i18n `descriptionKey`。4.0.9 只需编辑器侧防抖/缓存，不必重写扫描规则。
9. **冲突检测数据**：`utils/syncConflict.ts:11-69` 已计算 `localCode`/`cloudCode`、`added`/`removed` 与冲突名集合。4.0.8 只需在 UI 展示 diff 预览。
10. **diff 算法**：`utils/simpleDiff.ts` 已有 Myers、LCS 阈值回退、`processDiffWithContext` 上下文折叠及 9 个单测。4.0.3 只需修尾部折叠边界并补大文件降级预算。
11. **草稿系统**：`utils/editorDraft.ts:1-47` 已有 sessionStorage 保存/读取/清除，`ScriptEditor.tsx:536-541` 已恢复草稿。4.0.9 只需在“放弃修改”路径清草稿。
12. **AI 任务状态机**：`services/ai/task.ts` 已有任务创建/追加/完成/失败/取消/超时状态流转；`background.ts:320-450` 已有落盘与清理；`ScriptEditor.tsx:716,754` 已在保存/回退时调用 `completeAIGeneration`。4.0.3/4.0.9 只需加 generationId、卸载释放与草稿基线。
13. **GitHub 重试雏形**：`services/githubRepo.ts` 已有 409/422 sha 冲突重试与 `toScriptFileName`；4.0.3/4.0.9/4.0.10 是在其上合并逻辑、修错误语义和加短哈希。
14. **导入校验**：`services/scriptImport.ts:10-46` 已有 `validateScriptFormat`、大小/元数据/扩展名校验；4.0.3/4.0.6 只改元数据回退与静态导入。
15. **注入计划**：`utils/injectionPlan.ts` 与 `utils/injectionPolicy.ts` 已实现“同一文档按脚本 id 去重”和“原生 userScripts 下 SPA 跳过内联回退”；4.0.5 只需迁入 `domain/` 并同步文档/冒烟清单，不要改语义。
16. **AI 生成 hook**：`hooks/useAIGeneration.tsx` 已存在并轮询后台任务；4.0.8 新增的是 `useGitHubSync`，不要重建 AI hook。
17. **配置常量**：`config/appConfig.ts` 已有版本号、`MAX_HISTORY_VERSIONS`、`LCS_THRESHOLD`、`DIFF.CONTEXT_LINES` 等；4.0.9/4.0.10 直接扩展，不要散落硬编码。
18. **README 兼容性说明**：`README.md:252-300` 已记录 GM 兼容矩阵与已知限制；4.0.10 只需修正 SPA 语义与 LICENSE 链接对应文件。

## 5. 重做建议顺序（仅建议，未执行）

1. 先做 4.0.5/4.0.6/4.0.7 的结构拆分与边界脚本（domain、settingsService、background 模块），为后续改动提供落点。
2. 再做 4.0.3/4.0.4 的行为修复（安全、同步、GM 通道）。
3. 然后 4.0.8/4.0.9 的 UI/编辑器与 AI 请求层修复。
4. 最后 4.0.10 的工程配置、a11y、i18n、文档与打包清理。
