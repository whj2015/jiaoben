# EdgeGenius v3.5.0 UI/UX 审查报告与优化方案

审查对象：`jiaoben`（main），扩展弹出页 UI 层
审查范围：`App.tsx`（741 行）、`components/*`（ScriptEditor 1357 / ScriptList 326 / Toast 239 / GitHubSync 186 / GitHubUserStatus 153 / Header 72 / ErrorBoundary 122）、`utils/i18n.tsx`（904 行）、`index.css`、`tailwind.config.js`、`manifest.json`，以及被 UI 直接消费的 `services/backgroundAI.ts`、`services/scriptImport.ts`、`utils/scriptSecurity.ts`、`utils/metadata.ts`。
方法：逐文件读码 + 关键逻辑实跑核对（安全扫描对默认模板的实际判定用 `npx tsx` 执行验证）+ 对比度计算 + i18n key 使用率静态统计。
说明：本轮只做审查与方案，不改界面代码、不升版本号。所有"问题"均给出文件与行号；`dist` 真机行为未验证的部分单独标注。

---

## 一、结论摘要

1. **整体骨架是清楚的**：三视图（LIST / EDITOR / SETTINGS）+ 统一 lucide 图标 + 四语言 190 个 key 全量对齐，Toast/Confirm/Diff/安全面板等基础件都已存在，不是需要推倒重来的界面。
2. **最痛的不是"丑"，而是三条链路的信任与成本**：编辑中切走会丢代码；新脚本必定被安全扫描判"高风险"；同步完成后无法再次同步。这三件事都在主路径上，且修复成本很小。
3. **编辑器只做到了"能改文本"**：11px 等宽 textarea、无高亮/查找/全屏、换行时行号消失、受控 textarea 破坏原生撤销，在 400×600 的弹窗里写脚本体验明显低于 Tampermonkey/ScriptCat 一类竞品。
4. **AI 是卖点但交互是"黑盒"**：生成过程每 400ms 直接覆盖编辑器正文，用户不能读也不能改；"新建/增量"模式是一个 10px 隐形文字按钮；生成结束时代码其实已经落进编辑器，"应用"只是保存，心智模型错位。
5. **视觉一致性靠约定而非系统**：10px 文字出现 31 次、图标用了 14 种尺寸、红/玫红与绿/翠绿混用、主按钮在 indigo-600 与 slate-900 间摇摆；`slate-400` 正文对比度 2.56:1，`slate-300` 行号 1.48:1，均不达 WCAG AA。
6. **可访问性近乎空白**：全项目 0 处 `focus-visible`、0 处 `aria-current/aria-expanded/aria-live/role="dialog"/role="progressbar"`；三视图导航是纯图标 + title；确认框无 Esc、无焦点管理。
7. **文案问题集中在"跨层泄漏"**：UI 层有硬编码中英文，service 层（同步进度、安全描述、导入校验错误）也直接产出中文，四语言实际只覆盖了约七成界面。
8. **空/错/加载态有形态但语义不对**：加载失败提示"导入失败："，删除成功提示"删除 已保存"，加载态阻塞在 N 次 GitHub API 之后，离线时云端角标静默失效。

---

## 二、现状基线

| 项 | 现状 | 影响 |
|---|---|---|
| 容器 | `index.css:5-14` 固定 `400×600`，`overflow:hidden` | 无法加宽；代码区实际约 400px 高，写脚本很挤 |
| 视图 | `ViewState` 单一枚举，非路由/无历史栈（`App.tsx:533`） | 没有"返回上一视图"，设置页无法回到编辑器 |
| 视图切换 | `App.tsx:555` 直接 `setView`，无脏检查 | 切页即丢未保存代码 |
| 编辑器 | 原生 `<textarea>` + 手工行号（`ScriptEditor.tsx:1112-1137`） | 无高亮/折叠/查找/多光标/撤销栈 |
| 字号 | `text-[10px]` ×31、`text-[11px]` ×11 | 10px 中文在 1x 屏不可读 |
| 图标 | 10/11/12/13/14/15/16/18/20/24/28/32/40 共 14 种 | 视觉节奏散乱 |
| 颜色 | indigo 主色 + 红(red/rose 混用) + 绿(green/emerald 混用) + slate-900 主按钮 | 语义不稳定 |
| i18n | 190 key ×4 语言，齐全；但约 60 key 未被使用 | 结构与文案脱节，维护误判 |
| 测试 | `tests/` 下无任何 UI 行为测试（`componentSecurity` 只测 `escapeHtml`） | 交互回归无护栏 |

---

## 三、信息架构与导航

### 3.1 现状

```
Header(56px)：[EG logo][EdgeGenius]        [脚本▣][新建▣][设置▣]  [GitHub 头像▾]
                                                        ↑ 三个纯图标，仅 title 提示
LIST：标题"已安装脚本" + 搜索框 + [导入][备份]
      卡片：名称 vX [云端] + 描述 + 开关 + 域名 chips + [编辑][删除]
EDITOR：返回 + 标题 + 未保存 + 域名 + [安全][复制][换行][导出][历史][保存]
        状态栏：缺头部提示 / 匹配数 / 行数 / 大小
        代码区
        （可选）AI 审核条 + AI 输入坞
SETTINGS：AI 模型卡 → GitHub 卡 → 数据管理 → 语言 → 开发者模式警示（单列长滚动）
```

### 3.2 具体问题

| # | 问题 | 位置 | 原因与影响 | 改法 |
|---|---|---|---|---|
| IA-1 | "新建"是一个视图状态而不是动作；编辑已有脚本时再点它会 `setEditingScript(null)` 并把编辑器重置为模板，未保存代码无提示丢失 | `App.tsx:555`、`Header.tsx:40-50`、`ScriptEditor.tsx:511-558` | 导航与控制耦合，且"编辑中→新建"是最容易误触的相邻按钮 | 导航只保留「脚本 / 设置」；新建改为列表页主按钮；`setEditingScript` 前走统一脏检查 |
| IA-2 | 列表卡片主体不可点击，进入编辑只能点 hover 才出现的 14px 铅笔图标 | `ScriptList.tsx:260-318`（卡片无 onClick，编辑按钮在 302-308） | 违背桌面列表惯用交互；`sm:opacity-0` 在 400px 下永不生效，悬停显隐逻辑实际没起作用 | 整卡点击进入编辑；操作区常驻或 hover 增强；键盘 Enter 打开 |
| IA-3 | 设置页承载 5 类信息（模型/凭据/GitHub/数据/语言）无分组、无锚点，全部单列长滚动 | `App.tsx:239-528` | 400×600 里要滚 3 屏才能到语言；模型与同步高频项被低频项稀释 | 顶部三个分段「模型 / 同步 / 通用」，或折叠面板，默认只展开模型 |
| IA-4 | GitHub 有两个入口（设置页 Token 表单 + 头部头像菜单），退出登录也有两处（头像菜单确认框、设置页直接登出无确认） | `Header.tsx:64-66`、`GitHubUserStatus.tsx:87-114`、`App.tsx:377-382` | 同名操作两套交互、两套确认策略 | 登录/退出只留头像菜单；设置页只做"已连接状态 + 同步"，去掉重复登出 |
| IA-5 | 从编辑器点「去设置」后无法回到编辑器（视图被替换，编辑器卸载） | `App.tsx:707`、`ScriptEditor.tsx:1270-1278` | 因缺少 API Key 去配置是高频路径，回来后代码和 prompt 全丢 | 视图栈或"来源视图"字段：设置页返回时回到原编辑器并保留草稿 |
| IA-6 | AI 生成中全局浮条固定在底部，仅非编辑器视图可见；点「查看」进入的是空白编辑器（编辑已有脚本时不会重新挂接任务） | `App.tsx:108-155, 725`、`App.tsx:687-689`、`ScriptEditor.tsx:528-531` | `belongsHere` 要求 `scriptId === initialScript?.id`，而此处传入 `null`，已有脚本的生成任务被判定"不属于这里" | 「查看」必须携带 `scriptId` 打开对应脚本；浮条增加「停止」，并避开列表底部操作区 |
| IA-7 | 开发者模式提示只是设置页最底部一条 10px 琥珀字；脚本是否真正注入、当前页是否命中匹配规则，界面从不告知 | `App.tsx:524-527`、`ScriptEditor.tsx:1026-1049` | 用户写完脚本却"没效果"，没有任何可诊断信息；背景已有 `SCRIPT_LOG` 与 `tabScriptCounts` 能力却未暴露 | 列表顶部按 `chrome.userScripts` 可用性给可操作横幅；编辑器状态栏显示"当前页命中 N 条规则 / 未命中"；保存后给"刷新页面生效 [刷新]" |
| IA-8 | 设置页的 AI 配置需要手动点"保存"，语言却是即时生效；无"测试连接" | `App.tsx:197-206, 511-520` | 保存语义不一致，用户改完供应商直接离开会丢配置；错误要等到生成时才暴露 | 关键配置统一自动保存 + 顶部"已保存"；加"测试连接"按钮，失败就地提示 |

### 3.3 目标 IA（建议）

```
Header（56px）：[EG] EdgeGenius            [GitHub 头像▾]  [⚙]
──────────────────────────────────────────────────────────────
LIST（首页）
  搜索 [筛选: 全部/启用/云端/当前站点]        [＋ 新建脚本]
  运行环境横幅（仅异常时出现：需开启用户脚本权限 / 注入失败 N 个）
  卡片：名称 vX · 开关 · 描述
        域名 chips · 最近更新 · 云状态(本地新/云端新/一致) · 运行状态
        （整卡点击进入编辑；hover 出现 复制 / 删除）
EDITOR（整页，可"在标签页中打开"）
  [←] 名称 · 未保存 · 生效域名        [安全][历史][全屏][保存并返回]
  代码区（或只读 AI 预览区）
  状态栏：行/字节 · 当前页命中 · 刷新生效
  底部 AI：模式 segmented ｜ 预设 chips ｜ 输入 ｜ 生成/停止
SETTINGS
  [模型] [同步] [通用]  ← 分段切换，不再整页滚动
```

---

## 四、关键流程的交互成本

### 4.1 新建 / 编辑脚本

现状路径（新建）：点头部第 2 个图标 → 编辑器（模板已含全站 `@match` 与 `GM_xmlhttpRequest`）→ 点保存 → **首次保存必弹安全警告确认** → 回到列表（整表重新加载 + 逐脚本云检查）。
现状路径（编辑）：hover 卡片 → 点铅笔 → 改文本 → 保存（**自动跳回列表**）或 Ctrl+S（同样跳回）。

| # | 问题 | 位置 | 原因/影响 | 改法 |
|---|---|---|---|---|
| FL-1 | 首次保存新脚本 100% 命中"高风险"确认框 | `utils/scriptSecurity.ts:8-22`、`ScriptEditor.tsx:663-671, 700-711` | `/Function\s*\(/i` 会命中模板自带的 `(function() {` IIFE，实测默认模板被判 `high`；正则也不剔除注释与字符串 | 改为 `new\s+Function`；先剥离注释/字符串再匹配；`(function(){})()` 明确不算危险。实跑验收：默认模板应为 `low/medium` 且不弹确认 |
| FL-2 | 安全面板把注释里的 URL 当"外部域名" | 同上 + `extractExternalDomains`（65-75） | 默认模板立刻显示 `www.acgline.org, api.example.com`，制造噪音、削弱真实告警 | 只在剥离注释后的代码里提取；`@namespace`/文档链接白名单 |
| FL-3 | 保存语义分裂：工具栏「保存」保存后离开；Ctrl+S 也离开；AI 条「应用并保存」保存后停留 | `ScriptEditor.tsx:684-711, 648-672, 743-749` | 同一个"保存"两种结果，用户无法预测 | 统一为"保存 + 停留 + 显示生效提示"；离开用返回键；或提供「保存并返回」显式按钮 |
| FL-4 | 保存后不告诉用户"需要刷新页面" | `ScriptEditor.tsx:695`、`App.tsx:705` | 脚本注入发生在 `tabs.onUpdated`（`background.ts:1071-1091`），保存不会重注入当前页 | 保存成功 toast 带「刷新页面」动作（`chrome.tabs.reload`） |
| FL-5 | 默认模板对全站生效并申请跨域请求权限 | `config/appConfig.ts:41-70` | 最宽权限默认值 + 新用户直接保存，安全与体验都不好 | 默认 `@match` 用当前标签页域名，`@grant none`，模板正文用 UI 语言 |
| FL-6 | 编辑器内不能启用/停用、复制脚本、删除脚本 | `ScriptEditor.tsx:953-1022` | 常用动作必须退回列表，多两次导航和大列表重载 | 工具栏加"启用"开关与"更多"菜单；删除走确认 |
| FL-7 | 无自动草稿；弹窗关闭即丢 | `ScriptEditor.tsx:274-275` 只有内存状态 | 弹窗是最易被误关的容器 | 输入 500ms 防抖写入 `chrome.storage.session`，重开恢复；`dirty` 时离开二次确认 |

### 4.2 AI 生成与改写

| # | 问题 | 位置 | 原因/影响 | 改法 |
|---|---|---|---|---|
| AI-1 | 生成过程每 400ms 把流式结果 `setCode` 进编辑器，用户无法阅读/编辑，自己刚敲的字会被覆盖 | `ScriptEditor.tsx:432-505`（441-443） | 用"编辑器正文"承载"模型草稿"，职责混淆 | 生成期把编辑器设为只读或半透明，结果落在独立的"预览/diff"面板；结束时一次性替换 |
| AI-2 | "新建 / 增量更新"模式是一个 10px 文字按钮，点了才切换，且决定是否覆盖现有脚本 | `ScriptEditor.tsx:1182-1192` | 高后果的分支用最低可见度的控件 | 改为 segmented control（两个等宽段），并在标签上写明"改写当前脚本 / 新建脚本" |
| AI-3 | 一旦 prompt 有内容，4 个预设 chips 直接消失 | `ScriptEditor.tsx:1194-1209` | 用户想换预设要先清空输入 | 预设改为输入框上方的可收起 chips，或在占位符里轮播 |
| AI-4 | 生成结束时代码已经写进编辑器，"应用并保存"其实只是保存；若用户在结束与应用之间改了代码，保存的是 `code` 而 diff 展示的是 `pendingReview.newCode` | `ScriptEditor.tsx:476-484, 648-650, 912-921` | 审核对象与提交对象不一致，diff 可能"骗人" | 明确"AI 建议"独立于"当前代码"；应用时直接用 `newCode` 并提示覆盖；或应用前重算 diff |
| AI-5 | 保存失败/AI 错误显示在底部 AI 输入区的一行 10px 截断文本里 | `ScriptEditor.tsx:1266-1289` | 保存按钮在顶部、错误在底部，视线跨度大且被截断 | 错误在工具栏下方通栏显示，可展开详情；保存类错误靠近保存按钮 |
| AI-6 | 无 Key/未配置时先生成再报错；错误后靠"去设置"跳走（并丢代码） | `ScriptEditor.tsx:584-610, 1270` | 失败成本高 | 进入编辑器时预检 provider 配置，未配置就在 AI 坞内联引导；跳设置用抽屉/弹层，不销毁编辑器 |
| AI-7 | 全局 Provider 1s 轮询 + 编辑器 400ms 轮询并存 | `App.tsx:71-99`、`ScriptEditor.tsx:432-505` | 双份 `chrome.storage`/消息读取 | 统一由 Provider 轮询，编辑器订阅 context |
| AI-8 | 全局浮条进度条是 `Math.random()` 假进度 | `App.tsx:111-125` | 假进度会误导"卡住了吗" | 只显示已用时 + 阶段文案；真实进度只能靠行数（背景已有） |

### 4.3 版本历史与差异审核

| # | 问题 | 位置 | 原因/影响 | 改法 |
|---|---|---|---|---|
| H-1 | 历史列表每条都显示同一个 `v0.1`，因为保存不会 bump `@version` | `services/scriptService.ts:42-84, 195-210`、`ScriptEditor.tsx:1332-1334` | 版本号没有信息量，只剩时间戳可区分 | 保存时自动递增 PATCH 版本，或列表改显示"第 N 版 + 相对时间 + 变更行数" |
| H-2 | 历史抽屉是覆盖在编辑器上的 256px 面板，点外部不关闭，可与全屏 diff 叠加 | `ScriptEditor.tsx:1298-1353`、`220-265` | 两层浮层、无 Esc、无焦点管理，容易迷路 | 统一为一个"历史与差异"全屏面板：左侧版本列表、右侧 diff，Esc 关闭 |
| H-3 | diff 方向为"历史 → 当前"，但操作按钮"恢复此版"会替换编辑器且不保存；恢复后状态仍是"未保存" | `ScriptEditor.tsx:900-910, 828-837` | 用户以为已恢复/已保存 | 恢复后明确提示"已载入编辑器，保存后生效"，或直接提供"恢复并保存" |
| H-4 | diff 无"跳到首个差异"、无并排视图、无语法高亮；"隐藏 N 行"点击后只能靠复选框切回 | `ScriptEditor.tsx:166-218` | 长脚本审核成本高 | 加首个差异定位与上/下一处差异；保留"仅差异/完整"双向切换 |
| H-5 | AI diff 与历史 diff 共用同一弹层，但前者带"保存"副作用 | `ScriptEditor.tsx:912-922` | 审核与提交混在一个模式里 | 拆为"AI 建议"模式（应用/放弃）与"历史对比"模式（恢复）两套措辞与配色 |

### 4.4 GitHub 同步

| # | 问题 | 位置 | 原因/影响 | 改法 |
|---|---|---|---|---|
| G-1 | 同步完成后卡片永久停留在结果态，没有"再次同步"；`closeSyncModal` 定义了却从未被调用 | `App.tsx:385-395, 683-685`，`SettingsView` 未解构 `onCloseSyncModal` | 第二次同步只能重开弹窗 | 结果态提供「完成」与「再次同步」；`syncProgress` 复位逻辑补上 |
| G-2 | 下载阶段按 `@name` 匹配本地脚本并静默覆盖代码 | `services/scriptImport.ts:56-70`、`App.tsx:632-637` | 双向同步变成"按名字后者覆盖"，用户看不到将被覆盖什么，有真实数据风险 | 同步前出"变更预览"（新增/覆盖/冲突），覆盖需确认；按稳定 id 而非 name 关联 |
| G-3 | 列表页为了显示"云端"角标，对每个脚本发一次 GitHub Contents 请求，且 loading 一直等到全部完成 | `ScriptList.tsx:44-74` | 脚本多时首屏被网络阻塞，离线时 `catch → false` 静默给出错误角标 | 云状态改为本地持久化的同步元数据（lastSyncedSha/updatedAt），按需刷新；列表先渲染本地数据 |
| G-4 | 每次开关/删除都 `loadScripts()` 全量重载 + 再跑一轮云检查 | `ScriptList.tsx:80-88, 108, 122` | 开关一个脚本导致整页闪烁与网络请求 | 局部更新 state；开关用乐观更新 + 失败回滚 |
| G-5 | 同步不可取消、无阶段耗时、错误只列字符串；"成功但有错误"仍用绿色对勾 | `GitHubSync.tsx:65-120`、`App.tsx:660-668` | 长任务不可控；状态语义矛盾 | 加取消；部分失败用琥珀色；错误项可点击定位到脚本 |
| G-6 | `importing` 阶段与 `gitHubRateLimit` 等文案已定义但无对应实现 | `types.ts:133-139`、`GitHubSync.tsx:162-163`、`utils/i18n.tsx` | 死分支/死文案，维护者会误判能力 | 要么实现，要么删除 |

### 4.5 导入 / 导出 / 删除

| # | 问题 | 位置 | 原因/影响 | 改法 |
|---|---|---|---|---|
| L-1 | 一次只能导入一个文件（`files[0]`），拖拽多文件也只处理第一个；列表接受 `.js,.json`，设置页只接受 `.json` | `ScriptList.tsx:144-172`、`App.tsx:227-236, 500` | 迁移十来个脚本需重复十次 | 支持多选/多文件拖拽、目录导入；统一 accept 列表 |
| L-2 | 删除确认不含脚本名，云端删除用复选框（默认不勾），且无撤销 | `ScriptList.tsx:90-132`、`Toast.tsx:129-139` | 误删风险；确认信息不足 | 标题带脚本名；删除后 toast 提供 5s「撤销」；云端删除用显式子选项 |
| L-3 | 删除成功文案是"删除 已保存" | `ScriptList.tsx:109, 124` | 文案拼接错误 | 新增 `deletedNamed`：已删除「{name}」 |
| L-4 | 加载脚本失败、开关失败、删除失败都复用 `importError` | `ScriptList.tsx:70, 86, 112, 156, 170` | 用户看到"导入失败"却是在加载列表 | 按场景拆 `loadError / toggleError / deleteError` |

---

## 五、编辑器使用体验

| # | 问题 | 位置 | 说明与改法 |
|---|---|---|---|
| E-1 | 无语法高亮、无括号匹配、无自动闭合、无 `Ctrl+/` 注释、无查找替换 | `ScriptEditor.tsx:1124-1136` | 手写 `onKeyDown` 只处理 Tab/Enter/Ctrl+S。建议评估引入 CodeMirror 6（体积可控、支持 MV3 CSP），或至少补查找与 `Ctrl+/` |
| E-2 | 受控 textarea + `setCode` 编程式改值，Tab/Enter 又 `preventDefault`，原生撤销栈容易被破坏 | `ScriptEditor.tsx:743-820` | 用户按 Ctrl+Z 可能丢失整段而非一步。建议接管撤销栈（记录快照）或换编辑器内核 |
| E-3 | 行号只在关闭换行时显示；换行后行号整列消失、布局跳动，且长行换行时行号本就无法对齐 | `ScriptEditor.tsx:1113-1123` | 行号应始终存在，或换行时明确切换为"逻辑行号" |
| E-4 | 代码字号固定 11px、行高 20px，无字号/缩进设置；1MB 上限写在 `maxLength`（字符数）而非字节 | `ScriptEditor.tsx:51, 1126, 1134` | 400px 宽下约 45 字符/行；中文注释更挤。建议 12–13px 默认 + 设置项；限制改字节校验 |
| E-5 | 无法"在标签页中打开"编辑器，弹窗宽度固定 400px | `manifest.json:13-16`、`index.css:8-9` | 长脚本编辑必须在小窗里滚动。建议 `chrome.tabs.create` 打开 `index.html#editor=<id>` 的全屏编辑页（同一套组件） |
| E-6 | 顶部工具栏 7 个图标按钮 + 保存，全部靠 `title` 解释；无分组分隔 | `ScriptEditor.tsx:953-1022` | 发现性差、误触高。建议分为「视图（换行/全屏）」/「信息（安全/历史）」/「操作（保存）」，并给关键项文字 |
| E-7 | 编辑器不显示启用状态与目标站点命中情况；`contextDomain` 只读展示，不能修改或清除 | `ScriptEditor.tsx:326-342, 943-949` | AI 上下文来源不透明。建议域名处可点击切换"当前页 / 清除 / 手动输入"，并标出是否命中所属脚本 `@match` |
| E-8 | 保存无"保存中"状态，只有 idle/saved 二态 | `ScriptEditor.tsx:283, 405-409` | 网络/存储慢时按钮无反馈。补 `saving` 态与禁用 |
| E-9 | 状态栏把"缺少元数据头"与"匹配数"放在同一行，文案 `插入元数据头` 是行内链接样式按钮 | `ScriptEditor.tsx:1026-1049` | 可发现性弱。缺头应升级为通栏提示条 + 一键插入 + 说明影响 |

---

## 六、视觉一致性与可访问性

### 6.1 量化现状

- 字号：`text-[10px]` 31 处、`text-[11px]` 11 处、其余 `text-xs/sm/xl` 混排，无统一 scale。
- 图标：14 种 `size` 值（10–40），同一层级（如工具栏）内 11/13/15 并存。
- 圆角：`rounded` / `rounded-md` / `rounded-lg` / `rounded-xl` 四种无规则。
- 主按钮：编辑器 `bg-indigo-600`，设置页 `bg-slate-900`（保存 Key、连接 GitHub），同步按钮又用 indigo 渐变。
- 语义色冲突：删除用 `red-500/600`（Toast、设置）与 `rose-500/600`（编辑器、diff）两套；成功用 `green-500/600` 与 `emerald-600` 两套。
- 对比度实测（白底）：

| 用法 | 色值 | 对比度 | 结论 |
|---|---|---|---|
| 次要说明文字 `text-slate-400` | #94a3b8 | 2.56:1 | 不达 AA（4.5:1） |
| 行号 `text-slate-300` | #cbd5e1 | 1.48:1 | 几乎不可见 |
| 删除/危险文字 `text-rose-500` | #f43f5e | 3.67:1 | 小字号不达标 |
| 警告 `text-amber-600` | #d97706 | 3.19:1 | 小字号不达标 |
| 成功 `text-green-600` | #16a34a | 3.30:1 | 小字号不达标 |
| `text-slate-500` | #64748b | 4.76:1 | 刚过 AA，可作正文下限 |

### 6.2 可访问性缺口

| # | 问题 | 位置 | 改法 |
|---|---|---|---|
| A-1 | 三视图导航为纯图标，只有 `title`，无 `aria-label` / `aria-current` | `Header.tsx:28-62` | 加可访问名称与当前页语义；或直接改文字标签 |
| A-2 | 确认框无 `role="dialog"` / `aria-modal` / 焦点陷阱 / Esc / 初始焦点；所有确认（含"放弃未保存"）都用同一个红色"确定" | `Toast.tsx:115-157` | 建统一 Dialog：标题+说明+动词化按钮（删除/放弃/恢复），危险态才红色，Esc 取消，焦点回退 |
| A-3 | GitHub 下拉无 `aria-expanded`/`aria-haspopup`，只能点外部关闭，无 Esc | `GitHubUserStatus.tsx:58-115` | 补 ARIA 与键盘导航 |
| A-4 | Toast 容器无 `aria-live`；进度条无 `role="progressbar"`/`aria-valuenow` | `Toast.tsx:227-231`、`GitHubSync.tsx:45-50` | 补语义，屏幕阅读器才能播报 |
| A-5 | 设置页 `<label>` 未与输入框关联（无 `htmlFor/id`）；语言 `<select>` 无标签 | `App.tsx:266-298, 420-437, 511-520` | 补 `id`/`htmlFor` 或 `aria-label` |
| A-6 | 全项目无 `focus-visible` 样式；`outline-none` 只配了输入框 ring，按钮键盘焦点不可见 | 全局 | 增加统一 `focus-visible:ring-2 ring-indigo-500 ring-offset-1` |
| A-7 | 切换语言不更新 `<html lang>`；`index.html` 固定 `zh-CN` | `index.html:2`、`utils/i18n.tsx:877-880` | `setLanguage` 时同步 `document.documentElement.lang` |
| A-8 | 图标按钮 aria-label 为硬编码英文（`Script code editor`、`AI prompt input`、`Disable script` 等） | `ScriptEditor.tsx:1135/1240/1246/1257`、`ScriptList.tsx:285` | 全部走 i18n |
| A-9 | 无 `prefers-reduced-motion` 处理；`animate-in` 等类名依赖未安装的插件 | `index.css:43-50`、`tailwind.config.js:11` | 见 V-1 |

### 6.3 样式实现问题

| # | 问题 | 位置 | 说明 |
|---|---|---|---|
| V-1 | 大量使用 `animate-in / slide-in-from-* / fade-in / zoom-in-95`，但 `tailwind.config.js` 的 `plugins: []`，未安装 `tailwindcss-animate`；实际只有 `.animate-in` 自定义 fadeIn 生效 | `index.css:43-50`、`App.tsx:130`、`Toast.tsx:121`、`ScriptEditor.tsx:221, 1299` | 意图中的滑入/缩放全是无效类名。要么装插件并补 keyframes，要么删掉无效类 |
| V-2 | `no-scrollbar` 类未定义 | `ScriptEditor.tsx:1195` | 预设横滑区会出现 4px 滚动条 |
| V-3 | 弹窗固定 400×600，无响应式；无深色模式 | `index.css:5-14` | 宽屏用户无法拉宽；夜间使用刺眼 |
| V-4 | 骨架缺失：列表 loading 是一行 10px 灰字 | `ScriptList.tsx:174` | 建议卡片骨架屏 |

### 6.4 建议的设计 Token（可直接落到 tailwind.config）

```js
// 字号：12 / 13 / 14 / 16；行高 1.5
fontSize: { xs: ['12px','18px'], sm: ['13px','20px'], base: ['14px','22px'], lg: ['16px','24px'] }
// 颜色语义
colors: {
  primary: { DEFAULT:'#4f46e5', hover:'#4338ca', soft:'#eef2ff' }, // indigo-600/700/50
  danger:  { DEFAULT:'#e11d48', soft:'#fff1f2' },                  // rose-600/50
  success: { DEFAULT:'#047857', soft:'#ecfdf5' },                  // emerald-700/50
  warning: { DEFAULT:'#b45309', soft:'#fffbeb' },                  // amber-700/50
  text:    { primary:'#1e293b', secondary:'#475569', tertiary:'#64748b' } // slate-800/600/500
}
// 图标尺寸约定：inline 14 / toolbar 16 / section 20
// 触控目标：最小 32×32；行内图标按钮加 p-1.5
```

> 关键约束：正文最小 12px，次要文字最浅到 `slate-500`；`slate-400` 只用于装饰性分隔符，不承载信息。

---

## 七、文案与空/错/加载状态

### 7.1 i18n 结构与泄漏

- 四个语言各 190 key，齐全；但约 60 个 key 未被任何组件使用（`openTabs/noActiveTabs/closeTab`、`aiWelcome/askAi`、`gitHubLogin*` 一整组、`apiKeyTitle/apiKeyDesc`、`saving`、`context`、`viewHistory` 等），说明功能已删而文案遗留，容易误导后续开发。
- `t()` 返回 key 兜底（`utils/i18n.tsx:882-890`），因此代码里 `t('xxx') || '中文兜底'` 的写法**永远不会走兜底**（至少 6 处：`App.tsx:141, 150, 393`，`ScriptList.tsx:212, 248-249`）。`GitHubUserStatus.tsx:92` 因此渲染成"GitHub 同步"而不是"GitHub 同步设置"。
- 泄漏到 UI 的中文（非 i18n）：
  - 同步进度消息：`App.tsx:591, 599, 620, 639, 653`
  - 服务层生成进度：`services/backgroundAI.ts:67, 80, 90, 101, 131`、`background.ts:632, 682, 697, 701`（直接显示在编辑器 AI 坞）
  - 安全描述与警告：`utils/scriptSecurity.ts:8-22, 55, 59`（安全面板逐条显示）
  - 导入/格式校验错误：`services/scriptImport.ts:14-35`
  - 默认脚本名与模板：`utils/metadata.ts:8/31/66`、`config/appConfig.ts:41-70`、`ScriptEditor.tsx:113-124`
- 泄漏到 UI 的英文：`App.tsx:311`（Gemini 说明整段英文）、`App.tsx:421`（Personal Access Token）、`App.tsx:428/456/467/472`（创建 Token / 权限提示 / 验证中 / 连接 GitHub）。
- 语义重复：`gitHubTokenPermissions`、`gitHubConnect`、`gitHubValidating` 已定义却在 UI 手写。

**建议**：service 层只抛错误码（`IMPORT_INVALID_HEADER`、`GIT_SYNC_RATE_LIMIT`），由 UI 统一映射文案；`t()` 去掉隐式 key 兜底改为显式 `fallback` 参数；为 `JA/ES` 增加 `satisfies Record<keyof typeof EN, string>` 约束；清理 60 个死 key。

### 7.2 空 / 加载 / 错误态

| 场景 | 现状 | 位置 | 建议 |
|---|---|---|---|
| 列表为空 | 图标 + "暂无脚本" + "拖拽 .js 或 .json" | `ScriptList.tsx:241-257` | 加主 CTA「新建脚本」与次入口「从 GitHub 导入 / 用 AI 生成」；空态直接教第一条路径 |
| 搜索无结果 | 标题 + 副文案 | 同上 | 加「清除搜索」按钮 |
| 列表加载 | 整屏一行 `加载中...` | `ScriptList.tsx:174` | 卡片骨架屏；云状态异步补 |
| 列表加载失败 | "导入失败：xxx" + × | `ScriptList.tsx:70, 219-229` | 正确文案 + 「重试」按钮 |
| 编辑器保存失败 | 底部 AI 区一行 10px 红字 | `ScriptEditor.tsx:1266-1289` | 顶部通栏 + 保留弹窗（说明失败原因/重试） |
| AI 错误 | 单行截断，10px | 同上 | 可展开详情，区分「未配置 / 网络 / 限流 / 内容被拒」 |
| 版本历史为空 | 灰字"无记录" | `ScriptEditor.tsx:1319-1320` | 说明"每次保存会保留最近 30 版" |
| 同步失败 | 红图标 + 单行 message + 重试 | `GitHubSync.tsx:122-143` | 按错误类型给行动建议（Token 过期→重新连接；限流→等待时间） |
| 同步部分失败 | 绿勾 + "同步完成 (错误)" | `GitHubSync.tsx:70-78` | 琥珀色 + "完成，N 项失败"，失败项可定位 |

---

## 八、可执行优化方案（按投入产出排序）

> 投入：S ≈ 单文件小改；M ≈ 需要拆组件/加状态；L ≈ 引入新依赖或跨层改造。收益按"用户可感知 × 触发频率"评估。

### P0 — 先修"丢数据 / 吓用户 / 卡住"（高收益，低投入）

| # | 事项 | 位置 | 改法 | 投入 | 收益 |
|---|---|---|---|---|---|
| 1 | 统一"离开编辑器"守卫 | `App.tsx:555, 707`、`Header.tsx` | 视图切换统一走 `guardDirty()`：草稿写 session storage，确认后离开；设置页记录来源视图，返回时回到编辑器并恢复草稿 | S | 消灭最高频的数据丢失 |
| 2 | 修安全扫描误报 | `utils/scriptSecurity.ts` | 剥注释/字符串后再匹配；`Function(` → `new Function`；默认模板实跑应为低/中风险且不弹确认 | S | 消灭新用户第一次保存就被"高危"警告 |
| 3 | 外部域名误报 | 同上 | 注释剥离 + `@namespace` 白名单 | S | 减少安全面板噪音，恢复可信度 |
| 4 | 修同步"只能一次" | `App.tsx:385-395, 683-685` | 结果态提供「再次同步 / 关闭」；复位 `syncProgress`；接上 `onCloseSyncModal` | S | 恢复同步功能可用性 |
| 5 | 修「查看进度」进空白编辑器 | `App.tsx:687-689`、`ScriptEditor.tsx:528-531` | 浮条携带 `scriptId` 打开对应脚本；`belongsHere` 用显式 id 比对 | S | 修复生成任务丢失 |
| 6 | 修 ErrorBoundary 白屏 | `App.tsx:730-741`、`ErrorBoundary.tsx:72` | 把 Boundary 移到 `LanguageProvider` 内层，或让 fallback 不依赖 context | S | 崩溃时至少能看到可重试界面 |
| 7 | 修文案拼接错误 | `ScriptList.tsx:109, 124, 70, 86, 112` | 新增 `deletedNamed / loadError / toggleError`；删除提示带脚本名 | S | 基础可信度 |
| 8 | 默认模板与命名本地化 | `config/appConfig.ts`、`utils/metadata.ts` | 模板正文按语言生成；默认名"未命名脚本"走 i18n；默认 `@match` 用当前站点 | S | 多语言体验一致，权限更克制 |

### P1 — 主路径效率与编辑器能力（中收益，中投入）

| # | 事项 | 位置 | 改法 | 投入 | 收益 |
|---|---|---|---|---|---|
| 9 | AI 生成不再覆盖编辑器 | `ScriptEditor.tsx:432-505` | 生成期只读 + 结果进预览面板；结束一次性应用 | M | 生成期间可读可改，可控感 |
| 10 | AI 模式改为显式 segmented + 预设常驻 | `ScriptEditor.tsx:1182-1209` | 两段式切换，文案写清后果；预设可收起不消失 | S | 降低"覆盖错了"的概率 |
| 11 | 保存语义统一 + 生效反馈 | `ScriptEditor.tsx:684-711` | 保存后停留 + `saving/saved` 态 + "刷新页面生效 [刷新]" | S | 减少重复操作与"没效果"困惑 |
| 12 | 卡片整卡可点、列表主 CTA | `ScriptList.tsx:260`、`Header.tsx:40` | 卡片 onClick/Enter；列表顶部「＋ 新建脚本」；导航只留脚本/设置 | S | 进入编辑从"瞄准 14px 图标"变成一次点击 |
| 13 | 云状态本地化，去掉逐脚本 API | `ScriptList.tsx:53-64` | 本地存 `syncState/lastSyncedSha`；列表先渲染；云端检查按需 | M | 首屏不再被网络阻塞，离线状态准确 |
| 14 | 版本历史信息量 | `scriptService.ts:42-84`、`ScriptEditor.tsx:1332` | 自动 bump patch 版本或显示序号+相对时间+±行数；restore 后明确"未保存" | M | 历史从"全是 v0.1"变成可用 |
| 15 | 同步冲突可见 | `services/scriptImport.ts:56-70`、`App.tsx:startSync` | 下载前生成"新增/覆盖/冲突"预览并确认；按 id 关联 | M | 消除静默覆盖的数据风险 |
| 16 | 设置页分段 + 自动保存 + 测试连接 | `App.tsx:239-528` | 模型/同步/通用三段；配置自动保存；连接校验 | M | 降低 400×600 下的滚动成本与配置遗漏 |
| 17 | 全屏编辑器 | `manifest.json`、`ScriptEditor` | `chrome.tabs.create('index.html#editor=<id>')` 复用同一组件 | M | 长脚本编辑体验质变 |
| 18 | i18n 收口 | 见 7.1 | service 抛错误码；补同步/安全/设置文案；清死 key；`JA/ES` 加类型约束 | M | 四语言真正一致 |

### P2 — 视觉系统与可访问性（长期收益，投入中等）

| # | 事项 | 位置 | 改法 | 投入 | 收益 |
|---|---|---|---|---|---|
| 19 | 字号/图标/颜色 token | 全局 | 落实 6.4；10px 清零（12px 下限）；图标统一 14/16/20；红玫瑰、绿翠绿各留一套 | M | 一致性与可读性 |
| 20 | 对比度修正 | `text-slate-400/300`、`rose-500`、`amber-600`、`green-600` | 按 6.1 表替换为 500/600/700 档 | S | 达到 AA，弱视可读 |
| 21 | 统一 Dialog/Toast/Progress 语义 | `Toast.tsx`、`GitHubSync.tsx` | role/aria-modal/aria-live/progressbar；Esc；焦点陷阱与回退；动词化按钮 | M | 键盘与读屏可用 |
| 22 | 补 `focus-visible` 与最小触控目标 | 全局 | 统一 ring；图标按钮 `p-1.5` 起，目标 ≥32px | S | 键盘可达性 |
| 23 | 清理无效样式 | `tailwind.config.js`、`index.css`、`ScriptEditor.tsx:1195` | 装 `tailwindcss-animate` 或删无效类；定义 `no-scrollbar`；补 `prefers-reduced-motion` | S | 动画符合预期、无杂滚动条 |
| 24 | 状态组件化 | 列表/编辑器/同步 | `Skeleton / EmptyState / ErrorState / InlineBanner` 四个通用件，统一文案槽位 | M | 后续页面复用，减少文案漂移 |

### P3 — 增强项（按需排期）

| # | 事项 | 说明 | 投入 |
|---|---|---|---|
| 25 | 列表排序与筛选 | 按最近更新/名称排序；按启用、云端、当前站点筛选；显示 `updatedAt` 与脚本总数 | M |
| 26 | 批量操作 | 多选启用/停用/删除/导出 | M |
| 27 | 运行日志面板 | 背景已有 `SCRIPT_LOG`/`tabScriptCounts`，在编辑器底部加"运行/日志"页签，解决"脚本没生效"无从排查 | L |
| 28 | 首次使用引导 | 三步：配置模型 → 用当前站点生成第一个脚本 → 说明需要刷新 | S |
| 29 | 深色模式 | 跟随 `prefers-color-scheme`，先覆盖列表/编辑器/设置三页 | M |

---

## 九、建议的落地节奏与验收

### 迭代 1（P0，建议版本 3.5.1）
范围：第 1–8 项。
验收：
- 编辑中点头部任一导航、点「去设置」、点返回，均出现确认或自动保留草稿；重开弹窗能恢复。
- 默认模板安全检查为低/中风险，首次保存不出现"高风险"确认；`(function(){})()` 不告警，`new Function` 告警。
- 同步完成后可再次同步；生成中点「查看」进入正确脚本且显示进度。
- 人为抛错时看到可重试的降级界面，而非白屏。
- 删除/加载/开关失败提示与场景一致。
- `npx vitest run` 增加：安全扫描误报用例、i18n key 全覆盖用例；`npx tsc --noEmit` 通过。

### 迭代 2（P1，建议版本 3.6.0）
范围：第 9–18 项，优先 12 → 11 → 10 → 9 → 13 → 14。
验收：
- 新建脚本从列表一次点击进入；AI 生成期间编辑器不被覆盖；保存后停留并给出刷新入口。
- 列表首屏不依赖 GitHub 网络（断网仍可正常展示与开关）。
- 历史列表可区分版本（版本号或序号+时间+变更行数）。
- 同步前出现变更预览，覆盖需确认。
- 设置页三段切换，配置改动自动保存并可见。

### 迭代 3（P2/P3）
范围：token 化、a11y、状态组件、全屏编辑器、日志面板。
验收：对比度全部 ≥4.5:1（正文）；键盘可完成"新建→生成→保存→返回"全流程；无 10px 正文；`animate-in` 行为与类名一致。

### 版本号说明
本轮为纯审查，无代码改动，不需要升版。实施时：P0 缺陷修复属 PATCH（3.5.0 → 3.5.1）；P1 含新增交互与全屏编辑器，属 MINOR（→ 3.6.0）；若一次改动同时命中，按最高档只升一次。

---

## 十、风险与不建议的做法

- **不建议**在保留原生 textarea 的前提下继续堆键盘快捷键：撤销栈、输入法、选区与行号对齐问题会持续累积；要么接受"轻量编辑器"定位，要么一次性换 CodeMirror。
- **不建议**为了"云状态"在列表渲染时逐脚本请求 GitHub：这会同时放大延迟与限流风险，且离线不可用；应改为本地同步元数据。
- **不建议**用全局浮条承载 AI 进度：编辑器内已有坞，浮条只保留"最小提示 + 跳转 + 停止"。
- **manifest/权限**：全屏编辑器仍是扩展页（`script-src 'self'`），不引入远程脚本即可满足 MV3 CSP；`host_permissions` 无需放宽。若后续接入第三方编辑器 CDN，需重新评估 CSP 与商店审核。
- **同步改为"先预览再写入"**属于行为变更，需要更新 README 与用户预期，避免被理解为同步失效。

## 十一、未验证项

- 未在 `vite build` 后的真实扩展环境验证（当前环境无法加载浏览器扩展）；行高、对比度按类名与色值静态计算，实际渲染以真机为准。
- 未验证 `chrome.userScripts` 在目标 Edge/Chrome 版本的可用性，IA-7 的横幅判定逻辑需真机确认。
- 同步冲突的实际覆盖行为依据 `scriptImport.ts` 的 name 匹配逻辑推断，未对真实 GitHub 仓库跑双向同步。
