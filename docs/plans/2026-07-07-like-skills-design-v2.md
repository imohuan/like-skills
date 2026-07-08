# Like-Skills 技能仓库管理系统 设计与实现计划 v2

> **版本说明：** 本文是 v2，基于 v1 评审 + 各平台真实配置体系调研 + 用户决策确认重写。v1 的问题（平台路径缺失、备份结构空洞、定位模糊等）已全部补为明确契约。§14 的 6 项待确认问题已全部由用户拍板。
> **For 实现：** 使用 executing-plans 逐任务执行；UI 使用 ax-ui-kit（size=lg）。

---

## 0. 一句话定位

**like-skills 是 vercel-labs/skills 的超集管理工具：** vercel-skills 只管"把 skill 文件装到各 agent 目录"，like-skills 在此之上增加 **MCP 配置 + 提示词 + Preset 成套组合 + git 仓库版本管理 + 多平台一键分发**。skill 安装由各 TargetAdapter 自决（委托 vercel-skills 或自实现），MCP/prompts 由 like-skills 自行实现。

---

## 1. 项目概述

### 1.1 解决什么问题

AI 项目中技能、MCP、提示词越来越多，分散在各平台。本系统统一管理：

- **收集**：从 vercel-skills / npm / workbuddy 搜索下载，或拖拽导入自制
- **组织**：统一元数据（name/description/tags/group/version），三类内容一个仓库
- **组合**：技能+MCP+提示词组合成 Preset（成套配置）
- **分发**：一键把 Preset 安装到多个 AI 平台（全局/局部），安装前可备份
- **发布**：git push 发布到 GitHub，他人可 `npx skills add` 安装，或 clone 后用本软件只读管理

### 1.2 与 vercel-labs/skills 的定位关系（战略决策）

vercel-labs/skills（下称 vercel-skills）实测支持 70+ agent，核心能力是把 `SKILL.md` 装到各 agent 的 skills 目录（symlink/junction/copy + canonical 中转 + lock 文件）。它**只管 skill 文件，不管 MCP、不管 prompts、不管仓库管理、不管成套组合**。

like-skills 的定位决策：

| 能力 | 谁负责 | 说明 |
|------|--------|------|
| skill 安装到 agent 目录 | **各 TargetAdapter 自决** | 根据目标平台特性选择：委托 `npx skills add` 或直接 copy/symlink；两种方式对用户透明 |
| MCP 配置安装 | **like-skills 自行实现** | vercel-skills 不管 MCP |
| prompts 安装 | **like-skills 自行实现** | 各平台 prompts 概念不同，需平台特定映射（目标形式可配置，见 §3.5） |
| Preset 成套组合 | **like-skills 独有** | vercel-skills 无此概念 |
| 仓库管理 + git 发布 | **like-skills 独有** | vercel-skills 是纯安装器 |
| skill 搜索（市场） | **like-skills 封装** | 复用 vercel-skills 的 `find` 或自建索引 |

**大白话：** vercel-skills 是个很好的"skill 搬运工"，我们不重造它的轮子，而是在它搬不了的地方（MCP、prompts、成套组合、仓库管理）做加法。skill 安装是委托还是自己干，由每个平台适配器根据自己情况定。

### 1.3 兼容性要求（双向）

**必须双向兼容 vercel-skills：**

1. **发出的仓库能被 `npx skills add` 安装**：
   - skill 放 `skills/<name>/SKILL.md`（扁平）或 `skills/<category>/<name>/SKILL.md`（分类，最多 2 层）
   - SKILL.md frontmatter 必填 `name` + `description`（字符串）
   - 根目录额外的 `index.json`/`sources.json`/`presets.json`/`mcp/`/`prompts/` 不影响 vercel-skills 扫描（它只扫 skills 目录，忽略其他）
2. **别人用 vercel-skills 纯结构建的仓库（无 index.json）能被 like-skills 打开**：
   - 首次打开时自动"重建索引"：扫描 `skills/` 目录，为每个含 SKILL.md 的目录生成 index.json 条目
   - 无 frontmatter 的 SKILL.md 用目录名作 name，description 留空待补
   - 进入只读模式（无 sources.json/presets.json 时按需创建空结构）

---

## 2. 核心架构

```
┌─────────────────────────────────────────────────────┐
│  本地系统                                            │
│  ┌──────────────┐  /api   ┌──────────────────────┐   │
│  │ 浏览器前端    │ ──────► │ Node+TS 后台 (npm)   │   │
│  │ Vue3+Vite+TS │         │ bin/server.mjs 启动   │   │
│  │ Tailwind v4   │         │ HTTP API + 核心服务   │   │
│  │ + ax-ui-kit   │         │ + 扩展层 source/target│   │
│  └──────────────┘         └──────────────────────┘   │
│  ┌─────────────┐  ┌──────────────────────────┐       │
│  │ git 工作区   │  │ ~/.like-skills/ (软件本地)│       │
│  │ (clone的仓库)│  │ config.json/repos/backups│       │
│  └──────┬──────┘  └──────────────────────────┘       │
└─────────┼───────────────────────────────────────────┘
          │ git push/pull
┌─────────▼──────────┐  ┌─────────────┐
│  GitHub 技能仓库    │  │ 外部内容源   │
│  + index/sources/   │  │ vercel/npm/ │
│    presets.json     │  │ workbuddy   │
└─────────────────────┘  └──────┬──────┘
                                │
                         SourceAdapter(进) → 仓库 → Preset(组合) → TargetAdapter(出)
                                                                → claude-code/cursor/codex/workbuddy
```

### 2.1 存储分层

| 位置 | 内容 | 提交 git | 说明 |
|------|------|---------|------|
| `~/.like-skills/config.json` | 仓库连接列表、平台 token（见 §9 安全）、全局设置 | 否 | 软件本地，独立于仓库 |
| `~/.like-skills/repos/<id>/` | 仓库 clone 的统一存放目录 | 否 | 见 §2.2 |
| `~/.like-skills/backups/<preset-id>/` | 平台配置备份快照（备份 preset 的实际文件内容） | 否 | 软件本地，与仓库无关，见 §6.1 |
| 仓库内 | `index.json`、`sources.json`、`presets.json`、内容文件、`.meta.json` | 是 | GitHub 可直接查看 |
| 仓库内 gitignore | `state.json`（运行历史）、`secrets.json`（仓库内密钥） | 否 | 本地运行态 |

### 2.2 仓库 clone 到哪

**统一存放在 `~/.like-skills/repos/<repo-id>/`**，不采用用户手填路径。

理由：
- 用户手填路径会导致 config.json 跨机器同步时路径失效（Windows `D:/` vs Mac `/Users/`）
- 统一存放便于清理、迁移、多机同步（config.json 只存 repo-id，每台机器自动 clone 到本地统一目录）
- config.json 不再存 `localPath`，改为运行时从 `~/.like-skills/repos/<id>/` 解析

config.json 的 repo 条目：
```json
{ "id": "main", "name": "主技能仓库", "url": "https://github.com/user/my-skills", "active": true, "addedAt": "..." }
```

---

## 3. 平台配置契约（核心章节）

**这是 v1 完全缺失的部分。** 下面是四个内置 TargetAdapter 的完整契约——路径、格式、安装规则、降级策略，全部基于官方文档调研确定。

### 3.1 各平台路径与格式总表

| 平台 | 全局 skills 目录 | 项目 skills 目录 | MCP 配置文件 | MCP 格式 | prompts 落地方式 |
|------|-----------------|-----------------|------------|---------|----------------|
| **claude-code** | `~/.claude/skills/`（Win: `%USERPROFILE%\.claude\skills`） | `<project>/.claude/skills/` | 项目 `.mcp.json` / 用户 `~/.claude.json` | JSON | commands / agent / skill（可配置，见 §3.5） |
| **cursor** | `~/.cursor/skills/` | `<project>/.cursor/rules/`(.mdc) 或 `.agents/skills/`(universal) | 项目 `.cursor/mcp.json` | JSON | rules(.mdc) |
| **codex** | `~/.agents/skills/` | `<project>/.agents/skills/` | `~/.codex/config.toml` / 项目 `.codex/config.toml` | **TOML** | AGENTS.md（项目根/`~/.codex/`） |
| **workbuddy** | `~/.workbuddy/skills/` | `<project>/.workbuddy/skills/` | `~/.workbuddy/mcp.json` | JSON | 封装为 skill |

> **环境变量影响：** claude-code 受 `CLAUDE_CONFIG_DIR` 影响；codex 受 `CODEX_HOME` 影响。TargetAdapter.detect() 必须先读这些环境变量再拼路径。

### 3.2 内容类型 → 平台能力映射

| 内容类型 | claude-code | cursor | codex | workbuddy |
|---------|-------------|--------|-------|-----------|
| **skill** | ✅ `~/.claude/skills/` | ✅ `~/.cursor/skills/` 或转 rules | ✅ `~/.agents/skills/` | ✅ `~/.workbuddy/skills/` |
| **prompt** | ⚠️ 可配置：commands/agent/skill（见 §3.5） | ✅ 转 `.cursor/rules/*.mdc` | ✅ 追加 `AGENTS.md` | ⚠️ 转 skill 封装 |
| **mcp-config** | ✅ 合并 `.mcp.json`/`~/.claude.json` | ✅ 合并 `mcp.json` | ✅ 合并 `config.toml` 的 `[mcp_servers.*]` | ✅ 合并 `mcp.json` |
| **mcp-code** | ✅ 写 mcp 配置 + 提示 `npm install` | ✅ 同左 | ✅ 同左(TOML) | ✅ 同左 |

**降级规则（重要）：** 当某平台不支持某内容类型时，TargetAdapter 必须明确告知用户：
- 优先按配置的目标形式转换（prompt 的 targetForm，见 §3.5）
- 无配置时用平台默认转换规则
- 无法转换时跳过并在结果报告中列出"未安装项 + 原因"，**绝不静默丢弃**

### 3.3 MCP 安装规则（各平台格式不同，必须分别实现）

**claude-code / cursor / workbuddy（JSON 格式）：**
- 读取目标 MCP 配置文件（不存在则创建）
- 按 server name 合并：同名 server **提示冲突**（覆盖/跳过/重命名），不静默改字段
- 优先调用平台原生命令：claude-code 用 `claude mcp add-json`，失败再手动合并 JSON
- 合并后写回，保持 JSON 格式化（2 空格缩进）

**codex（TOML 格式）：**
- 读取 `~/.codex/config.toml`（或项目 `.codex/config.toml`）
- 在 `[mcp_servers.*]` 表下追加/合并 server 配置
- 用 TOML 写入库（如 `smol-toml`，与 cv-switch-web 同款），避免手写字符串拼接出错
- stdio 型：`command`/`args`/`env`/`cwd`；http 型：`url`/`http_headers`

### 3.4 skill 安装策略（各 TargetAdapter 自决）

**决策权在各 TargetAdapter**，根据目标平台特性选择：

- **委托 vercel-skills**：调 `npx skills add <source> --skill <name> --agent <platform> [-g]`，获得 symlink/junction/copy + canonical + lock 完整机制。前提：用户已装 vercel-skills 且该平台被支持
- **自实现**：直接 copy/symlink skill 目录到目标平台 skills 目录。适用：用户没装 vercel-skills，或想轻量安装

各适配器在 `installSkill()` 内自行检测 `npx skills --version` 并选择路径。两种方式对用户透明，结果一致：skill 出现在目标平台 skills 目录。

> **用户决策：** "Skill 安装依赖于 vercel-skills 也可以自实现，根据目标平台来进行实现。"——不强制全局委托，各平台适配器自己定。

### 3.5 prompt 安装的目标形式（可配置）

**用户决策：** "prompt 可以转为 commands 也可以配置成 agent，这个提示词也需要对应的配置的，你可以在导出规则中（平台规则自定义处理）。"

prompt 安装到平台时，**目标形式可配置**。每个平台支持的形式不同：

| 平台 | 支持的 targetForm | 默认 |
|------|------------------|------|
| claude-code | `commands`（`.claude/commands/<name>.md` slash 命令）/ `agent`（`.claude/agents/`）/ `skill`（封装成 skill） | `commands` |
| cursor | `rules`（`.cursor/rules/<name>.mdc`） | `rules` |
| codex | `agents-md`（追加 `AGENTS.md` 段落） | `agents-md` |
| workbuddy | `skill`（封装成 skill） | `skill` |

**配置方式：**
- Preset 的 prompt 条目可带可选 `targetForm` 字段（见 §4.4），指定该 prompt 在各平台的目标形式
- 安装弹窗中可选 targetForm（默认用平台默认值）
- TargetAdapter 暴露 `supportedPromptForms()` 和 `defaultPromptForm()`，供 UI 展示可选项
- 无 targetForm 时用平台默认转换规则

**转换规则（平台规则自定义）：** 每种 targetForm 有对应的转换逻辑，由各 TargetAdapter 实现。例如 prompt → claude-code commands 时，生成带 frontmatter 的 markdown 文件；→ agent 时，生成 agent 配置格式。这些规则在适配器内定义，可扩展。

---

## 4. 数据结构

### 4.1 管理工具本地 `~/.like-skills/config.json`

```json
{
  "version": 1,
  "repos": [
    {
      "id": "main",
      "name": "主技能仓库",
      "url": "https://github.com/user/my-skills",
      "active": true,
      "addedAt": "2026-07-07T10:00:00+08:00"
    }
  ],
  "tokens": {
    "github": { "store": "keychain", "value": null },
    "workbuddy": { "store": "keychain", "value": null }
  },
  "settings": {
    "defaultScope": "global",
    "autoBackup": true
  }
}
```

**安全（见 §9）：** token 优先存系统密钥库（`store: "keychain"`，value 为 null）。降级模式 `store: "plaintext"` 才存明文 value（并提示风险）。

### 4.2 仓库内 `index.json`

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
      "path": "skills/frontend-design/SKILL.md",
      "version": "1.2.0",
      "contentHash": "sha256:abc123...",
      "origin": {
        "adapter": "vercel-skills",
        "url": "https://github.com/vercel-labs/agent-skills",
        "originalPath": "skills/frontend/SKILL.md",
        "upstreamHash": "tree-sha-xxx",
        "syncedAt": "2026-07-07T10:00:00+08:00",
        "updatable": true
      }
    }
  ],
  "prompts": [ /* 同结构，type: "prompt" */ ],
  "mcp": [
    {
      "name": "github-server",
      "description": "GitHub MCP server",
      "tags": ["github"],
      "group": "dev-kit",
      "type": "mcp-config",
      "path": "mcp/configs/github-server.json",
      "version": "1.0.0",
      "contentHash": "sha256:def456..."
    },
    {
      "name": "my-custom-server",
      "type": "mcp-code",
      "path": "mcp/servers/my-custom-server",
      "metaPath": "mcp/servers/my-custom-server.meta.json",
      "version": "0.3.1",
      "contentHash": "sha256:ghi789..."
    }
  ]
}
```

**字段说明：**
- `version`：语义化版本（可选，自制默认 "0.1.0"）
- `contentHash`：内容 SHA-256，**导入/修改时自动计算**，用于检测内容漂移和 Preset 引用完整性
- `origin.upstreamHash`：远程来源的上游 tree SHA，用于"同步更新"时判断上游是否有新版本

### 4.3 仓库内 `sources.json`（外部源登记，同 v1）

```json
{
  "version": 1,
  "sources": [
    {
      "id": "vercel-agent-skills",
      "name": "Vercel Agent Skills",
      "type": "skill",
      "adapter": "vercel-skills",
      "url": "https://github.com/vercel-labs/agent-skills",
      "installCmd": "npx skills add vercel-labs/agent-skills",
      "tags": ["official"],
      "addedAt": "2026-07-07T10:00:00+08:00"
    }
  ]
}
```

### 4.4 仓库内 `presets.json`

```json
{
  "version": 1,
  "presets": [
    {
      "id": "frontend-kit",
      "name": "前端开发套件",
      "description": "前端项目常用技能+MCP+提示词",
      "tags": ["frontend"],
      "repoId": "main",
      "items": [
        { "type": "skill", "name": "frontend-design", "version": "1.2.0", "contentHash": "sha256:abc123..." },
        { "type": "mcp", "name": "github-server", "version": "1.0.0", "contentHash": "sha256:def456..." },
        { "type": "prompt", "name": "code-review", "version": "1.0.0", "contentHash": "sha256:fff000...", "targetForm": "commands" }
      ],
      "source": "manual",
      "platform": "",
      "scope": "",
      "createdAt": "2026-07-07T17:00:00+08:00",
      "updatedAt": "2026-07-07T17:00:00+08:00"
    },
    {
      "id": "backup-claude-20260707",
      "name": "Claude Code 配置备份",
      "source": "export",
      "platform": "claude-code",
      "scope": "global",
      "items": [
        { "type": "skill", "name": "old-skill", "version": "1.0.0", "contentHash": "sha256:old111" },
        { "type": "mcp", "name": "old-mcp", "version": "0.9.0", "contentHash": "sha256:old222" }
      ],
      "backupDir": "~/.like-skills/backups/backup-claude-20260707",
      "createdAt": "2026-07-07T17:05:00+08:00"
    }
  ]
}
```

**关键点：**
- `items` **不为空**——备份 preset 必须装满真实条目（v1 的空 items 是假备份）
- 每个 item 带 `version` + `contentHash`，引用时记录快照，检测漂移
- prompt 条目可带 `targetForm`（见 §3.5），指定安装到各平台的目标形式
- `backupDir`：备份的实际文件内容存到**软件本地** `~/.like-skills/backups/<preset-id>/`（不进仓库、不随 git 走），presets.json 只存索引
- `repoId`：preset 绑定所属仓库（见 §4.7）

### 4.5 统一元数据 frontmatter

| 字段 | 必填 | 说明 |
|------|------|------|
| `name` | 是 | 唯一标识（同 type 内唯一，见 §4.6） |
| `description` | 是 | 简述 |
| `tags` | 否 | 数组，分类 |
| `group` | 否 | 成套组名，空串=独立条目 |
| `version` | 否 | 语义化版本，默认 "0.1.0" |
| `origin` | 否 | 远程来源（仅远程下载的条目有） |

> **兼容注意：** vercel-skills 只认 `name`+`description`，多余的 `tags`/`group`/`version` 字段它忽略不报错。但 codex 的 Eve agent 会剥离非 description/license/metadata 的 frontmatter 字段——装到 Eve 会丢自定义字段，这是平台限制。

### 4.6 唯一性规则

- **唯一键 = `type` + `name`**
- 同 type 内 name 必须唯一（两个 skill 不能同名）
- 跨 type 可重名（skill "code-review" 和 prompt "code-review" 可共存）
- 拖拽导入冲突检测：按 `type+name` 查重
- Preset 引用解析：`{ type, name }` 唯一定位条目

### 4.7 多仓库规则（用户确认：切换，不共享）

**多仓库 = 多项目切换，各自独立，不共享内容。**

- **Preset 绑定创建时的 repoId**，items 只能引用**同仓库**条目
- 切换仓库时只显示该仓库的 preset 和内容，互不干扰
- **不支持跨仓库组合 Preset**（若需跨仓组合，用户可把所需内容导入同一仓库）
- 多仓库的价值：在一个界面切换管理多个独立仓库，像 IDE 切换项目一样

### 4.8 引用完整性

Preset 安装时检测 items 引用：

| 情况 | 处理 |
|------|------|
| 条目存在且 contentHash 一致 | 正常安装 |
| 条目存在但 contentHash 不一致（内容已变更） | **提示用户**："该条目自 Preset 创建后已被修改，是否安装当前版本？" |
| 条目不存在（被删除/改名） | **跳过并报告**："引用的 xxx 已不存在"，不中断整体安装 |

---

## 5. 两个适配器维度

### 5.1 SourceAdapter（内容源适配器 — 进来）

```typescript
interface SourceAdapter {
  contentType: 'skill' | 'mcp' | 'prompt'
  name: string
  async search(query: string, opts?): Promise<SearchResult[]>
  async list(opts?): Promise<SearchResult[]>
  async install(id: string, opts: { mode: 'local'|'remote'|'auto' }): Promise<
    | { type: 'local', entry: IndexEntry, files: FileSpec[] }  // 写 index.json + 落地文件
    | { type: 'remote', source: SourceEntry }                  // 写 sources.json
  >
}
```

**local → remote 转换：** 若用户先 remote 登记后又 local 下载同名条目，自动从 sources.json 移除该登记（避免重复显示）。反向：local 条目删除时不自动转 remote。

### 5.2 TargetAdapter（目标平台适配器 — 出去）

```typescript
interface TargetAdapter {
  name: string          // 'claude-code' | 'cursor' | 'codex' | 'workbuddy'
  label: string

  async detect(): Promise<{ installed: boolean; path?: string }>
  paths(opts: { scope: 'global'|'local', projectDir?: string }): {
    skillDir: string
    mcpConfigPath: string
  }

  // prompt 目标形式（见 §3.5）
  supportedPromptForms(): string[]      // 如 ['commands','agent','skill']
  defaultPromptForm(): string            // 如 'commands'

  // 安装成套配置
  async installPreset(preset: Preset, opts: {
    scope: 'global' | 'local'
    projectDir?: string
    backup: boolean
  }): Promise<InstallReport>

  // 导出现有配置为 preset（备份）
  async exportPreset(opts: {
    scope: 'global' | 'local'
    projectDir?: string
  }): Promise<{ preset: Preset; backupDir: string }>
}

interface InstallReport {
  platform: string
  results: Array<{
    item: { type: string, name: string }
    status: 'installed' | 'skipped' | 'failed' | 'converted'
    message?: string        // 跳过/失败/转换原因
    rollbackPath?: string   // 失败时已回滚的记录
  }>
  backupPresetId?: string   // 若 backup=true，备份 preset 的 id
}
```

### 5.3 各 TargetAdapter 实现契约

**claude-code：**
- detect：`existsSync(CLAUDE_CONFIG_DIR || ~/.claude)`
- paths：global skill=`~/.claude/skills/`，mcp=`~/.claude.json`；local skill=`<proj>/.claude/skills/`，mcp=`<proj>/.mcp.json`
- supportedPromptForms：`['commands', 'agent', 'skill']`，默认 `commands`
- prompt → commands：写 `<proj>/.claude/commands/<name>.md`（slash 命令）
- prompt → agent：写 `.claude/agents/` 配置
- prompt → skill：封装成 SKILL.md
- mcp 安装：优先 `claude mcp add-json`，失败手动合并 JSON
- skill 安装：自决委托 `npx skills add --agent claude-code` 或直接 copy 到 skills 目录

**cursor：**
- detect：`existsSync(~/.cursor)`
- paths：global skill=`~/.cursor/skills/`，mcp=`~/.cursor/mcp.json`；local skill=`<proj>/.agents/skills/`，mcp=`<proj>/.cursor/mcp.json`
- supportedPromptForms：`['rules']`，默认 `rules`
- prompt → rules：写 `<proj>/.cursor/rules/<name>.mdc`（**必须 .mdc，.md 会被忽略**），frontmatter 含 `description`/`globs`/`alwaysApply`
- mcp 安装：合并 `mcp.json` 的 `mcpServers` 对象
- skill 安装：自决委托或直接 copy

**codex：**
- detect：`existsSync(CODEX_HOME || ~/.codex)`
- paths：global skill=`~/.agents/skills/`（**注意是 .agents 不是 .codex**），mcp=`~/.codex/config.toml`；local skill=`<proj>/.agents/skills/`，mcp=`<proj>/.codex/config.toml`
- supportedPromptForms：`['agents-md']`，默认 `agents-md`
- prompt → agents-md：追加到 `AGENTS.md`（项目根）或 `~/.codex/AGENTS.md`（全局），用 frontmatter 段落标记来源
- mcp 安装：**TOML 合并**，用 `smol-toml` 操作 `[mcp_servers.*]` 表
- **项目级安装自动标记信任**（用户确认）：写入 config.toml 的 `[projects."<path>"] trust_level = "trusted"`，否则项目级配置不生效
- skill 安装：自决委托或直接 copy 到 `.agents/skills/`

**workbuddy：**
- detect：`existsSync(~/.workbuddy)`
- paths：global skill=`~/.workbuddy/skills/`，mcp=`~/.workbuddy/mcp.json`
- supportedPromptForms：`['skill']`，默认 `skill`
- prompt → skill：封装为 SKILL.md（workbuddy 无独立 prompt 目录）
- mcp 安装：合并 `mcp.json` 的 `mcpServers` 对象（格式同 claude-code）
- skill 安装：直接 copy 到 `~/.workbuddy/skills/`

---

## 6. Preset 成套配置

### 6.1 备份与恢复（用户确认：备份放软件本地）

**备份位置：** `~/.like-skills/backups/<preset-id>/`（软件本地，不进仓库，不随 git 走）。备份是平台配置的快照，属于本机运行态，跨机器无意义。

**备份流程（exportPreset）：**
1. 扫描目标平台当前配置（skills 目录 + mcp 配置文件 + prompts）
2. 为每个发现的条目生成 index entry（name/type/version/contentHash）
3. 把实际文件内容复制到 `~/.like-skills/backups/<preset-id>/`：
   - `~/.like-skills/backups/<id>/skills/<name>/...`
   - `~/.like-skills/backups/<id>/mcp/<name>.json`
   - `~/.like-skills/backups/<id>/prompts/<name>.md`
4. 生成 preset（source=export，items 装满，backupDir 指向软件本地快照目录）
5. 写入仓库的 presets.json（索引随仓库走，内容在软件本地）

**恢复流程（从备份 preset 写回平台）：**
1. 读 backupDir 下的文件内容
2. 按平台规则写回（skill 复制/symlink、mcp 合并、prompt 按 targetForm 转换）
3. 写回前**再次备份当前配置**（避免恢复操作本身造成丢失）

**大白话：** 备份 = 把平台现有配置连皮带毛存一份到软件本地（`~/.like-skills/backups/`）；恢复 = 把快照写回平台。presets.json 只存索引（随仓库走），实际内容在软件本地备份目录（不进仓库）。

### 6.2 安装流程（含失败回滚）

```
选预设 → 选目标平台(多选) → 选 scope
→ backup=true 时先 exportPreset 备份（存到 ~/.like-skills/backups/）
→ 对每平台 installPreset:
   ├─ 逐条安装（skill/mcp/prompt）
   │   └─ prompt 按 targetForm 转换（无配置用平台默认）
   ├─ 每条记录 InstallReport.results
   ├─ 任一条失败:
   │    ├─ 已安装的条目 → 回滚（删除刚写入的，恢复备份）
   │    └─ 整体标记 failed，继续下一平台（不中断）
   └─ 全部完成 → 汇总报告展示给用户
→ 报告含：成功/跳过/失败/转换 明细 + 备份 preset id
```

**回滚机制：** installPreset 内部维护"已写入文件列表"，失败时逆序删除已写入文件，若备份存在则恢复。MCP 合并失败时恢复原配置文件内容（安装前先读原内容到内存）。

---

## 7. 目录结构

### 7.1 管理工具项目（`like-skills/`）

参考 `D:\Code\Git\cv-switch-web` 的结构与运行模型：

```
like-skills/
├── docs/plans/                          # 设计文档
├── bin/
│   └── server.mjs                       # CLI 入口（start/stop/restart/serve），参考 cv-switch-web/bin/server.mjs
├── frontend/                            # Vue3+Vite+TS+Tailwind v4+ax-ui-kit
├── backend/                             # Node+Fastify+TS
├── package.json                         # 根：bin 字段 + pnpm workspace + scripts
├── pnpm-workspace.yaml
├── start.sh / start.ps1                 # 便捷启动脚本（可选）
└── README.md
```

**运行模型（用户确认：参考 cv-switch-web）：**
- 根 `package.json` 的 `bin` 字段：`"like-skills": "./bin/server.mjs"`
- `npx like-skills start` 后台启动服务（自动关闭旧服务）
- `npx like-skills serve` 前台运行（适合 systemd 托管）
- `npx like-skills stop` 停止服务
- bin/server.mjs 启动 `backend/dist/server.js`，serve `frontend/dist`
- 持久化根目录 `~/.like-skills/`（config.json/repos/backups），支持 `LIKE_SKILLS_ROOT_DIR` 环境变量自定义
- 发布 npm 时 `files` 包含 `bin/` + `backend/dist/` + `frontend/dist/`
- pnpm workspace 管理前后端

### 7.2 被管理的技能仓库（运行时 clone 到 `~/.like-skills/repos/<id>/`）

```
my-skills-repo/
├── index.json          # 三类内容索引（提交）
├── sources.json        # 外部源登记（提交）
├── presets.json        # 成套配置索引（提交，备份内容只存索引）
├── skills/<name>/SKILL.md
├── prompts/<name>.md
├── mcp/
│   ├── configs/<name>.json
│   └── servers/<name>/ + <name>.meta.json
├── .gitignore          # 忽略 state.json/secrets.json
├── state.json          # 本地状态/历史（不提交）
└── secrets.json        # 仓库内密钥（不提交）
```

> 备份快照不在仓库内，在 `~/.like-skills/backups/`（软件本地）。

---

## 8. 关键流程

### 8.1 首次启动连接仓库

```
启动 → 读 ~/.like-skills/config.json
  ├─ 有仓库连接 → 打开 active → 检查 ~/.like-skills/repos/<id>/ 是否存在
  │    ├─ 存在 → 检查 index.json → (无则重建索引) → 进主界面
  │    └─ 不存在 → 重新 clone → 进主界面
  └─ 无仓库连接 → 引导输入 URL
       ├─ 远端已存在 → clone 到 ~/.like-skills/repos/<id>/
       └─ 远端不存在 → git init + 创建 index/sources/presets.json + 首次 push
       → 保存连接 → 进主界面
```

### 8.2 拖拽导入（类型识别规则）

1. 目录含 `SKILL.md` → skill（name 用 frontmatter.name 或目录名）
2. 单个 `.md` 文件含 frontmatter 且无 `SKILL.md` → prompt
3. `.json` 文件含 `mcpServers` 字段 → mcp-config
4. 目录含 `package.json` + MCP server 特征（如 `bin` + `mcp` 关键字）→ mcp-code
5. zip 文件 → 先解压到临时目录，再按上述规则递归识别

冲突处理：`type+name` 冲突 → 弹窗"覆盖/重命名/取消"。

### 8.3 市场搜索安装

同标准流程。local 模式下载后若 sources.json 有同名 remote 登记则移除（见 §5.1）。

### 8.4 发布同步（含冲突策略）

```
点发布 → git add → commit(自动 message) → pull --rebase
  ├─ 无冲突 → push → 完成
  └─ 有冲突 → 冲突处理策略:
       ├─ index.json/presets.json/sources.json 冲突:
       │    采用"按唯一键合并"策略:
       │    - 数组条目按 (type+name) 或 id 去重
       │    - 同键冲突保留 updatedAt 较新的
       │    - 合并后写回，标记"已自动合并"
       └─ 内容文件冲突(skills/xxx/SKILL.md):
            无法自动合并 → 提示用户手动解决，列出冲突文件
```

**JSON 合并策略：** 索引类 JSON 用"按键合并"自动处理；内容文件冲突只能手动。提供"重建索引"作为兜底。

### 8.5 他人仓库只读 + fork

**如何判断仓库是不是自己的：**
- 用 config.tokens.github 调 GitHub API `GET /repos/{owner}/{repo}` 取 `owner.login`
- 与当前认证用户 `GET /user` 的 login 比对
- 一致 → 自己的（可写）；不一致 → 他人的（只读）
- **仅支持 GitHub**（fork 依赖 GitHub API）；非 GitHub 仓库一律可写模式

**fork 流程：**
1. 调 GitHub API `POST /repos/{owner}/{repo}/forks` 创建 fork
2. clone 自己的 fork 到 `~/.like-skills/repos/<new-id>/`
3. 切可写模式

---

## 9. 安全设计

### 9.1 Token 存储

- **优先用系统密钥库**：macOS Keychain / Windows Credential Manager / Linux secret-service
- config.json 只存 `{ store: "keychain", value: null }`
- 降级：系统不支持密钥库时 `store: "plaintext"` 存明文，启动时**显著警告**用户

### 9.2 MCP 代码型安全

- 代码型 MCP server 是可执行代码，安装前**必须展示来源**（adapter + url）并要求用户确认
- 远程下载的 MCP 代码型，安装时提示"该内容将被执行，请确认来源可信"

### 9.3 secrets.json 用途

- 仓库内 MCP 配置需要的 env 变量（API key 等）存 `secrets.json`（gitignore）
- 安装到平台时，从 secrets.json 读 env 值填入平台 MCP 配置
- secrets.json 不提交 git，每台机器各自维护

---

## 10. 缺失功能补全

| 功能 | 设计 |
|------|------|
| **仓库内搜索** | 仓库页顶部搜索框，按 name/description/tags 模糊匹配 |
| **版本管理** | index 条目带 version + contentHash；origin 条目"同步更新"比对 upstreamHash |
| **批量操作** | 列表多选 + 批量删除/批量加入 Preset/批量导出 |
| **Preset 导入导出** | 单个 Preset 可导出为 `.preset.json` 文件分享；导入时校验引用完整性 |
| **编辑能力** | skill/prompt 支持 frontmatter 元数据编辑 + Markdown 内容编辑；MCP 配置用 JSON 编辑器 |
| **错误处理** | 所有写操作返回详细报告，失败可回滚（见 §6.2） |

---

## 11. UI 设计

- 左侧固定侧边栏导航，右侧主内容区，顶部状态栏（当前仓库、git 状态、发布按钮）
- ax-ui-kit 组件库，**size 统一 lg**（控件高 28px）
- 颜色用语义 token，间距用 `ax-` 前缀，图标用 Material Symbols Outlined
- **仓库内搜索框**：每个列表页顶部
- **安装结果报告**：installPreset 完成后弹 AxDialog 展示 InstallReport（成功/跳过/失败明细）
- **prompt targetForm 选择**：安装弹窗中，prompt 条目可选目标形式（下拉，选项来自 `supportedPromptForms()`）
- **冲突提示**：name 冲突、内容漂移、MCP 同名冲突均用 AxDialog 明确提示
- **安全确认**：MCP 代码型安装前 AxDialog 确认来源

---

## 12. 实现任务拆解

### Phase 1：前端骨架（当前重点，接口 mock）

- Task 1.1：frontend 项目初始化（Vue3+Vite+TS+Tailwind v4+ax-ui-kit，参考 cv-switch-web/frontend）
- Task 1.2：布局壳 + API 模拟层（src/api.ts，console.log + mock）
- Task 1.3：技能/提示词/MCP 视图（卡片网格 + 搜索框 + 拖拽导入 + 类型识别）
- Task 1.4：外部源 + 市场视图
- Task 1.5：预设视图（含 prompt targetForm 选择）
- Task 1.6：平台视图（含 supportedPromptForms 展示）
- Task 1.7：设置视图（多仓库切换）
- Task 1.8：安装结果报告视图（InstallReport 展示）

### Phase 2：后台 + 核心服务

- Task 2.1：根项目 + pnpm workspace + bin/server.mjs（参考 cv-switch-web，start/stop/serve）
- Task 2.2：backend 初始化（Fastify + serve frontend/dist）
- Task 2.3：store/config.ts（keychain 优先的 token 存储）
- Task 2.4：core/repo.ts（统一 clone 到 ~/.like-skills/repos/<id>/）
- Task 2.5：core/indexer.ts（含重建索引 + contentHash + 从纯 vercel 结构首次重建）
- Task 2.6：core/importer.ts（§8.2 识别规则）
- Task 2.7：core/presets.ts（含 backupDir 快照管理，存 ~/.like-skills/backups/）
- Task 2.8：core/publisher.ts（JSON 按键合并冲突策略）
- Task 2.9：api/ REST 路由
- Task 2.10：前端 api.ts 切真实 /api

### Phase 3：适配器实现

- Task 3.1：SourceAdapter 基类 + 注册
- Task 3.2：VercelSkillsAdapter / NpmSkillsAdapter / WorkBuddyAdapter
- Task 3.3：TargetAdapter 基类（含 InstallReport + supportedPromptForms）
- Task 3.4：claude-code 适配器（JSON MCP，prompt→commands/agent/skill，skill 自决委托/自实现）
- Task 3.5：cursor 适配器（.mdc rules，mcp.json 合并）
- Task 3.6：codex 适配器（TOML 合并，AGENTS.md，**自动标记信任**）
- Task 3.7：workbuddy 适配器
- Task 3.8：skill 安装的 vercel-skills 委托 + 自实现降级（各适配器内）

### Phase 4：完善

- Task 4.1：备份/恢复完整流程（exportPreset + 软件本地快照）
- Task 4.2：Preset 安装多平台 + 失败回滚
- Task 4.3：发布同步冲突处理（JSON 按键合并）
- Task 4.4：他人仓库只读 + GitHub fork
- Task 4.5：npm 打包发布（bin/ + backend/dist/ + frontend/dist/）

---

## 13. 设计决策记录

| 决策 | 选择 | 理由 |
|------|------|------|
| 与 vercel-skills 关系 | 超集：skill 各平台自决委托/自实现，MCP/prompts/仓库自实现 | 不重造轮子，差异化在 vercel-skills 不管处 |
| skill 安装策略 | 各 TargetAdapter 自决（委托 vercel-skills 或自实现 copy/symlink） | 用户确认：根据目标平台来决定 |
| 仓库 clone 位置 | 统一 `~/.like-skills/repos/<id>/` | 跨机器可同步 config，路径不写死 |
| 备份位置 | 软件本地 `~/.like-skills/backups/` | 用户确认：放软件本地，不进仓库 |
| Token 存储 | 优先系统 keychain | 安全 |
| 唯一键 | type + name | 跨类型可重名，同类型唯一 |
| 多仓库 | 切换不共享，Preset 绑定 repoId | 用户确认：类似多项目切换 |
| 版本追踪 | version + contentHash + upstreamHash | 检测漂移和上游更新 |
| prompt 目标形式 | 可配置 targetForm（commands/agent/rules/agents-md/skill） | 用户确认：平台规则自定义处理 |
| codex 项目级 | 自动标记 trust_level='trusted' | 用户确认：自信任 |
| MCP 冲突 | 同名 server 提示，不静默改 | 避免覆盖用户配置 |
| codex MCP 格式 | TOML（config.toml，smol-toml 库） | 官方格式，非 JSON |
| cursor prompt | .mdc rules | .md 会被忽略 |
| JSON 冲突合并 | 按唯一键合并，保留较新 updatedAt | 大部分情况可自动处理 |
| 他人仓库判断 | GitHub API 比对 owner，仅支持 GitHub | fork 依赖 GitHub |
| 回滚 | installPreset 维护写入列表，失败逆序回滚 | 避免半装状态 |
| 运行模型 | bin/server.mjs + 本地服务（参考 cv-switch-web） | 用户确认：和 cv-switch-web 一样 |
| monorepo | pnpm workspace | 前后端统一管理 |

---

## 14. 已确认决策（原待确认问题，用户已全部拍板）

1. **skill 安装是否强依赖 vercel-skills？** → **不强制。各 TargetAdapter 根据目标平台自决**：委托 `npx skills add` 或自实现 copy/symlink。
2. **多仓库是否禁止跨仓 Preset？** → **禁止。多仓库 = 多项目切换，各自独立，不共享内容。**
3. **prompt 装到 claude-code 的默认行为？** → **可配置。** targetForm 支持 commands/agent/skill，默认 commands。各平台暴露 supportedPromptForms，平台规则自定义处理。
4. **codex 项目级是否自动标记信任？** → **是。** 安装到 codex 项目级时自动写入 `trust_level = "trusted"`。
5. **备份快照放哪？** → **软件本地 `~/.like-skills/backups/`**，不进仓库，和软件本身的 json 放在一起。
6. **运行模型？** → **本地服务**，参考 cv-switch-web：根 package.json 的 bin 指向 `./bin/server.mjs`，`npx like-skills start` 启动，serve frontend/dist。

---

## 执行交接

文档保存于 `docs/plans/2026-07-07-like-skills-design-v2.md`。所有决策已确认，无遗留待确认项。

当前阶段执行 **Phase 1：前端骨架**。确认后即可开始 Task 1.1。
