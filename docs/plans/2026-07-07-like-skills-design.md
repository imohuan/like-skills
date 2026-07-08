# Like-Skills 技能仓库管理系统 设计与实现计划

> **For Claude:** 实现时使用 executing-plans 逐任务执行；UI 实现使用 ax-ui-kit 组件库（size=lg）。

**目标：** 构建一个本地运行的技能仓库管理系统，统一管理 AI 技能（skills）、提示词（prompts）、MCP 配置，支持从多平台获取、组合成套、一键安装到多个 AI 平台（claude-code / cursor / codex / workbuddy），并通过 git 仓库发布。

**架构：** Node + TypeScript 后台（发 npm）+ Vite + Vue 3 + TypeScript 前端（Tailwind v4 + ax-ui-kit），数据用 JSON 文件存储。前后端分离，前端通过 `/api` 代理调后台。两个适配器维度：SourceAdapter（内容进来）+ TargetAdapter（内容装到哪去），中间用 Preset（成套配置）衔接。

**技术栈：**
- 后台：Node.js + Fastify + TypeScript + simple-git（git 操作）
- 前端：Vue 3 + Vite + TypeScript + Tailwind CSS v4（@tailwindcss/vite）+ ax-ui-kit 组件库（size=lg）
- 存储：JSON 文件
- 参考：`D:\Code\Git\cv-switch-web` 的 frontend/backend 结构与框架

---

## 1. 项目概述

### 1.1 解决什么问题

AI 项目中技能、MCP、提示词越来越多，分散在各平台（vercel-labs/skills、WorkBuddy、npm），每次给不同 AI 平台配置很麻烦。本系统统一管理这些内容，支持：

- **收集**：从多个平台搜索/下载技能，或拖拽导入自制技能
- **组织**：统一元数据（name/description/tags/group），三类内容一个仓库
- **组合**：把技能+MCP+提示词组合成 Preset（成套配置），类似 VSCode 预设
- **分发**：一键把 Preset 安装到多个 AI 平台（全局/局部），安装前可备份现有配置
- **发布**：通过 git push 发布到自己的 GitHub 仓库，他人可 `npx skills add` 安装

### 1.2 兼容 vercel-labs/skills（硬性要求）

**必须兼容** vercel-labs/skills 的 `npx skills add <repo>` 安装约定：
- 技能目录：`skills/<name>/SKILL.md`
- frontmatter 必填：`name`、`description`
- 支持扁平 `skills/<name>/SKILL.md` 和分类 `skills/<category>/<name>/SKILL.md`

本系统发布的仓库，他人 clone 后可用本软件打开管理（只读模式，不能改但能看/导出/安装到平台）；想修改可一键 fork。自己创建的仓库支持 `npx skills add` 安装。

---

## 2. 核心架构

```
┌─────────────────────────────────────────────────────┐
│  本地系统                                            │
│  ┌──────────────┐  /api   ┌──────────────────────┐   │
│  │ 浏览器前端    │ ──────► │ Node+TS 后台 (npm)   │   │
│  │ Vue3+Vite+TS │         │ ┌──────────────────┐ │   │
│  │ Tailwind v4   │         │ │ HTTP API (REST)  │ │   │
│  │ + ax-ui-kit   │         │ ├──────────────────┤ │   │
│  └──────────────┘         │ │ 核心服务          │ │   │
│                            │ │ (仓库/导入/导出)  │ │   │
│                            │ ├──────────────────┤ │   │
│                            │ │ 扩展层            │ │   │
│                            │ │ source/ + target/ │ │   │
│                            │ └──────────────────┘ │   │
│                            └──────────────────────┘   │
│  ┌─────────────┐  ┌─────────────┐                    │
│  │ git 工作区   │  │ 本地 JSON    │                    │
│  │ clone的仓库  │  │ ~/.like-skills│                  │
│  │ + 仓库内JSON │  │ /config.json │                   │
│  └──────┬──────┘  └─────────────┘                    │
└─────────┼───────────────────────────────────────────┘
          │ git push/pull
┌─────────▼──────────────────┐  ┌────────────────────┐
│  GitHub 技能仓库            │  │ 外部内容源          │
│  /skills /prompts /mcp      │  │ (SourceAdapter)    │
│  + index/sources/presets.json│  │ vercel/npm/workbuddy│
└────────────────────────────┘  └─────────┬──────────┘
                                          │ search/install
                                  ┌───────▼───────────┐
                                  │ TargetAdapter     │
                                  │ → claude-code     │
                                  │ → cursor/codex    │
                                  │ → workbuddy       │
                                  └───────────────────┘
```

### 2.1 存储分层（关键）

| 位置 | 内容 | 提交 git | 说明 |
|------|------|---------|------|
| `~/.like-skills/config.json` | 仓库连接列表、平台 token、全局设置 | 否 | 管理工具本地，独立于仓库，解决"首次没仓库时配置存哪"的鸡生蛋问题 |
| 仓库内 | `index.json`、`sources.json`、`presets.json`、内容文件、`.meta.json` | 是 | GitHub 可直接查看 |
| 仓库内 gitignore | `state.json`（运行历史）、`secrets.json`（仓库内密钥） | 否 | 本地运行态 |

---

## 3. 两个适配器维度

系统有两个正交的适配器维度，**不要混淆**：

### 3.1 SourceAdapter（内容源适配器 — 进来）

从外部获取内容（技能/MCP/提示词）到你的仓库。

```js
class SourceAdapter {
  contentType = 'skill'          // 'skill' | 'mcp' | 'prompt'
  name = ''                      // 适配器标识

  async search(query, opts) {}   // 可选：搜索
  async list(opts) {}            // 可选：列出全部

  // 统一安装入口，适配器自行决定落地方式
  // opts.mode: 'local' 下载到本地 / 'remote' 登记引用 / 'auto' 自选(默认)
  async install(id, opts) {
    // 返回值用 type 区分:
    // { type: 'local',                   → 下载并写入 index.json
    //   entry: { name, description, tags, group, type, path,
    //            origin?: { adapter, url, originalPath, syncedAt, updatable } },
    //   files: [{ path, content }] }     相对仓库根的文件
    //   origin 可选: 从远程下载的带来源可同步上游; 自制无 origin
    //
    // { type: 'remote',                 → 登记到 sources.json
    //   source: { id, name, description, type, adapter, url, installCmd, tags } }
  }
}
```

内置实现：`VercelSkillsAdapter`、`NpmSkillsAdapter`、`WorkBuddyAdapter`。

### 3.2 TargetAdapter（目标平台适配器 — 出去）

把成套配置安装到 AI 平台，或从平台导出现有配置备份。

```js
class TargetAdapter {
  name = 'claude-code'          // 平台标识
  label = 'Claude Code'         // 显示名

  async detect() {}             // 检测平台是否安装

  // 安装成套配置到平台
  async installPreset(preset, { scope, projectDir, backup }) {
    // scope: 'global' | 'local'
    // projectDir: scope=local 时的目标文件夹
    // backup: true 时先 exportPreset 备份现有配置
    // 遍历 preset.items 按平台规则装每个 skill/mcp/prompt
  }

  // 从平台导出现有配置为 preset（备份/导入）
  async exportPreset({ scope, projectDir }) {
    // 返回 preset 对象
  }

  // 各平台路径不同
  paths({ scope, projectDir }) {
    // 返回 { skillDir, mcpConfigPath, promptDir }
  }
}
```

内置实现：`claude-code`、`cursor`、`codex`、`workbuddy`。

### 3.3 两者的关系

```
SourceAdapter → 仓库(index/sources) → Preset(组合) → TargetAdapter → AI平台
                                                    ↑
                              TargetAdapter.exportPreset(备份) ──┘
```

- SourceAdapter 负责"内容进来"
- TargetAdapter 负责"内容出去"
- Preset 是中间的组合层，用户自己组合，或从平台导出生成

---

## 4. Preset 成套配置

### 4.1 为什么需要

AI 项目中技能和 MCP 很多，有些只在特定场景用。每次手动给平台配置太麻烦。Preset 让你把常用组合存下来，一键切换。

### 4.2 数据结构（presets.json）

```json
{
  "version": 1,
  "presets": [
    {
      "id": "frontend-kit",
      "name": "前端开发套件",
      "description": "前端项目常用技能+MCP+提示词",
      "tags": ["frontend"],
      "items": [
        { "type": "skill", "name": "frontend-design" },
        { "type": "mcp", "name": "github-server" },
        { "type": "prompt", "name": "code-review" }
      ],
      "source": "manual",
      "platform": "",
      "scope": "",
      "createdAt": "2026-07-07T17:00:00+08:00"
    },
    {
      "id": "backup-claude-20260707",
      "name": "Claude Code 配置备份",
      "description": "从 claude-code 全局导出",
      "tags": ["backup"],
      "items": [],
      "source": "export",
      "platform": "claude-code",
      "scope": "global",
      "createdAt": "2026-07-07T17:05:00+08:00"
    }
  ]
}
```

`source` 字段：`manual`（用户手动组合）/ `export`（从平台导出的备份）。

### 4.3 安装流程（预设→平台）

1. 选预设
2. 选目标平台（**多选**）
3. 选 scope（全局 / 局部+指定文件夹）
4. 全局时勾选"备份现有配置"
5. 可选"自动生成导出"——和备份是同一能力（`exportPreset`），没导出过就先导出
6. 执行：每平台 `installPreset(preset, {scope, projectDir, backup})`
   - `backup=true` → 先 `exportPreset` 存为备份 preset（source=export）
   - 再安装 preset 内容

---

## 5. 数据结构汇总

### 5.1 管理工具本地 `~/.like-skills/config.json`

```json
{
  "version": 1,
  "repos": [
    {
      "id": "main",
      "name": "主技能仓库",
      "url": "https://github.com/user/my-skills-repo",
      "localPath": "D:/Code/my-skills-repo",
      "active": true,
      "addedAt": "2026-07-07T10:00:00+08:00"
    }
  ],
  "tokens": {
    "github": "ghp_xxx",
    "workbuddy": "xxx"
  },
  "settings": {
    "defaultScope": "global",
    "autoBackup": true
  }
}
```

支持多仓库（`repos` 数组），`active` 标记当前打开的仓库。

### 5.2 仓库内 `index.json`

三类内容索引，导入/删除时自动维护，支持手动重建。

```json
{
  "version": 1,
  "updatedAt": "2026-07-07T16:41:00+08:00",
  "skills": [
    {
      "name": "frontend-design",
      "description": "前端设计规范技能",
      "tags": ["frontend", "design"],
      "group": "design-kit",
      "type": "skill",
      "path": "skills/frontend-design/SKILL.md"
    }
  ],
  "prompts": [
    {
      "name": "code-review",
      "description": "代码审查提示词",
      "tags": ["review", "quality"],
      "group": "",
      "type": "prompt",
      "path": "prompts/code-review.md"
    }
  ],
  "mcp": [
    {
      "name": "github-server",
      "description": "GitHub MCP server 配置",
      "tags": ["github", "git"],
      "group": "dev-kit",
      "type": "mcp-config",
      "path": "mcp/configs/github-server.json"
    },
    {
      "name": "my-custom-server",
      "description": "自定义代码型 MCP server",
      "tags": ["custom"],
      "group": "dev-kit",
      "type": "mcp-code",
      "path": "mcp/servers/my-custom-server",
      "metaPath": "mcp/servers/my-custom-server.meta.json"
    }
  ]
}
```

### 5.3 仓库内 `sources.json`

外部源登记（不克隆，只存安装指令）。

```json
{
  "version": 1,
  "updatedAt": "2026-07-07T16:41:00+08:00",
  "sources": [
    {
      "id": "vercel-agent-skills",
      "name": "Vercel Agent Skills",
      "description": "Vercel Labs 官方技能集合",
      "type": "skill",
      "adapter": "vercel-skills",
      "url": "https://github.com/vercel-labs/agent-skills",
      "installCmd": "npx skills add vercel-labs/agent-skills",
      "tags": ["official", "vercel"],
      "addedAt": "2026-07-07T10:00:00+08:00"
    }
  ]
}
```

### 5.4 统一元数据 frontmatter

三类内容共用：

| 字段 | 说明 |
|------|------|
| `name` | 必填，唯一标识 |
| `description` | 必填，简述 |
| `tags` | 数组，分类 |
| `group` | 成套组名，空串=独立条目 |
| `origin` | 可选，远程来源：`{ adapter, url, originalPath, syncedAt, updatable }`。从远程下载到本地的条目带 origin（可改可同步上游）；纯自制无 origin |

- 技能 = `SKILL.md`
- 提示词 = `<name>.md`
- MCP 配置型 = JSON 文件内嵌 frontmatter 头
- MCP 代码型 = 同级 `.meta.json`

---

## 6. 目录结构

### 6.1 管理工具项目（`like-skills/`，当前开发目录）

前后端分离，参考 `cv-switch-web` 的 `frontend/` + `backend/` 结构。全部 TypeScript。

```
like-skills/
├── docs/
│   └── plans/
│       └── 2026-07-07-like-skills-design.md   # 本文档
├── frontend/                          # 前端：Vue 3 + Vite + TS + Tailwind v4 + ax-ui-kit
│   ├── package.json
│   ├── vite.config.ts                 # @vitejs/plugin-vue + @tailwindcss/vite，proxy /api → backend
│   ├── tsconfig.json                  # paths: @/* → ./src/*
│   ├── tsconfig.node.json
│   ├── env.d.ts
│   ├── index.html
│   └── src/
│       ├── main.ts                    # createApp + registerComponents(ax-ui-kit) + Toaster
│       ├── App.vue                    # 布局壳：侧栏导航 + 主内容区 + 顶部状态栏
│       ├── style.css                  # @import tailwindcss + @theme token + 全局样式
│       ├── api.ts                     # 接口封装层（先 console.log 模拟 + mock 数据）
│       ├── components/
│       │   └── ui/                    # ax-ui-kit 组件库（AxButton/AxInput/AxSelect/AxDialog...）
│       └── views/                     # 各页面视图
│           ├── SkillsView.vue         # 技能：卡片网格，按 group 聚合，拖拽导入
│           ├── PromptsView.vue        # 提示词
│           ├── McpView.vue            # MCP（配置型/代码型）
│           ├── SourcesView.vue        # 外部源登记
│           ├── PresetsView.vue        # 预设管理 + 安装弹窗
│           ├── PlatformsView.vue      # 目标平台适配器
│           ├── MarketView.vue         # 市场搜索
│           └── SettingsView.vue       # 仓库连接/token/设置
├── backend/                           # 后台：Node + Fastify + TypeScript
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── server.ts                  # Fastify 入口 + 静态文件服务（生产环境 serve frontend/dist）
│   │   ├── api/                       # REST 路由
│   │   │   ├── skills.ts
│   │   │   ├── prompts.ts
│   │   │   ├── mcp.ts
│   │   │   ├── presets.ts
│   │   │   ├── platforms.ts           # 目标平台 install/export
│   │   │   ├── repo.ts                # git 操作
│   │   │   └── sources.ts
│   │   ├── core/                      # 核心服务
│   │   │   ├── repo.ts                # git 工作区管理（clone/open/switch/只读检测）
│   │   │   ├── importer.ts            # 拖拽导入：解析 zip/文件夹 → 规范化 frontmatter
│   │   │   ├── indexer.ts             # index.json 读写 + 重建索引
│   │   │   ├── presets.ts             # presets.json 读写
│   │   │   └── publisher.ts           # git add/commit/push/pull（push 前 pull --rebase）
│   │   ├── adapters/
│   │   │   ├── source/                # 内容源适配器（进来）
│   │   │   │   ├── base.ts            # SourceAdapter 基类
│   │   │   │   ├── vercel-skills.ts
│   │   │   │   ├── npm-skills.ts
│   │   │   │   └── workbuddy.ts
│   │   │   └── target/                # 目标平台适配器（出去）
│   │   │       ├── base.ts            # TargetAdapter 基类
│   │   │       ├── claude-code.ts
│   │   │       ├── cursor.ts
│   │   │       ├── codex.ts
│   │   │       └── workbuddy.ts
│   │   └── store/
│   │       ├── config.ts              # ~/.like-skills/config.json 读写
│   │       └── local.ts               # 仓库内 state.json/secrets.json 读写
│   └── tests/
├── package.json                       # 根工作区（可选 monorepo scripts）
└── README.md
```

### 6.2 被管理的技能仓库（运行时 clone 到本地工作目录）

```
my-skills-repo/
├── index.json                  # 三类内容索引（提交 git）
├── sources.json                # 外部源登记（提交 git）
├── presets.json                # 成套配置（提交 git）
├── skills/
│   └── <name>/
│       └── SKILL.md            # frontmatter: name/description/tags/group
├── prompts/
│   └── <name>.md               # frontmatter: name/description/tags/group
├── mcp/
│   ├── configs/                # 配置型 MCP
│   │   └── <name>.json         # 一段 mcp 配置 + 元数据头
│   └── servers/                # 代码型 MCP
│       ├── <name>/             # MCP server 代码项目
│       └── <name>.meta.json    # 外部元数据
├── .gitignore                  # 忽略 state.json / secrets.json
├── state.json                  # 本地状态/历史（不提交）
└── secrets.json                # 仓库内密钥（不提交）
```

---

## 7. UI 设计

### 7.1 整体布局

- 左侧固定侧边栏导航
- 右侧主内容区
- 顶部状态栏（当前仓库、git 状态、发布按钮）
- 使用 ax-ui-kit 组件库，**size 统一用 lg 风格**

### 7.2 侧边栏导航

| 页面 | 功能 |
|------|------|
| 技能 | 技能列表/网格，按 group 聚合，拖拽导入，编辑 |
| 提示词 | 提示词列表，同上 |
| MCP | MCP 列表，区分配置型/代码型 |
| 外部源 | sources.json 登记，复制安装指令 |
| 预设 | Preset 管理：组合/编辑/安装到平台 |
| 平台 | TargetAdapter 管理：检测/导出/备份 |
| 市场 | SourceAdapter 搜索，跨平台搜技能 |
| 设置 | 仓库连接、token、全局设置 |

### 7.3 前端 MVP 策略

当前阶段（前端先行）：
- 框架：Vue 3 + Vite + TypeScript + Tailwind v4 + ax-ui-kit，参考 `cv-switch-web/frontend`
- 接口调用统一封装 `src/api.ts`，内部用 `console.log` 模拟，返回 mock 数据
- 不接真后端，先验证 UI 交互和流程
- 全部使用 ax-ui-kit 的 `Ax*` 组件（全局注册），**size 统一 lg**（控件高 28px：`h-7 px-3 py-1.5`）
- 颜色用语义 token（`bg-surface-container-low` 等），间距用 `ax-` 前缀（`gap-ax-sm`/`p-ax-md`），图标用 Material Symbols Outlined

### 7.4 关键交互

**拖拽导入区**：全页面拖拽接收文件夹/zip，自动识别类型，`AxDialog` 弹窗补全元数据，name 冲突弹"覆盖/重命名/取消"。

**Preset 安装弹窗**：`AxDialog` 选预设 → 多选平台（`AxSelect` multiple）→ 选 scope（全局/局部+文件夹路径）→ 勾选备份（`AxSwitch`）→ 确认。接口调用 `console.log` 输出完整参数。

**平台页面**：每个 TargetAdapter 一张卡片，显示检测状态、导出按钮（`AxButton`）、上次备份时间。

---

## 8. 实现任务拆解

### Phase 1：前端骨架（当前重点）

> 前端先行（Vue 3 + Vite + TS + ax-ui-kit），接口用 console.log 模拟，验证 UI 和流程。

#### Task 1.1：frontend 项目初始化

**Files:**
- Create: `frontend/package.json`（依赖：vue、vite、@vitejs/plugin-vue、tailwindcss v4、@tailwindcss/vite、@floating-ui/vue、@vueuse/core、material-symbols、@fontsource/geist、@fontsource/jetbrains-mono、vue-sonner）
- Create: `frontend/vite.config.ts`（plugin vue + tailwindcss，proxy `/api` → backend:3120）
- Create: `frontend/tsconfig.json` + `tsconfig.node.json`（paths `@/*`）
- Create: `frontend/index.html`、`frontend/env.d.ts`
- Copy: ax-ui-kit 组件 → `frontend/src/components/ui/`

**Steps:**
1. 创建 `frontend/` 目录与配置文件
2. 拷贝 ax-ui-kit 组件到 `src/components/ui/`（含 `index.ts` registerComponents）
3. 创建 `src/style.css`（`@import "tailwindcss"` + `@theme` token + 全局样式，参考 cv-switch-web）
4. 创建 `src/main.ts`（createApp + registerComponents + Toaster 挂载）
5. `pnpm install` 后 `pnpm dev` 验证空白页可起

#### Task 1.2：布局壳 + API 模拟层

**Files:**
- Create: `frontend/src/App.vue`（侧栏导航 `w-60` + 主内容区 + 顶部状态栏）
- Create: `frontend/src/api.ts`（所有接口封装，console.log + mock 数据）

**Steps:**
1. App.vue 侧栏：8 个导航项（技能/提示词/MCP/外部源/预设/平台/市场/设置），激活态 `scale-[0.98]` + FILL=1
2. 顶部状态栏：当前仓库名 + git 状态 + 发布按钮
3. 主内容区：动态组件切换（按当前路由渲染 views/*）
4. api.ts 封装：listSkills/listPrompts/listMcp/listSources/listPresets/listPlatforms/search/install/publish 等，全部 console.log + 返回 mock
5. 验证导航切换

#### Task 1.3：技能/提示词/MCP 视图

**Files:**
- Create: `frontend/src/views/SkillsView.vue`、`PromptsView.vue`、`McpView.vue`

**Steps:**
1. SkillsView：卡片网格，按 group 分组聚合，每卡片 name/desc/tags + origin 来源标记
2. PromptsView：同上结构
3. McpView：区分配置型/代码型，不同图标标识
4. 每项"编辑/删除"操作（console.log）
5. 拖拽导入区 + `AxDialog` 补全元数据 + name 冲突弹窗

#### Task 1.4：外部源 + 市场视图

**Files:**
- Create: `frontend/src/views/SourcesView.vue`、`MarketView.vue`

**Steps:**
1. SourcesView：表格列出 sources.json，"复制安装指令"按钮，添加表单（`AxDialog`）
2. MarketView：选 SourceAdapter（`AxSelect`）→ 搜索框 → 结果列表 → 安装按钮（弹窗选 mode：local/remote）

#### Task 1.5：预设视图

**Files:**
- Create: `frontend/src/views/PresetsView.vue`

**Steps:**
1. Preset 列表（区分 manual/export 来源标记）
2. 新建预设：从仓库选技能/MCP/提示词组合（`AxSelect` multiple）
3. 安装弹窗：多选平台 + scope + 备份开关（`AxSwitch`）

#### Task 1.6：平台视图

**Files:**
- Create: `frontend/src/views/PlatformsView.vue`

**Steps:**
1. TargetAdapter 卡片网格，显示检测状态
2. 每卡片：导出按钮（选 scope）+ 显示上次备份时间
3. 安装时的"自动生成导出"选项联动

#### Task 1.7：设置视图

**Files:**
- Create: `frontend/src/views/SettingsView.vue`

**Steps:**
1. 仓库连接列表（多仓库）、添加/切换、token 输入
2. 全局设置（默认 scope、自动备份开关）

### Phase 2：后台 + 核心服务（TypeScript）

> `backend/` 目录，Node + Fastify + TS。

#### Task 2.1：backend 项目初始化（package.json/tsconfig/Fastify server + 静态文件服务 frontend/dist）
#### Task 2.2：store/config.ts（~/.like-skills/config.json 读写）
#### Task 2.3：core/repo.ts（simple-git，clone/open/switch/status/只读检测）
#### Task 2.4：core/indexer.ts（index.json 读写 + 重建索引）
#### Task 2.5：core/importer.ts（解析 zip/文件夹 → 规范化 frontmatter）
#### Task 2.6：core/presets.ts（presets.json 读写）
#### Task 2.7：core/publisher.ts（git add/commit/push，push 前 pull --rebase）
#### Task 2.8：api/ REST 路由层（skills/prompts/mcp/presets/platforms/repo/sources）
#### Task 2.9：前端 api.ts 从 mock 切换到真实 /api 调用

### Phase 3：适配器实现（TypeScript）

#### Task 3.1：SourceAdapter 基类 + 注册机制（adapters/source/base.ts）
#### Task 3.2：VercelSkillsAdapter / NpmSkillsAdapter / WorkBuddyAdapter
#### Task 3.3：TargetAdapter 基类（adapters/target/base.ts）
#### Task 3.4：claude-code / cursor / codex / workbuddy 适配器

### Phase 4：完善

#### Task 4.1：拖拽导入完整流程（前端 + 后端 + 落地）
#### Task 4.2：Preset 安装多平台流程
#### Task 4.3：平台导出/备份流程
#### Task 4.4：发布同步（push/pull 冲突处理）+ 他人仓库只读/fork
#### Task 4.5：npm 打包发布（backend 发 npm，生产 serve frontend/dist）

---

## 9. 关键流程

### 9.1 首次启动连接仓库

```
启动 → 读 ~/.like-skills/config.json
  ├─ 有仓库连接 → 打开 active 仓库 → 检查 index.json → 进主界面
  └─ 无仓库连接 → 引导输入 URL+本地路径
       ├─ 远端已存在 → git clone
       └─ 远端不存在 → git init + 创建 index/sources/presets.json + 首次 push
       → 保存连接到 config.json → 进主界面
```

### 9.2 拖拽导入自制技能

```
拖文件夹/zip → 解析识别类型(SKILL.md/.md/.json/代码)
→ name 用目录名 → 弹窗填 desc/tags/group
→ name 冲突? → 覆盖/重命名/取消
→ 写 skills/<name>/SKILL.md → 更新 index.json
→ (可选) git add/commit/push
```

### 9.3 平台搜索安装

```
市场页选 SourceAdapter → search(query) → 结果列表
→ 点安装 → 选 mode(local/remote/auto)
→ adapter.install(id, {mode})
→ 返回 type:
   ├─ local  → 落地文件 + 写 index.json(远程下载的带 origin,可同步上游)
   └─ remote → 写 sources.json
→ 列表刷新(UI 只显示一个,本地条目优先,不重复)
```

**local 带 origin**：下载远程 skill 到本地管理，内容可改，保留 origin（远程来源）。UI 技能页只显示这一个本地条目（带"来源"标记 + "同步更新"按钮），不会同时在 sources.json 重复显示。

### 9.4 Preset 安装到平台

```
选预设 → 选目标平台(多选) → 选 scope(global/local+文件夹)
→ 全局时勾选"备份" + 可选"自动生成导出"
→ 对每平台: installPreset(preset, {scope, projectDir, backup})
   ├─ backup=true → 先 exportPreset → 存为备份 preset(source=export)
   └─ 遍历 preset.items 按平台规则安装
→ 完成
```

### 9.5 发布同步

```
点发布 → git add → commit(自动 message) → push
→ push 冲突? → pull --rebase → 仍冲突则提示手动解决
```

### 9.6 他人仓库管理（只读 + fork）

```
打开仓库 → 检测 git remote 是否为自己所有
  ├─ 自己的 → 可写模式（正常 add/commit/push）
  └─ 他人的 → 只读模式:
       ├─ 可查看/搜索/导出/安装到平台
       ├─ 不可 add/commit/push
       └─ 想改 → 一键 fork:
            git fork(remote) → clone 自己的 fork → 切可写模式
```

---

## 10. 设计决策记录

| 决策 | 选择 | 理由 |
|------|------|------|
| 后台语言 | Node + TypeScript | 方便发 npm 库，TS 类型安全 |
| 前端框架 | Vue 3 + Vite + TS + Tailwind v4 + ax-ui-kit | 参考 cv-switch-web，组件化开发 |
| 数据存储 | JSON 文件 | GitHub 可直接查看，透明 |
| 前后端结构 | `frontend/` + `backend/` 分离 | 参考 cv-switch-web，生产 backend serve frontend/dist |
| 配置位置 | `~/.like-skills/config.json` | 独立于仓库，解决鸡生蛋 |
| 多仓库 | 支持 | config 存 repos 数组 |
| 成套分组 | group 字段（非嵌套目录） | 兼容 vercel-skills 扁平扫描 |
| 适配器机制 | 编译期类注册（TS import） | 简单，加源=加文件 |
| install 接口 | 统一 install + type 区分 | 适配器自决落地方式 |
| 两个适配器维度 | SourceAdapter + TargetAdapter | 进/出分离，Preset 衔接 |
| MCP 形态 | 配置型 + 代码型 | 覆盖 JSON 配置和代码项目 |
| 远程 skill 本地化 | local 模式 + origin 字段 | 下载到本地可改，保留来源可同步上游，UI 不重复 |
| 他人仓库 | 只读 + fork 模式 | 他人仓库可看不可改，fork 后可改 |
| UI 尺寸 | ax-ui-kit lg（控件 28px） | 全局统一，所有交互控件等高 |

---

## 执行交接

文档保存于 `docs/plans/2026-07-07-like-skills-design.md`。

当前阶段执行 **Phase 1：前端骨架**：
- 框架 Vue 3 + Vite + TypeScript + Tailwind v4 + ax-ui-kit，参考 `cv-switch-web/frontend`
- ax-ui-kit 组件全局注册，size 统一 lg
- 接口用 `src/api.ts` 的 console.log 模拟 + mock 数据，不接真后端
- 8 个视图：技能/提示词/MCP/外部源/预设/平台/市场/设置
