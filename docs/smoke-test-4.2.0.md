# EdgeGenius 4.2.0 真机冒烟清单

> 适用版本：**4.2.0**（dist/manifest.json 应为 `4.2.0`）
> 文档性质：人工回归清单，只描述验证步骤与预期，不代表代码改动。
> 建议一次性完整执行；每条的「实际结果」留空，现场勾选并补备注。

---

## 0. 环境准备（先做这几步，后面都依赖）

1. **构建产物**：在仓库根目录执行 `npm run verify`（边界检查 + 类型检查 + 单测 + 构建 + `scripts/check-build.mjs` 产物检查），确认 `dist/manifest.json` 的 `version` 为 `4.2.0`；也可单独执行 `npm run build` 后再跑 `npm run check:build`，确认 `background.js` / `content.js` 无顶层 import/export 且通过 `node --check`。
2. **浏览器**：Chrome/Edge 较新版本（`chrome.userScripts` 需要 Chrome 138+ 或已开放该 API 的版本；旧版本只能走回退注入）。
3. **加载扩展**：打开 `chrome://extensions`（Edge 为 `edge://extensions`）→ 打开「开发者模式」→「加载已解压的扩展程序」→ 选择 `dist/` 目录。
4. **开启用户脚本权限**：扩展详情页 → 打开「允许用户脚本 / Allow User Scripts」开关。**这是 MV3 原生注入链路的前提**，关闭时扩展会退回 `executeScript` 注入（见 1.2）。
5. **打开调试窗口**：扩展详情页 → 点击 Service Worker 的「检查视图」，全程保留控制台；页面侧用 F12 打开目标页控制台。
6. **准备测试素材**：
   - 一个本地空白站点或任意公开站点（建议 `https://example.com`、`https://github.com`（严格 CSP）、`https://www.w3schools.com/tags/tryit.asp?filename=html_iframe`（含 iframe））。
   - 一个 Tampermonkey 导出的 `.user.js`（含 `@match`、`@grant GM_xmlhttpRequest`、`@require` 更佳）。
   - 一个只声明 `@include` 的脚本（见 6.2）。
   - AI 部分需要：DeepSeek API Key、一个 OpenAI 兼容端点（或本地 mock，见附录 A）。
7. **数据备份**：进入扩展 → 设置 →「备份」，先导出一份 JSON，避免验证过程中误删脚本。

> 提示：清单中「预期结果」以当前 4.2.0 代码实现为准；若实际与预期不同，先记录现象再判定，不要直接改数据掩盖问题。

---

## 1. 安装与权限

### 1.1 安装与基础可用性
- **前置条件**：已完成第 0 节第 1–4 步。
- **操作步骤**：
  1. 扩展详情页确认名称、版本显示 **4.2.0**，无「错误」红色提示。
  2. 点击工具栏图标打开 popup，确认页面正常渲染、无空白。
  3. 打开「脚本库」，确认列表能加载（空列表显示「暂无脚本」）。
- **预期结果**：扩展加载无报错；popup 正常；版本显示 4.2.0；列表可加载。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 1.2 未开启「用户脚本」权限时的降级
- **前置条件**：扩展详情页**关闭**「允许用户脚本」开关；已安装至少 1 个启用脚本且匹配当前站点。
- **操作步骤**：
  1. 刷新目标页面。
  2. 观察 Service Worker 控制台与页面控制台。
  3. 打开 popup 与设置页，观察是否有权限提示。
- **预期结果**：
  - 扩展回退到 `chrome.scripting.executeScript`（MAIN world）注入，脚本**尽量**仍能运行；Service Worker 控制台会出现 `chrome.userScripts unavailable; using executeScript fallback injection (phase: ...)`（3.6.2 起，`complete` / `spa` 阶段打印），注册抛错时另有 `falling back to executeScript` 警告。
  - 严格 CSP 站点上回退注入会被拦截，页面控制台出现 `Executing inline script violates ... Content Security Policy`，并可能伴随 `Injection failed (may be blocked by page CSP; enable User Scripts permission ...)`。
  - popup 顶部出现醒目的「用户脚本权限」提示条（主按钮「去开启」+ 路径说明 + 「重新检测」兜底）；设置页「扩展与调试」区块复用同一套按钮与文案（进入设置页时顶部提示条隐藏，避免重复）；说明中明确浏览器没有用代码直接打开该开关的 API，只能引导手动开启。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 1.3 开启权限后的原生注入
- **前置条件**：重新打开「允许用户脚本」开关。
- **操作步骤**：刷新同一页面，观察脚本是否执行；在 `chrome://extensions` 的 Service Worker 控制台执行 `chrome.userScripts.getScripts()`（需在扩展上下文）。
- **预期结果**：脚本正常执行；`getScripts()` 能列出已注册脚本（id 与本地脚本 id 对应）；重新打开 popup 时顶部权限提示条不再出现。

### 1.4 权限提示条、去开启与自动复检（4.2.0）
- **前置条件**：关闭「允许用户脚本」开关，打开 popup。
- **操作步骤**：
  1. 确认 popup 顶部出现提示条，检查主按钮「去开启」、路径说明「扩展详情页 → 找到「允许用户脚本」→ 打开它。」与「重新检测」按钮，并确认说明写明浏览器没有代码开启该开关的 API。
  2. 点击「去开启」，观察是否直达 `edge://extensions/?id=<当前扩展 ID>`；在拒绝打开特权页的环境（或临时把 `chrome.tabs.create` 改为抛错/返回 `undefined`）再点一次，确认自动复制链接并弹出「链接已复制，粘贴到地址栏打开」。
  3. 权限仍关闭时点「重新检测」，确认提示条保持。
  4. 到扩展详情页打开「允许用户脚本」，回到 popup（切换焦点或从其他标签页返回，触发 `window` focus / `visibilitychange` 变可见）；也可直接点「重新检测」。
  5. 快速反复切换焦点，观察是否被节流（1 秒内不重复检测/刷屏）。
  6. 切换界面语言（EN/JA/ES），确认提示条与设置页「扩展与调试」区块文案同步翻译、无残留 key。
- **预期结果**：
  - 初始提示条可见，说明「兼容注入模式 / 严格 CSP 可能无法执行 / 浏览器没有代码开启 API / 直达并自动复检」，路径与按钮文案清晰。
  - 点「去开启」优先打开 `edge://extensions/?id=<扩展 ID>`；被拒绝时退化为复制链接并 toast「链接已复制，粘贴到地址栏打开」。
  - 权限开启后回到 popup 触发自动复检：提示条**立即消失**并 toast「已开启，脚本可以正常运行了」（无需重启扩展）；手动点「重新检测」同样即时消失并提示；焦点抖动在 1 秒节流窗口内不重复检测。
  - 设置页「扩展与调试」区块复用同一套按钮与文案（不出现两套说法），并保留「重新检测」入口；四语言无未翻译 key。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 2. 注入正确性

> 建议准备一个「探针脚本」，内容包含：`console.log`、`document.documentElement` 是否可用的时间点、向页面插入一个带 id 的标记元素。

### 2.1 启用 / 禁用
- **前置条件**：探针脚本匹配当前站点并处于启用状态。
- **操作步骤**：
  1. 刷新页面，确认脚本执行（控制台日志 + 页面标记）。
  2. 回到脚本库点击开关禁用该脚本。
  3. 再刷新页面（或在已打开页面等待一次 SPA 导航）。
- **预期结果**：启用时执行；禁用后不再执行；不需要重装扩展；图标角标数量随启用脚本数变化。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 2.2 document-start / document-end / document-idle 三种时机
- **前置条件**：准备 3 个脚本，除 `@run-at` 外内容一致，分别在日志中打印 `document.readyState`。
- **操作步骤**：逐个启用（或一次性启用 3 个，日志前缀区分），刷新页面，对比 `readyState` 与 DOM 可用性。
- **预期结果**：
  - `document-start`：`readyState` 为 `loading`，`document.body` 可能为 null。
  - `document-end`：`readyState` 为 `interactive` 或 `complete`，DOM 已可查询。
  - `document-idle`：`readyState` 为 `complete`。
  - 开启用户脚本权限时应由 `chrome.userScripts` 精确按 runAt 注入；回退注入时只有 `document-start` 会立即注入，其余在 `complete` 阶段补齐。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 2.3 SPA 前进 / 后退与重复注入
- **前置条件**：在 SPA 站点（如 `https://github.com` 的站内跳转）启用一个匹配该站的探针脚本，日志带 URL 与时间戳。
- **操作步骤**：
  1. 页面内点击进入另一个路由（不整页刷新）。
  2. 浏览器「后退」，再「前进」。
  3. 观察同一文档内该脚本的执行次数；整页刷新后再观察一次。
- **预期结果**：
  - **原生 `chrome.userScripts` 生效时**：SPA 路由变化**不做**内联回退重注入（避免严格 CSP 站点报错与重复执行），整页导航由原生 API 负责；Service Worker 控制台输出 `chrome.userScripts is active; skipping inline fallback re-injection for SPA navigation`。
  - **回退注入路径**（权限未开启或原生不可用）：同一文档内按**脚本 id 去重**，不再按 `脚本 id + URL`；当前文档中已注入过的脚本在 SPA 路由变化/后退/前进后**不会**再次执行，只有新匹配且尚未注入的脚本会执行一次；整页刷新或新文档会重置去重集合，脚本重新注入。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 2.4 严格 CSP 站点
- **前置条件**：开启「允许用户脚本」；在 `https://github.com` 启用匹配探针脚本。
- **操作步骤**：刷新页面，并在站内做一次 SPA 跳转，观察脚本日志与页面控制台 CSP 报错。
- **预期结果**：原生 userScripts 链路下脚本可正常执行，整页加载与 SPA 跳转**都不应**出现 CSP 拦截报错；若关闭权限走回退注入，则可能被 CSP 拦截并输出失败日志，同时 Service Worker 控制台出现 `chrome.userScripts unavailable; using executeScript fallback injection`（属于已知限制）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 2.5 @include / @exclude-match / @noframes
- **前置条件**：准备脚本 A：`@match *://*/*` + `@exclude-match *://example.com/*`；脚本 B：`@include https://example.com/*`；脚本 C：`@noframes`。
- **操作步骤**：
  1. 分别启用 A/B/C，打开 `https://example.com` 与另一个站点，观察执行情况。
  2. 脚本 C 在 `https://www.w3schools.com/tags/tryit.asp?filename=html_iframe` 上验证：顶层页执行、iframe 内不执行。
- **预期结果**：
  - A 在 example.com **不执行**，在其他站点执行（排除规则优先）。
  - B 只在 example.com 执行。
  - C 只在顶层窗口执行，iframe 内不执行（日志中 `window.top !== window` 时不运行）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 3. GM API

> 建议写一个综合测试脚本，每个能力输出一条带前缀的日志，避免逐条改代码。

### 3.1 存储 CRUD 与变更监听
- **前置条件**：脚本匹配当前站点且已启用。
- **操作步骤**：
  1. `GM_setValue('k', {a:1})` → `GM_getValue('k')` → `GM_listValues()` → `GM_deleteValue('k')`。
  2. `GM_addValueChangeListener('k', fn)` 后修改 `k`，观察 `fn(name, oldValue, newValue, remote)`。
  3. 同一站点打开两个标签页，在 A 页修改值，观察 B 页监听是否触发（`remote=true`）。
  4. `GM_removeValueChangeListener(id)` 后再修改，确认不再回调。
- **预期结果**：读写/删除/列举正确；同页面监听立即触发；同源跨标签页通过 `storage` 事件触发且 `remote=true`；移除后不再触发。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.2 addStyle / addElement
- **操作步骤**：`GM_addStyle('body{background:#f5f5f5 !important}')`；`GM_addElement('div', {id:'eg-test'}, 'hello')`。
- **预期结果**：样式生效且返回 `<style>` 元素；元素插入到 `head`/`documentElement` 且返回该元素，文本/子节点正确。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.3 notification
- **操作步骤**：在页面未授权通知时调用 `GM_notification({title:'t', text:'body'}, cb)`；授权后再调用一次。
- **预期结果**：未授权时会请求权限，拒绝/不可用时回调仍会被调用，控制台可能输出提示；授权后弹出系统通知，点击通知页面获得焦点。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.4 registerMenuCommand
- **操作步骤**：调用 `GM_registerMenuCommand('测试命令', () => console.log('clicked'))`，记录返回值；再调用 `GM_unregisterMenuCommand(id)`。
- **预期结果**：返回命令 id；控制台输出登记信息；**当前版本没有命令菜单 UI，命令无法被点击执行**（不要判为失败，见「已知限制」）；反注册不报错。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.5 openInTab / clipboard / download
- **操作步骤**：
  1. `GM_openInTab('https://example.com')`。
  2. `GM_setClipboard('edgegenius-test')`，粘贴到输入框。
  3. `GM_download({url:'https://example.com/favicon.ico', name:'eg.ico'})`，观察下载。
- **预期结果**：新标签打开；剪贴板内容正确（权限受限时控制台提示失败）；下载触发浏览器下载且文件名符合 `name`（跨域资源经后台代理拉取）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.6 getResourceText / getResourceURL
- **前置条件**：脚本声明 `@resource demo https://example.com/`（或任一可访问的文本资源）。
- **操作步骤**：`GM_getResourceText('demo')`、`GM_getResourceURL('demo')`；再请求一个不存在的资源名。
- **预期结果**：文本资源返回内容；URL 返回 `data:` URL 可直接用于 `img.src`；未知资源名返回空/`undefined` 并在控制台告警。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.7 unsafeWindow 与 GM.* Promise 版
- **操作步骤**：
  1. 在页面控制台定义 `window.__pageGlobal = 1`，脚本中比较 `unsafeWindow === window` 并读取 `unsafeWindow.__pageGlobal`。
  2. 依次调用 `GM.getValue / GM.setValue / GM.deleteValue / GM.listValues / GM.addStyle / GM.addElement / GM.openInTab / GM.setClipboard / GM.notification / GM.getResourceText / GM.getResourceUrl / GM.download / GM.xmlHttpRequest`。
- **预期结果**：`unsafeWindow === window` 为 true，但读不到页面主世界的 `__pageGlobal`（脚本运行在隔离上下文，这是设计现状）；`GM.*` 均返回 Promise 且可 `await`，`GM.xmlHttpRequest` 返回带 `abort()` 的对象。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.8 GM_info
- **操作步骤**：打印 `GM_info`。
- **预期结果**：`scriptHandler === 'EdgeGenius'`，`version === '4.2.0'`，`script.name/matches/grant/run-at` 与脚本元数据一致。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 3.9 GM 通道（原生 runtime 直连 vs 回退）与日志开关
- **前置条件**：准备调用 `GM_log('log-test')` 与一次 `GM_xmlhttpRequest` 的探针脚本；分别验证「允许用户脚本」开启与关闭两种状态。
- **操作步骤**：
  1. 开启「允许用户脚本」，刷新页面；在 Service Worker 控制台观察是否配置 `chrome.userScripts.configureWorld({ messaging: true })`；触发一次 GM 请求与 `GM_log`。
  2. 在扩展 Service Worker 控制台执行 `chrome.storage.local.set({ script_logs_enabled: true })`，再次触发 `GM_log`，检查 `chrome.storage.local` 中的脚本日志；再执行 `chrome.storage.local.set({ script_logs_enabled: false })` 后重复一次。
  3. 关闭「允许用户脚本」，刷新页面，在页面控制台检查是否有 `postMessage` 通信与内联注入；再次触发 GM 请求与 `GM_log`。
- **预期结果**：
  - **原生直连**：`configureWorld({ messaging: true })` 成功后包装层以 `transport: 'runtime'` 通过 `chrome.runtime.sendMessage` 直连 background（`onUserScriptMessage`），不经过页面 `postMessage`；脚本实例 token 只存在于 USER_SCRIPT world 包装代码中，页面读不到，请求 / abort / 日志消息均不携带 token，响应也不回显 nonce。
  - **回退限制**：原生不可用时回退到页面 `postMessage` + `executeScript(MAIN)` 注入，页面可以观察包装代码和消息（包括绑定 `scriptId:tabId`、10 分钟 TTL 的 tab token）；严格 CSP 站点可能拦截内联 `<script>`，建议开启「允许用户脚本」权限。
  - **日志开关**：`GM_log` 始终会输出到页面控制台；持久化到 storage 默认**关闭**，仅当 `storage.local` 的 `script_logs_enabled === true` 时才写入（修改该 key 后缓存自动失效）；日志同样需要有效 scriptId、nonce、脚本启用且匹配当前页面，message 上限 2000 字符，不合法消息被静默丢弃。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 4. GM_xmlhttpRequest

> 建议统一用 `https://httpbin.org` 作为目标（GET `/json`、慢响应 `/delay/10`）。

### 4.1 正常请求
- **操作步骤**：脚本中 `GM_xmlhttpRequest({method:'GET', url:'https://httpbin.org/json', onload: r => console.log(r.status, r.responseText)})`。
- **预期结果**：`onload` 被调用，`status=200`，`responseText` 为 JSON 文本，`responseHeaders` 有内容，`finalUrl` 为重定向后的地址。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.2 @connect 白名单与重定向逐跳校验
- **前置条件**：脚本声明 `@grant GM_xmlhttpRequest`。
- **操作步骤**：
  1. 先不声明 `@connect`，请求 `https://example.com`，确认可通。
  2. 改为 `@connect httpbin.org`，再次请求 `https://example.com`。
  3. 再请求 `https://httpbin.org/json`。
  4. 请求一个会 302 跳转的地址（如 `https://httpbin.org/redirect-to?url=https://example.com/`），分别测试 `@connect` 包含与不包含目标域名。
  5. 构造 301/302 的 POST 请求与 303 的非 GET/HEAD 请求，观察最终方法与请求头。
- **预期结果**：
  - 未声明 `@connect` 时放行所有 http/https（低版本行为）；声明后未列出的域名被拒绝，`status=0`、`statusText=Forbidden`、`error` 含 `Target domain is not allowed by @connect`；白名单内域名正常；同源请求始终允许，支持 `*`、`self`、`*.example.com`。
  - 重定向使用 `redirect: 'manual'` **逐跳校验** `Location` 与最终 URL：每一跳都只允许 `http(s)` 且必须通过 `@connect`；`opaque redirect`、缺失/非法 `Location`、非 http(s) 协议、越权域名、超过 5 跳一律拒绝。
  - 303（非 GET/HEAD）与 301/302 的 POST 会降级为 GET，并清理 body 相关请求头（Content-Type / Content-Length / Content-Encoding / Content-Language / Content-Location / Transfer-Encoding 等）；307/308 保留原方法与 body。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.3 页面伪造 postMessage 必须被拒
- **前置条件**：任意已启用脚本的页面，打开页面控制台。
- **操作步骤**：在页面控制台直接伪造消息：
  ```js
  window.postMessage({
    type: 'EG_GM_xhr_request',
    requestId: 'forged-1',
    nonce: 'x'.repeat(16),
    scriptId: 'whatever',
    token: 'forged-token',
    url: 'https://example.com'
  }, location.origin);
  window.addEventListener('message', e => {
    if (e.data && e.data.type === 'EG_GM_xhr_response') console.log('resp', e.data);
  });
  ```
- **预期结果**：不会真正发出请求；收到 `EG_GM_xhr_response`，`status=0`、`error` 为 `Invalid or expired script instance token` 或 `Missing script instance credentials`；后台控制台无外发请求记录。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.4 abort 真正断网
- **操作步骤**：请求 `https://httpbin.org/delay/10`，保存返回对象 `req`，1 秒后调用 `req.abort()`；同时打开 DevTools → Network 观察该请求。
- **预期结果**：Network 面板显示请求 `(canceled)`，`onabort` 被调用（若未提供则 `onerror`），后台返回 `Aborted`；页面不报未捕获异常。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.5 timeout
- **操作步骤**：请求 `https://httpbin.org/delay/10`，`timeout: 2000`。
- **预期结果**：约 2 秒后触发 `ontimeout`（无 `ontimeout` 时触发 `onerror`），错误信息含 `Request timeout after`；后台超时被限制在 1s–120s，未传时默认 60s。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.6 onprogress
- **操作步骤**：请求一个较大的资源（如 `https://httpbin.org/bytes/102400` 或大图），传入 `onprogress` 回调。
- **预期结果**：当前实现**不会派发进度事件**，`onprogress` 不会被调用；这是实现现状（见「已知限制」），记录即可，不要判为回归。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.7 responseType
- **操作步骤**：分别以 `responseType: 'json'`、`'arraybuffer'`、`'blob'`、`'text'` 请求 `https://httpbin.org/json`（二进制可换图片地址）。
- **预期结果**：`json` 返回已解析对象；`arraybuffer` 返回 `ArrayBuffer`；`blob` 返回 `Blob`；`text` 返回字符串；`response`/`responseText` 与类型匹配。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 4.8 请求大小限制（可选）
- **操作步骤**：请求超过 10MB 的响应；构造超过 5MB 的请求体。
- **预期结果**：响应超限返回 `Response too large`（status 0）；请求体超限被内容脚本拒绝，返回 `Request body too large`。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 5. @require / @resource 预取与内联执行

### 5.1 @require 预取并先于主脚本执行
- **前置条件**：脚本声明 `@require https://cdn.jsdelivr.net/npm/dayjs@1.11.10/dayjs.min.js`（或任一稳定 CDN 库），主脚本第一行使用该库的全局变量。
- **操作步骤**：保存脚本 → 刷新页面 → 观察日志。
- **预期结果**：库在主脚本前按声明顺序执行，主脚本可直接使用其全局变量；不需要页面额外请求脚本标签；重新加载页面时命中缓存（30 分钟内）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 5.2 @require 加载失败时的降级
- **操作步骤**：把 `@require` 改成一个 404 地址，保存并刷新。
- **预期结果**：该依赖被跳过，主脚本仍会执行（可能因缺少依赖报错，这是脚本自身问题）；不会导致扩展注入整体失败。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 5.3 @resource 文本与 URL
- **前置条件**：脚本声明 `@resource logo https://example.com/favicon.ico` 与一个文本资源。
- **操作步骤**：`GM_getResourceText` 读取文本资源；`GM_getResourceURL` 作为 `img.src` 插入页面。
- **预期结果**：文本内容正确；`data:` URL 图片可正常显示；未知资源名返回空并告警。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 6. 导入

### 6.1 导入 Tampermonkey 脚本并运行
- **前置条件**：准备一个从 Tampermonkey 导出的 `.user.js`（含 `@match`、`@grant GM_xmlhttpRequest`、`@connect` 更佳）。
- **操作步骤**：脚本库 →「导入」选择文件（或直接拖入）→ 打开匹配站点 → 刷新。
- **预期结果**：提示「成功导入 1 个脚本」；脚本出现在列表中，元数据（名称/版本/匹配/描述）解析正确；刷新后正常执行，GM_xmlhttpRequest 按 `@connect` 工作。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 6.2 只声明 @include 的脚本不再全站匹配
- **前置条件**：构造脚本：
  ```js
  // ==UserScript==
  // @name         Include Only
  // @namespace    https://www.acgline.org/
  // @version      0.1
  // @include      https://example.com/*
  // @grant        none
  // ==/UserScript==
  console.log('[include-only]', location.href);
  ```
- **操作步骤**：导入该脚本 → 查看列表中「匹配」一栏 → 分别在 `https://example.com` 和另一个站点刷新。
- **预期结果**：列表中不出现 `*://*/*`（匹配项为空或仅显示 include）；只在 example.com 执行，其他站点不执行且角标不计入。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 6.3 备份 JSON 导入（schema 校验 + 容量预检）
- **操作步骤**：
  1. 设置 →「备份」导出 JSON，删除一个脚本后再导入该 JSON。
  2. 手工构造一个混合 JSON（可包含合法条目、缺少 `match`/`enabled` 的条目、`code` 缺失/为数字、`match` 非数组、`enabled` 非布尔等非法条目）后导入。
  3. 构造一个有效条目数量使「现有脚本数 + 导入后总数」超过上限（或字节估算超过存储配额）的备份后导入。
- **预期结果**：
  - 正常备份可恢复脚本，元数据/字段按备份还原；同 id 条目更新已有脚本，历史按 30 条 + 2MB 预算裁剪，新脚本历史为空。
  - 逐项校验 `name` / `match` / `code` / `enabled` 的类型与必填：缺失字段补默认值（`name` 取元数据名，`match` 取元数据规则或 `*://*/*`，`enabled` 默认 `true`）；`code` 缺失/非法或字段类型错误视为非法条目**跳过**，控制台输出 `[ScriptService] Skipped N invalid backup entries`，成功计数只统计有效条目。
  - 写入前按合并后的脚本数与字节容量做**整体预检**：超限时整个导入失败、不写入任何条目（提示脚本数量过多或「存储空间不足，请删除部分脚本或历史记录后重试。」）；合法条目一次性原子写入。
  - 导入文件超过限制或内容非法时给出对应错误提示，不污染现有脚本。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 7. AI（DeepSeek / CUSTOM × 新建 / 改写）

> 进入方式：脚本库 →「新建」或打开已有脚本 → 编辑区底部输入需求 →「生成」。
> 4.2.0 不包含 Google Gemini：设置页只有 DeepSeek 与自定义两个选项，默认 DeepSeek；默认 provider 必须配置 Key 才能生成。

### 7.1 DeepSeek × 新建
- **前置条件**：设置 → AI 模型选「DeepSeek」→ 填入有效 Key → 保存；不填错误 Key。
- **操作步骤**：新建脚本 → 输入需求（如「在当前网站右下角加一个返回顶部按钮」）→ 生成。
- **预期结果**：底部浮条显示「AI 正在生成... (N 行)」并递增；编辑器实时出现代码；完成后状态为「生成完成」，代码含 `// ==UserScript==` 元数据；可正常保存。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.2 DeepSeek × 改写与 @version 语义
- **前置条件**：打开一个已有脚本，编辑器处于「增量更新」模式。
- **操作步骤**：
  1. 输入改写需求（如「增加一个开关按钮并持久化状态」）→ 生成。
  2. 不修改代码直接再次点击保存；再修改正文后保存一次。
- **预期结果**：返回完整脚本而非片段；原有功能与元数据保留；AI 改写按 semver 规则递增 `@version`（补丁/次要/主要规则生效），生成后出现「应用并保存 / 撤销 / 对比」入口。
- **版本与历史**：`@version` 只在正文相对上次保存**实际变化**时递增；未改动的重复保存不升版本、不追加历史记录（仅忽略首尾空白/围栏差异时也不算变化）；正文变化后保存才归档旧版本并刷新历史。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.3 CUSTOM × 新建 / 改写（仅 https，本机例外）
- **前置条件**：设置 →「自定义」→ 填 API 地址（仅 `https://`；`http://localhost`、`http://127.0.0.1`、`http://[::1]`、`http://*.localhost` 例外允许）、Key、模型名 → 保存。
- **操作步骤**：分别执行一次新建与改写；另准备本地 mock（如 `http://localhost:8787/partial`）验证本机例外。
- **预期结果**：请求发往填写的端点（DevTools Network 可见，Authorization 为 Bearer Key）；模型名为填写值（留空时默认 `gpt-3.5-turbo`）；新建/改写均流式出码；本地 `http://localhost:*` 可正常使用。
- **保存校验**：API 地址为非本机 `http://` 时，设置页保存会提示「自定义 API 地址必须使用 https（仅 localhost 允许 http）。」且不写入配置；请求层同样会拒绝。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.4 CUSTOM 配置异常
- **操作步骤**：把 API 地址清空、改成 `ftp://...` 或非本机 `http://example.com`；再把 Key 改成少于 10 位或清空 URL。
- **预期结果**：不发出请求；提示会映射为本地化文案（`MISSING_API_KEY` →「缺少 API Key」；`Custom API URL must be http or https` → 自定义 API 地址必须使用 http 或 https；非本机 `http://` → 自定义 API 地址必须使用 https（仅 localhost 允许 http））；界面不白屏、可继续操作。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.5 旧 GOOGLE 数据迁移
- **前置条件**：把 provider 存成旧值 GOOGLE（或在 storage.local 手动写入 `ai_provider: "GOOGLE"`），再升级到 4.2.0。
- **操作步骤**：打开设置页 → 观察 AI 模型选择与提示；随后不做任何配置，直接新建脚本生成一次。
- **预期结果**：设置页自动选中 DeepSeek，并出现「Gemini 支持已移除，已切换为 DeepSeek，请配置 Key」的提示；未配置 Key 时生成提示缺少 API Key，不出现无法处理的异常或白屏；填写 Key 后可正常生成。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.6 取消、离开编辑器与重连
- **操作步骤**：
  1. 生成过程中点击「停止」。
  2. 生成过程中切换到其他视图/设置，再返回该脚本编辑器；或关闭弹窗后重新打开编辑器。
- **预期结果**：状态变为「已取消 / 用户取消」，浮条消失；后台任务不再写入；随后立即再次生成可正常开始（不被上一次任务阻塞）。离开编辑器或卸载时释放已结束（完成/失败）的任务，进行中的任务保留；重新进入时若任务仍在进行会重连，若刚结束且生成代码与**恢复后的草稿**不同会进入审阅，相同则不会误报变更（以草稿而非初始保存版本为基线）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.7 超时与空闲断流
- **前置条件**：使用附录 A 的本地 mock，把 `/hang` 设为永不返回；自定义 provider 指向该 mock。
- **操作步骤**：发起生成后等待；再使用 `/partial`（或长时间无 chunk 的端点）验证空闲超时。
- **预期结果**：扩展侧任务超过约 150 秒无活动（`lastActivityAt` 在收到 chunk/进度时刷新）后判定「生成超时」，不无限停留在生成中；SSE 读取默认 30 秒无数据会判定空闲超时并中止；请求层 `withTimeout` 在 settle 后清理定时器并支持外部取消；web 版超时提示 `AI request timeout`（映射为「生成超时」）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 7.8 断流
- **前置条件**：使用附录 A 的 mock `/partial`（发送若干 SSE 事件后直接关闭连接）。
- **操作步骤**：发起生成，观察状态与已生成代码。
- **预期结果**：流结束后任务落到「生成完成」，保留已收到的部分代码；不会卡在生成中；取消/再次生成均正常；控制台无未捕获异常。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 8. UI 的 P0 项

### 8.1 草稿保护、放弃语义与返回编辑器
- **操作步骤**：
  1. 打开一个脚本，修改代码但**不保存**；直接关闭弹窗后重新打开编辑器（不点放弃）。
  2. 再修改代码但**不保存**，顶部点「设置」（或切换「脚本库」）→ 在确认框选择「放弃未保存的修改」→ 进入设置页后再点「返回编辑器」。
  3. 对新建脚本（无 id）重复步骤 1–2。
- **预期结果**：
  - 未明确放弃（如弹窗关闭重开）时，重新进入编辑器会从 sessionStorage 草稿恢复未保存代码，而不是上次保存版本。
  - 用户明确选择「放弃未保存的修改」后，草稿被清除；再次进入编辑器只显示上次保存版本/默认模板，不会恢复被放弃的内容（新建脚本同样适用）。
  - 离开前有确认框；Esc 关闭确认框不会丢弃草稿，焦点回到触发元素。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.2 默认模板安全扫描不误报
- **操作步骤**：脚本库 →「新建」→ 观察默认模板内容与编辑器的「安全检测」面板。
- **预期结果**：模板的 `@match` 为当前站点（如 `*://example.com/*`），`@grant none`，没有示例外部域名；安全检测显示「低风险」或「中风险」，**不是高风险**；「外部域名」为空（注释里的示例 URL 不再被统计）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.3 同步、重复开始拦截、中止与冲突 diff 预览
- **前置条件**：已用 GitHub Token 登录；有至少 1 个本地脚本；云端准备同名但内容不同的脚本用于冲突场景。
- **操作步骤**：
  1. 设置 →「开始同步」→ 等待结果 → 点「再次同步」→ 再点「关闭」。
  2. 同步进行中（检查/下载/导入/上传阶段）再次点击开始按钮或重复触发。
  3. 同步进行中点击弹窗「取消」/关闭按钮。
  4. 制造云端与本地同名脚本内容不同的冲突，触发同步后观察冲突面板，分别测试「用云端覆盖」「保留本地」「取消同步」。
  5. 本地保留多条同名但内容不同的脚本时再同步一次。
- **预期结果**：
  - 结果区显示「同步完成」、导入/上传/跳过统计与「再次同步 / 关闭」按钮；点「再次同步」重新跑一遍；点「关闭」复位到「开始同步」。
  - 同步进行中禁止重复开始（按钮禁用 + 运行时守卫）；关闭弹窗/取消会中止 `AbortController`，后续下载/导入/上传/缓存刷新每一步检查 `AbortSignal` 并停止，不再更新状态。
  - 冲突面板列出冲突脚本、本地/云端版本与 `+added -removed` 统计，并展示本地/云端逐行 diff 预览（`data-testid="sync-conflict-diff"`）；「用云端覆盖」覆盖对应本地脚本后继续，「保留本地」跳过同名导入并记录跳过，「取消同步」中止。
  - 单文件下载/导入/上传失败会收集到错误列表，不影响其余文件；同名多条本地脚本只要有一条与云端内容一致即视为已同步，不互相覆盖；覆盖模式按冲突对应的本地 id 精确更新目标脚本。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.4 查看进度能定位到对应脚本
- **前置条件**：准备 2 个以上脚本，在其中一个（非当前打开）上发起 AI 生成。
- **操作步骤**：生成中切到脚本库 → 点底部浮条的「查看」。
- **预期结果**：直接打开**正在生成的那个脚本**的编辑器（按 scriptId 定位），不是空白编辑器或别的脚本；浮条与编辑器进度一致。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.5 异常不白屏
- **前置条件**：先按第 0 节导出备份。
- **操作步骤**：
  1. 在 Service Worker 控制台执行：`chrome.storage.local.set({ user_scripts: { bad: 1 } })`。
  2. 关闭并重新打开 popup。
  3. 恢复数据（重新导入备份，或用 `chrome.storage.local.set({user_scripts: []})` 后导入）。
- **预期结果**：要么优雅降级为空列表/错误提示，要么显示「出错了 / 发生了意外错误，请重试。/ 重试」的 ErrorBoundary fallback；**不会整页空白**；点「重试」可恢复渲染；语言切换时 fallback 不因缺少 i18n context 再次崩溃。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.6 文案与多语言
- **操作步骤**：删除一个脚本、制造一次脚本加载失败、切换一次开关失败、触发一次导入失败；把界面语言依次切到 EN/JA/ES；查看历史记录时间戳与设置页 GitHub 文案。
- **预期结果**：删除提示为「已删除「脚本名」」而不是「删除 已保存」；加载失败显示「加载脚本失败：…」，开关失败显示「切换脚本状态失败：…」；服务层英文错误（如 `Failed to save script`、`Token is required`、`Invalid requirement`）映射为对应本地化提示而非直出英文/错误码；历史时间戳按当前语言 locale 格式化；设置页「个人访问令牌 / 创建 Token / 需要勾选 repo 和 user 权限 / 验证中... / 连接 GitHub」及编辑器 aria-label、列表开关 aria-label、Toast 关闭按钮均随语言切换，无未翻译 key 或残留中文（除产品名）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.7 设置页、历史配额与云徽标缓存
- **前置条件**：已准备 DeepSeek Key、自定义 provider 配置与 GitHub 账号；至少 1 个本地脚本。
- **操作步骤**：
  1. 打开设置页后立即观察保存按钮（凭据尚未加载完成）；加载完成后再保存。
  2. 只修改 DeepSeek Key 保存，再切到自定义只修改 URL/Key/Model 保存；模拟一次保存失败（如存储异常）。
  3. 在设置页登录 GitHub 后，从顶部菜单登出，观察设置页 PAT 输入框与同步状态。
  4. 连续保存同一脚本多次并构造超过 30 条 / 超过 2MB 的历史；再把 `user_scripts` 写入接近配额后保存一次。
  5. 在 GitHub 网页端新增/删除一个脚本文件，回到 popup 列表观察云徽标；再重新打开 popup 或触发一次同步观察。
- **预期结果**：
  - 凭据加载完成前保存按钮禁用，不会用空值覆盖已有配置；保存只写当前 provider 的凭据（DeepSeek 与自定义配置互不覆盖）；保存失败时状态复位、弹出「保存失败」提示并清理定时器；保存成功后显示「已保存」约 2 秒复位。
  - 登出（含顶部菜单）会清空 PAT 输入框、登录错误与同步状态；导入按钮 `accept=".js,.json"`。
  - 历史记录最多保留 30 条且总字节不超过 **2MB**（新版本优先，超预算裁剪）；未改内容的重复保存不追加历史。
  - 保存与备份导入前按 `user_scripts` 估算字节做配额预检：超限抛出 `storageQuotaExceeded`，编辑器提示「存储空间不足，请删除部分脚本或历史记录后重试。」且不写入；备份导入超限整体失败不落盘。
  - 列表云徽标只读本地缓存，不逐个请求 GitHub；popup 打开（已登录）、登录成功、同步完成/全量自动同步、删除云端脚本时会更新缓存；在 GitHub 网页端直接增删文件后需重新打开 popup 或手动触发一次同步刷新，列表不会实时轮询。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.8 可访问性（4.0.10）
- **操作步骤**：键盘操作确认框、登出弹层与 GitHub 用户下拉；检查页面按钮类型。
- **预期结果**：ConfirmDialog 初始聚焦确认按钮，Tab / Shift+Tab 在弹窗内焦点循环，Esc 关闭并恢复焦点；GitHub 下拉按钮有 `aria-expanded`/`aria-haspopup`，登出弹层具备 `role="dialog"`/`aria-modal`/标题描述关联，Esc 可关闭且不触发登出；所有按钮均显式 `type="button"`（不会在表单中误提交）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.9 扩展 ID 与快速打开扩展管理页（4.1.0，4.2.0 入口并入统一引导）
- **前置条件**：已完成第 0 节构建并以「加载已解压」方式加载 `dist/`；打开设置页。
- **操作步骤**：
  1. 在设置页找到「扩展与调试」区块，查看显示的扩展 ID，与扩展详情页（`edge://extensions` → 详情）中的 ID 核对；点击 ID 旁边的复制按钮，粘贴到记事本确认内容一致。
  2. 在「允许用户脚本」关闭状态下，点击区块内引导的「去开启」按钮，观察浏览器是否直接打开 `edge://extensions/?id=<扩展 ID>` 的扩展详情页。
  3. 模拟浏览器拒绝打开特权页：在设置页控制台临时把 `chrome.tabs.create` 替换为抛错或返回 `undefined` 的实现，再点击「去开启」；随后把剪贴板内容粘贴到地址栏访问。
  4. 阅读区块说明，确认点明「加载已解压」安装的扩展 ID 由 dist 目录绝对路径决定；权限引导文案与顶部提示条一致。
  5. 把界面语言依次切到 EN/JA/ES，检查区块标题、ID 标签、复制按钮、去开启/重新检测按钮、说明文字与两种 toast；用键盘 Tab 检查按钮可聚焦，并在 DevTools 中确认按钮为 `type="button"` 且带 `aria-label`。
- **预期结果**：
  - 显示的扩展 ID 与扩展详情页一致（`chrome.runtime.id`）；点击复制按钮后剪贴板为该 ID，并弹出「扩展 ID 已复制」提示。
  - 浏览器允许打开特权页时直接进入扩展详情页，不弹退化提示；浏览器拒绝（`chrome.tabs.create` 抛错或返回 `undefined`）时自动复制 `edge://extensions/?id=<扩展 ID>`，并弹出「链接已复制，粘贴到地址栏打开」提示，粘贴到地址栏可打开对应详情页。
  - 说明文字包含「加载已解压」ID 由 dist 路径决定；权限引导与顶部提示条使用同一套文案（无两套说法）；四语言文案完整、无残留 key；按钮均为 `type="button"` 且有 `aria-label`；在无扩展 ID 的非扩展环境显示「不可用」并禁用按钮。
  - `manifest.json` **未新增 `key` 字段**、未新增权限；原有脚本数据仍挂在当前扩展 ID 下。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

### 8.10 允许用户脚本引导与自动复检（4.2.0）
- **前置条件**：已完成第 0 节构建并加载 `dist/`；「允许用户脚本」处于关闭状态。
- **操作步骤**：
  1. 打开 popup，检查顶部权限提示条：确认有「去开启」主按钮、下方路径「扩展详情页 → 找到「允许用户脚本」→ 打开它。」与「重新检测」兜底按钮；阅读说明确认写明浏览器没有代码开启该开关的 API（只有直达 + 自动复检，没有假的「一键开启」）。
  2. 点击「去开启」直达扩展详情页（或在拒绝环境观察退化为复制链接 + toast「链接已复制，粘贴到地址栏打开」）。
  3. 在扩展详情页打开「允许用户脚本」后，回到仍处于打开状态的 popup/设置页，切换窗口焦点或从其他标签页切回（触发 `window` focus 或 `visibilitychange` 变可见），不点任何按钮，观察提示条与 toast。
  4. 再次关闭开关，在 1 秒内连续切换焦点多次，观察检测是否被节流；再手动点击「重新检测」确认仍可兜底。
  5. 进入设置页，确认顶部提示条隐藏、「扩展与调试」区块内使用同一套「去开启 / 重新检测 / 路径」文案；开启权限后返回设置页确认引导消失。
- **预期结果**：
  - 权限提示条为可操作引导：主按钮「去开启」调用 `openExtensionManagementPage` 直达 `edge://extensions/?id=<当前扩展 ID>`，打不开时自动复制链接并提示粘贴；「重新检测」保留；按钮 `type="button"` 且带可访问性属性。
  - popup 获得焦点或页面重新可见时自动复检一次；检测到 `chrome.userScripts` 已可用后提示条立即隐藏，并 toast「已开启，脚本可以正常运行了」；1 秒节流窗口内的重复 focus/visibility 事件不重复检测、不刷屏。
  - 设置页「扩展与调试」区块与顶部提示条复用同一套按钮与文案，不出现两套说法，并保留「重新检测」入口。
  - 未改动 `manifest.json` 权限、未新增 `key`、未改动注入与鉴权逻辑。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 9. 版本确认

### 9.1 构建产物版本
- **操作步骤**：查看 `dist/manifest.json`；打开扩展详情页；在页面控制台读取 `GM_info.version`（用 3.8 的探针脚本）。
- **预期结果**：`dist/manifest.json`、扩展详情页、`GM_info.version` 均为 **4.2.0**；`package.json`、根 `manifest.json`、`config/appConfig.ts`、`package-lock.json` 的版本一致（4.2.0）。
- **实际结果**：☐ 通过　☐ 失败　备注：____________________

---

## 已知限制（验证时不要误判为缺陷）

以下为当前版本的既定行为，来自 README「已知差异」与实现现状：

1. **`GM_addValueChangeListener` 仅同源生效**：跨域同步未实现，数据仍是按 origin 隔离的 `localStorage`；跨站点不会同步变更。
2. **`@grant` 只对 `GM_xmlhttpRequest` 生效**：其余 GM API 始终注入，没有 Tampermonkey `@grant none` 时隐藏 API 的行为；但 `GM_xmlhttpRequest` 必须声明 `@grant` 且通过 token/nonce/匹配/`@connect` 校验才会真正发出。
3. **`GM_registerMenuCommand` 没有菜单 UI**：只登记命令并打印日志，无法从界面点击执行。
4. **部分 Tampermonkey 能力未实现**：`GM_cookie`、`@sandbox` 不支持；`@run-at context-menu` 无对应时机，按 `document-idle` 处理。
5. **`executeScript` 回退注入隔离性弱且受页面 CSP 限制**：未开启「用户脚本」权限或原生注册失败时，脚本走页面 MAIN world 并通过内联 `<script>` 执行，隔离性弱于 `chrome.userScripts`，严格 CSP 站点（如 github.com）会被 CSP 拦截并报 `Executing inline script violates ... Content Security Policy`；建议在扩展详情页启用「用户脚本」。
6. **未声明 `@match` / `@include` 的脚本仍按全站运行**（`*://*/*`，沿用旧版本行为）；只声明 `@include` 的脚本已按 6.2 收窄，不要混淆这两种情况。
7. **`GM_xmlhttpRequest` 不派发 `onprogress`**：当前只支持 onload/onerror/ontimeout/onabort 与 `responseType`，进度事件不会触发（4.6）。
8. **`unsafeWindow` 指向隔离上下文的 `window`**：脚本读不到页面主世界自定义的全局变量，与 Tampermonkey 的语义不同。
9. **Gemini 已移除**：4.2.0 不提供服务端 Gemini 代理；旧 GOOGLE provider 会回退为 DeepSeek 并要求配置 Key，属于预期迁移行为，不是缺陷。
10. **SPA 注入策略**：原生 `chrome.userScripts` 生效时，SPA 路由变化不再做内联回退重注入（4.0.10 行为：整页导航由原生 API 负责，SW 控制台会打印跳过原因）；原生不可用时的回退路径在**同一文档内按脚本 id 去重**：已注入过的脚本在 SPA 路由变化后不重复执行，只有新匹配且尚未注入的脚本执行一次，整页刷新会重置去重集合；该回退路径在严格 CSP 站点仍可能被拦截。
11. **GM 日志持久化默认关闭**：`GM_log` 始终输出到页面控制台，但写入 storage 的脚本日志默认关闭；需要时手动设置 `chrome.storage.local.set({ script_logs_enabled: true })`，否则不会在 storage 中看到日志记录（3.9）。
12. **列表云徽标依赖缓存**：列表只读 `github_cloud_files_cache`，不逐个请求 GitHub；外部在 GitHub 网页端直接增删文件不会实时反映，需重新打开 popup 或触发一次同步刷新（8.7）。
13. **历史记录有 2MB 预算**：每个脚本历史最多 30 条且总字节不超过 2MB，超出预算的旧版本会被裁剪；重复保存未改内容不追加历史（7.2 / 8.7）。
14. **自定义 provider 默认仅 https**：仅 `localhost`、`127.0.0.1`、`::1`、`*.localhost` 允许 http，其余 http 地址在设置页保存与请求层都会被拒绝（7.3 / 7.4）。
15. **备份导入会跳过非法条目并整体预检**：非法条目不会写入也不计入成功数；超数量/超配额时整个导入失败、不落盘（6.3）。

---

## 附录 A：本地 AI mock（用于超时 / 断流用例）

> 仅用于人工验证，不属于仓库代码，无需提交。

```js
// mock-ai.mjs —— node mock-ai.mjs 后监听 http://localhost:8787
import http from 'node:http';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Content-Type': 'text/event-stream'
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors).end();
    return;
  }
  if (req.url === '/hang') {
    // 永不返回：验证超时
    return;
  }
  if (req.url === '/partial') {
    res.writeHead(200, cors);
    const chunk = (n) => `data: ${JSON.stringify({ choices: [{ delta: { content: n } }] })}\n\n`;
    res.write(chunk('// ==UserScript==\n'));
    res.write(chunk('// @name Mock\n'));
    setTimeout(() => res.destroy(), 300); // 直接断流，不发 [DONE]
    return;
  }
  res.writeHead(200, cors);
  const full = `// ==UserScript==\n// @name Mock\n// @namespace https://www.acgline.org/\n// @version 0.1\n// @match *://*/*\n// @grant none\n// ==/UserScript==\nconsole.log('mock');\n`;
  for (const line of full.split('\n')) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: line + '\n' } }] })}\n\n`);
  }
  res.write('data: [DONE]\n\n');
  res.end();
}).listen(8787, () => console.log('mock ai on :8787'));
```

自定义 provider 配置：API 地址 `http://localhost:8787/partial`（或 `/hang`；本机 `http://localhost` 属于允许例外，非本机必须使用 https）、Key 任意 ≥10 位、模型名任意。

---

## 附录 B：结果汇总

| 章节 | 通过 | 失败 | 备注 |
|------|------|------|------|
| 1 安装与权限 |  |  |  |
| 2 注入正确性 |  |  |  |
| 3 GM API |  |  |  |
| 4 GM_xmlhttpRequest |  |  |  |
| 5 @require / @resource |  |  |  |
| 6 导入 |  |  |  |
| 7 AI |  |  |  |
| 8 UI P0 |  |  |  |
| 9 版本 |  |  |  |

- 验证人：____________　日期：____________　浏览器/版本：____________
- 结论：☐ 可发布　☐ 有阻塞问题（附清单）
