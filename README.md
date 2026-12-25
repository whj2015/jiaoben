# EdgeGenius - AI 驱动的脚本管理器

<p align="center">
  <img src="https://img.shields.io/badge/React-18.2.0-61DAFB?logo=react" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-5.2.2-3178C6?logo=typescript" alt="TypeScript">
  <img src="https://img.shields.io/badge/TailwindCSS-3.4.1-06B6D4?logo=tailwindcss" alt="TailwindCSS">
  <img src="https://img.shields.io/badge/Vite-5.1.6-646CFF?logo=vite" alt="Vite">
  <img src="https://img.shields.io/badge/Manifest-V3-blue?logo=googlechrome" alt="Manifest V3">
  <img src="https://img.shields.io/badge/version-4.0.10-blue" alt="Version 4.0.10">
</p>

<p align="center">
  <b>EdgeGenius</b> 是一个现代化的、集成了 AI 辅助编程功能的 Tampermonkey 风格用户脚本管理器。
  它允许用户管理、编辑和运行自定义 JavaScript 脚本，并利用 DeepSeek 与自定义 OpenAI 兼容接口等 AI 模型自动生成或优化脚本代码。
</p>

---

## ✨ 主要特性

### 🤖 AI 辅助编程

| 功能 | 描述 |
|------|------|
| **自然语言生成** | 只需描述需求，AI 即可自动编写完整的用户脚本 |
| **智能修改** | 支持在现有代码基础上进行增量修改，保留原有功能 |
| **上下文感知** | AI 能感知当前浏览的网页 URL，生成针对特定站点的代码 |
| **多模型支持** | 内置支持 DeepSeek 与自定义 OpenAI 兼容接口 |
| **流式输出** | 支持流式响应，实时显示 AI 生成的代码并提供差异审核 |

### ☁️ GitHub 云同步

- **一键同步**：将本地脚本同步到 GitHub 私有仓库
- **自动创建仓库**：首次同步自动创建 `jiaoben-scripts` 仓库
- **双向同步**：支持从 GitHub 下载脚本到本地
- **安全认证**：使用 Personal Access Token 进行安全认证

### 📜 强大的脚本管理

- **全功能编辑器**：内置代码编辑器，支持行号、自动缩进、安全检测与快捷键
- **Tampermonkey 兼容**：支持 `@require` / `@resource` / `@connect` 等元数据指令与完整 GM API 家族，常见 `.user.js` 脚本可直接导入运行（详见下方兼容性说明）
- **沙盒执行**：脚本在隔离环境中运行 (IIFE)，互不干扰
- **版本控制**：自动保存脚本历史版本，随时对比与回滚

### 🌍 多语言支持

- 🇨🇳 简体中文
- 🇺🇸 English
- 🇯🇵 日本語
- 🇪🇸 Español

### 💾 数据安全

- **本地存储**：脚本和配置存储在本地 (Chrome Storage)
- **导入/导出**：支持备份所有数据为 JSON 文件
- **加密存储**：敏感数据（如 API Key）支持加密存储

---

## 🛠️ 技术栈

| 类别 | 技术 |
|------|------|
| 前端框架 | React 18 + TypeScript |
| 构建工具 | Vite 5 |
| 样式方案 | TailwindCSS 3 |
| UI 图标 | Lucide React |
| AI 接口 | DeepSeek / 自定义 OpenAI 兼容接口（客户端直连，凭据加密存储） |
| 云同步 | GitHub REST API |
| 测试框架 | Vitest + React Testing Library |

---

## 📦 安装指南

### 前置要求

- Node.js 18+
- npm 9+ 或 pnpm/yarn

### 开发环境安装

1. **克隆项目**

   ```bash
   git clone <repository-url>
   cd jiaoben
   ```

2. **安装依赖**

   ```bash
   npm install
   ```

3. **构建项目**

   ```bash
   npm run build
   ```

4. **加载扩展**

   - 打开 Chrome/Edge 浏览器，访问 `chrome://extensions/`
   - 开启右上角的 **"开发者模式" (Developer mode)**
   - 点击 **"加载已解压的扩展程序" (Load unpacked)**
   - 选择项目目录下的 `dist` 文件夹

---

## ⚙️ 配置说明

### AI 功能配置

- **DeepSeek（默认）**：打开 **设置 (Settings)** 页面，选择 DeepSeek 并填入 API Key；首次使用必须配置，否则生成会提示缺少 Key。
- **自定义模型**：选择自定义提供商，填写 OpenAI 兼容的接口地址、API Key 与模型名。

> 当前版本 **4.0.10** 不包含 Google Gemini 支持；旧版本保存过 GOOGLE provider 的用户会自动回退到 DeepSeek，并提示需要重新配置 API Key。

| 提供商 | 获取地址 |
|--------|----------|
| DeepSeek | [DeepSeek 开放平台](https://platform.deepseek.com/) |

### GitHub 同步配置

1. 在设置页面找到 **GitHub 同步** 区域
2. 点击 **创建 Token** 链接，创建一个具有 `repo` 和 `user` 权限的 Personal Access Token
3. 粘贴 Token 并点击 **连接 GitHub**
4. 连接成功后即可使用云同步功能

---

## 📖 使用指南

### 创建新脚本

1. 在首页点击 **"+"** 按钮
2. 选择手动编写代码，或点击 **"AI 助手"** 图标
3. 在 AI 对话框中输入需求，例如：*"为百度首页添加一个夜间模式按钮"*
4. AI 生成代码后，点击应用即可

### 管理脚本

| 操作 | 说明 |
|------|------|
| **启用/禁用** | 在列表中通过开关快速切换脚本状态 |
| **编辑** | 点击脚本卡片进入编辑模式 |
| **历史记录** | 在编辑器中查看和恢复历史版本 |
| **删除** | 在脚本列表中删除不需要的脚本 |

### 数据备份与恢复

- **导出备份**: 在设置页面点击"导出备份"，将所有脚本导出为 JSON 文件
- **导入恢复**: 在设置页面点击"导入"，选择之前导出的 JSON 文件

---

## 💻 开发命令

| 命令 | 说明 |
|------|------|
| `npm ci` | 按 `package-lock.json` 安装依赖（CI 使用） |
| `npm install` | 安装/更新依赖并重建 lockfile |
| `npm run dev` | 启动开发服务器（Express + Vite 中间件，带热更新） |
| `npm start` | 通过 `tsx server.ts` 启动服务（生产静态托管可设 `NODE_ENV=production`） |
| `npm run build` | 构建生产版本到 `dist/`，并写入带版本号的 `manifest.json` |
| `npm run preview` | 预览构建结果 |
| `npm run typecheck` | 类型检查（`tsc --noEmit`） |
| `npm run test` | 运行单元测试（watch 模式） |
| `npm run test:ci` | 单次运行全部单元测试（CI 使用） |
| `npm run test:coverage` | 运行测试并生成覆盖率报告 |
| `npm run test:ui` | 启动 Vitest UI |
| `npm run check:boundaries` | 检查 domain / services / utils 依赖边界 |
| `npm run check:build` | 检查 `background.js` / `content.js` 无顶层 import/export 且通过 `node --check` |
| `npm run verify` | 依次执行边界检查、类型检查、单次测试、构建与构建产物检查 |

> 要求 Node.js 18+（见 `package.json` 的 `engines.node`）。

---

## 🏗️ 项目结构

```
jiaoben/
├── App.tsx                 # 主应用组件（视图切换、登录态、自动同步注册、改名云端清理）
├── background.ts           # Service Worker 入口（事件注册、消息路由、模块初始化）
├── content.ts              # 内容脚本（GM 通道消息桥与校验）
├── server.ts               # Express 服务端（本地预览 / 生产静态托管 + 安全头）
├── types.ts                # TypeScript 类型定义
├── manifest.json           # 扩展清单（MV3）
├── components/             # React 组件
│   ├── Header.tsx          # 顶部导航栏
│   ├── ScriptList.tsx      # 脚本列表（只读云徽标缓存）
│   ├── ScriptEditor.tsx    # 脚本编辑器（AI 辅助、历史、安全检测）
│   ├── SettingsView.tsx    # 设置页（AI 凭据、GitHub 登录、导入导出、同步）
│   ├── GitHubSync.tsx      # GitHub 同步进度/结果组件
│   ├── GitHubUserStatus.tsx # GitHub 用户状态与登出弹层
│   ├── Toast.tsx           # Toast 通知与 ConfirmDialog
│   └── ErrorBoundary.tsx   # 错误边界
├── hooks/                  # React Hooks
│   ├── useAIGeneration.tsx # AI 生成状态轮询
│   └── useGitHubSync.ts    # GitHub 同步控制器（中止、冲突处理）
├── background/             # Service Worker 拆分模块
│   ├── aiTaskHost.ts       # AI 任务状态机与落盘
│   ├── gmBridge.ts         # GM 鉴权、token、GM_xhr、日志与 runtime 通道
│   ├── userScriptRegistry.ts # 用户脚本注册队列与包装代码构建
│   ├── tabInjection.ts     # tabs.onUpdated 调度、去重与 badge
│   └── shared.ts           # 共享工具
├── domain/                 # 纯领域逻辑（不依赖 chrome/fetch/React）
│   ├── metadata.ts         # UserScript 元数据解析（保留原文）
│   ├── scriptSecurity.ts   # 脚本安全分析与外部域名提取
│   ├── versioning.ts       # @version semver 递增
│   ├── scriptMatch.ts      # @match/@include/@exclude 与 @connect 匹配
│   ├── gmAuth.ts           # GM token/nonce 鉴权
│   ├── gmRedirect.ts       # GM 重定向逐跳校验
│   ├── gmWrapper.ts        # GM 兼容包装代码生成
│   ├── injectionPlan.ts    # 回退注入计划（同文档按脚本 id 去重）
│   ├── injectionPolicy.ts  # 原生/回退注入策略
│   ├── registrationPlan.ts # 注册差量计划
│   ├── serialQueue.ts      # 串行队列
│   └── syncConflict.ts     # 同步冲突检测与 diff 统计
├── services/               # 业务逻辑服务
│   ├── scriptService.ts    # 脚本 CRUD、历史（30 条/2MB 预算）、导入导出、配额预检
│   ├── scriptImport.ts     # 单脚本导入
│   ├── settingsService.ts  # AI 凭据与设置读写
│   ├── syncService.ts      # GitHub 同步编排（可中止、冲突、单文件错误）
│   ├── githubAuth.ts       # GitHub 认证服务
│   ├── githubRepo.ts       # GitHub 仓库操作（上传重试、删除、文件名清洗）
│   ├── backgroundAI.ts     # 后台 AI 任务调用
│   ├── extensionService.ts # 扩展服务
│   ├── gmAssets.ts         # @require/@resource 预取缓存
│   └── ai/                 # AI 能力（prompt / SSE / HTTP / provider / 任务状态机 / 凭据）
├── utils/                  # 工具函数
│   ├── aiCode.ts           # AI 代码围栏清理与体积计算
│   ├── aiProgress.ts       # AI 进度与错误文案格式化
│   ├── i18n.tsx            # 国际化与错误码映射
│   ├── settingsStorage.ts  # 语言等轻量设置读写
│   ├── helpers.ts          # 辅助函数（含按语言本地化的时间格式化）
│   ├── encryption.ts       # Web Crypto 加密工具
│   ├── errors.ts           # AppError / ErrorCodes
│   ├── simpleDiff.ts       # 文本对比
│   ├── cloudCache.ts       # 云端文件名缓存（纯缓存读写）
│   ├── editorDraft.ts      # 编辑器草稿（sessionStorage）
│   ├── chromeApi.ts        # Chrome API 封装
│   └── hooks.ts            # React Hooks
├── config/
│   └── appConfig.ts        # 应用配置（版本、历史预算、配额、脚本限制）
├── scripts/                # 工程检查脚本
│   ├── check-boundaries.mjs
│   └── check-build.mjs
├── docs/                   # 冒烟清单与审查记录
├── tests/                  # Vitest 测试文件
├── _locales/               # 扩展国际化资源（zh_CN / en / ja / es）
├── icons/                  # 扩展图标 (PNG)
├── vite.config.ts          # Vite 配置
├── tailwind.config.js      # TailwindCSS 配置
├── LICENSE                 # MIT 许可证
└── package.json            # 项目依赖与脚本
```

---

## 🔧 Tampermonkey 兼容性

EdgeGenius 4.0.10 按 Tampermonkey 的语义实现脚本导入与运行兼容层，常见 `.user.js` 脚本可直接导入使用。

### 支持的元数据指令

| 指令 | 说明 |
|------|------|
| `@name` / `@name:xx` | 脚本名，支持本地化（默认优先中文） |
| `@namespace` / `@version` / `@description` / `@author` | 基础信息 |
| `@match` / `@include` | 匹配规则，支持 match pattern、glob 与 `/正则/` |
| `@exclude` / `@exclude-match` | 排除规则，优先级高于匹配规则 |
| `@grant` | 声明 GM API 权限（`GM_xmlhttpRequest` 为跨域请求的必要声明） |
| `@require` | 外部库，注册时预取并按声明顺序内联执行 |
| `@resource` | 静态资源，提供 `GM_getResourceText` / `GM_getResourceURL` |
| `@connect` | 跨域目标域白名单；声明后未列出的域名会被拒绝 |
| `@run-at` | `document-start` / `document-end` / `document-idle`，`document-body` 降级为 `document-end` |
| `@noframes` | 只在顶层页面运行 |
| `@icon` / `@homepage` / `@supportURL` / `@updateURL` / `@downloadURL` / `@license` | 解析并保留展示信息 |

### 支持的 API

| API | 说明 |
|-----|------|
| `GM_info` | 脚本与运行环境信息（`scriptHandler` 为 `EdgeGenius`） |
| `GM_getValue` / `GM_setValue` / `GM_deleteValue` / `GM_listValues` | 按脚本隔离的本地存储 |
| `GM_addValueChangeListener` / `GM_removeValueChangeListener` | 值变更监听（同源跨标签页通过 `storage` 事件同步） |
| `GM_xmlhttpRequest` / `GM.xmlHttpRequest` | 跨域请求，支持超时、取消、`responseType`（text/json/arraybuffer/blob） |
| `GM_log` | 输出到控制台与扩展日志 |
| `GM_addStyle` / `GM_addElement` | 注入样式与元素 |
| `GM_openInTab` / `GM_setClipboard` / `GM_notification` | 页面交互能力 |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` | 注册菜单命令（当前仅登记，暂无菜单 UI） |
| `GM_getResourceText` / `GM_getResourceURL` | 读取 `@resource` |
| `GM_download` | 下载远程资源到本地 |
| `GM.*` | 上述 API 的 Promise 版本（`getValue`、`setValue`、`xmlHttpRequest`、`notification` 等） |
| `unsafeWindow` | 指向 `window`（脚本实际运行在隔离上下文） |

### 安全边界

- **原生链路（推荐）**：`chrome.userScripts.configureWorld({ messaging: true })` 配置成功后，包装层通过 `transport: 'runtime'` 使用 `chrome.runtime.sendMessage` 直连 background（`onUserScriptMessage`），完全不经过 `window.postMessage`。脚本实例 token 只嵌入 `USER_SCRIPT` world 的包装代码，页面读不到 token，也观察不到请求/响应消息；请求、abort、日志均不携带 token，响应也不回显 nonce。
- **一次性 nonce 绑定**：包装层用实例 token + scriptId + 规范化参数（method/url/headers/data/binary/timeout；日志为 level/message/url/scriptName）计算 nonce；background 用当前有效 token 验签后一次性消费，重放、篡改参数或换脚本都会失败。`SCRIPT_LOG` 复用同一套 nonce 鉴权，并校验脚本启用与当前页面匹配。
- **重定向与连接白名单**：`GM_xmlhttpRequest` 使用 `redirect: 'manual'` 逐跳校验 `Location` 与最终 URL，只允许 `http(s)` 且通过 `@connect` 的地址；越权、非 http(s)、超跳数、opaque redirect 一律拒绝；303/301/302 时 POST 降级为 GET 并清理 body 相关头。
- **executeScript 回退链路（已知限制）**：原生 messaging 不可用时回退页面 `postMessage` 通道，脚本运行在页面主世界（MAIN），页面可以观察包装代码与消息（包括嵌入的 token 与响应正文）；此时使用绑定 `scriptId:tabId` 的 tab token（覆盖复用、10 分钟 TTL）缩小暴露面，建议在扩展详情页启用「用户脚本」权限以使用原生链路。
- `@require` / `@resource` 在注册阶段预取并内联，运行时不需要 `eval`，也不会放宽 manifest CSP。
- 4.0.10 的 manifest 权限保持最小集合（`storage` / `scripting` / `userScripts` / `tabs` / `activeTab`），未新增权限；CSP 为 `script-src 'self'; object-src 'self'`。

### 已知差异

- `GM_addValueChangeListener` 的跨域同步未实现，跨站点共享数据仍是按 origin 隔离的 `localStorage`。
- `@run-at context-menu` 无对应时机，按 `document-idle` 处理；`@sandbox`、`GM_cookie` 未实现。
- 未声明 `@match` / `@include` 的脚本仍按 `*://*/*` 运行（沿用旧版本行为），而 Tampermonkey 不会运行此类脚本。
- `@grant` 仅用于 `GM_xmlhttpRequest` 的授权判定，其余 GM API 始终注入（与 Tampermonkey 的 `@grant none` 隐藏行为不同）。
- `GM_registerMenuCommand` 只登记命令，扩展暂未提供命令菜单入口。
- 严格 CSP 站点（如 github.com）上，未开启「用户脚本」权限时的 `executeScript` 回退注入会被页面 CSP 拦截（内联 `<script>` 无法执行）；开启原生 `userScripts` 后整页加载不受影响，且 SPA 路由变化不再触发内联重注入（4.0.10 行为）。
- 回退注入路径在**同一文档内按脚本 id 去重**（不再按 `脚本 id + URL`）：SPA 路由变化后，当前文档中已注入过的脚本不会重复执行，只有新匹配且尚未注入的脚本会执行一次；整页刷新或新文档会重置去重集合。原生 `userScripts` 生效时 SPA 路由变化由原生 API 负责，同样不做内联回退重注入。
- 使用 `executeScript` 回退注入时脚本运行在页面主世界（MAIN），隔离性弱于 `chrome.userScripts`，页面可观察包装代码与消息，属已知限制；建议在扩展详情页启用「用户脚本」权限。

---

## 🧪 测试

项目使用 Vitest 进行单元测试，测试文件位于 `tests/` 目录：

```bash
# 运行所有测试
npm run test

# 运行测试并查看覆盖率
npm run test:coverage

# 启动测试 UI
npm run test:ui
```

---

## 🤝 贡献指南

欢迎提交 Issue 和 Pull Request 来改进 EdgeGenius！

### 提交 PR 的流程

1. Fork 本仓库
2. 创建您的特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交您的更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 打开一个 Pull Request

---

## 📄 许可证

[MIT](LICENSE) © EdgeGenius Contributors

---

## 🙏 致谢

- [Tampermonkey](https://www.tampermonkey.net/) - 用户脚本管理器的先驱
- [DeepSeek](https://www.deepseek.com/) - AI 能力支持
- [React](https://react.dev/) - 前端框架
- [Vite](https://vitejs.dev/) - 构建工具
- [TailwindCSS](https://tailwindcss.com/) - 样式方案
- [Lucide](https://lucide.dev/) - 图标库
