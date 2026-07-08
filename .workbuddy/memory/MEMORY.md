# like-skills 项目记忆

## 项目概述
like-skills：AI 技能仓库管理系统。统一管理 skills/prompts/mcp，支持从多平台获取、组合成 Preset、一键安装到多个 AI 平台，通过 git 仓库发布。兼容 vercel-labs/skills 的 `npx skills add`。

## 技术栈
- 前后端分离，参考 `D:\Code\Git\cv-switch-web` 的 frontend/backend 结构
- 后台：Node.js + Fastify + TypeScript（发 npm）
- 前端：Vue 3 + Vite + TypeScript + Tailwind CSS v4（@tailwindcss/vite）+ ax-ui-kit（size=lg）
- 存储：JSON 文件（不用 SQLite）
- git：simple-git

## 核心架构
- 两个适配器维度：
  - SourceAdapter（进来）：search/list/install，install 返回 type:'local'/'remote' 区分写 index.json 还是 sources.json
  - TargetAdapter（出去）：installPreset/exportPreset，装到 claude-code/cursor/codex/workbuddy
  - Preset（成套配置）衔接两者
- 存储三层：
  - `~/.like-skills/config.json`：仓库连接/token/设置（独立于仓库）
  - 仓库内提交 git：index.json/sources.json/presets.json + 内容
  - 仓库内 gitignore：state.json/secrets.json

## 数据结构
- 统一元数据 frontmatter：name/description/tags/group
- MCP 两形态：配置型(mcp/configs/<name>.json) + 代码型(mcp/servers/<name>/ + .meta.json)
- group 字段方式（非目录嵌套），兼容 vercel-skills 扁平扫描

## 设计文档
- `docs/plans/2026-07-07-like-skills-design.md`：v1 原始设计（已评审，有缺口）
- `docs/plans/2026-07-07-like-skills-design-v2.md`：v2 完整设计（基于调研补全所有缺口，当前权威）

## v2 关键决策（2026-07-07 调研后确定）
- **与 vercel-skills 定位**：超集。skill 安装优先委托 `npx skills add`（降级自实现），MCP/prompts/仓库管理自实现
- **仓库 clone 位置**：统一 `~/.like-skills/repos/<id>/`，config 不存 localPath（跨机器可同步）
- **唯一键** = type + name（同类型唯一，跨类型可重名）
- **版本追踪**：version + contentHash + origin.upstreamHash（检测漂移和上游更新）
- **备份结构**：presets.json 存索引 + backups/ 目录存快照（gitignore，本地态），可真正恢复
- **token 安全**：优先系统 keychain，降级明文+警告
- **各平台配置契约**（调研确认）：
  - claude-code：skills `~/.claude/skills/`，MCP JSON(`.mcp.json`/`~/.claude.json`)，无独立 prompts→转 commands
  - cursor：skills `~/.cursor/skills/`，rules 必须 `.mdc`，MCP `mcp.json`
  - codex：skills `~/.agents/skills/`（非 .codex），MCP 是 **TOML**(`config.toml`)，prompts→AGENTS.md
  - workbuddy：skills `~/.workbuddy/skills/`，MCP `mcp.json`
- **JSON 冲突合并**：按唯一键合并，保留 updatedAt 较新；提供重建索引兜底
- **他人仓库判断**：GitHub API 比对 owner，仅支持 GitHub fork
- **installPreset 回滚**：维护写入列表，失败逆序回滚 + 恢复备份
- **monorepo**：pnpm workspace

## 开发阶段
- **Phase 0（已完成）**：核心链路 TS 测试，utils/ 下 5 模块 + 13 test 全通过
- Phase 1：前端骨架（下一步，ax-ui-kit lg，接口 console.log 模拟）
- Phase 2：Node 后台 + 核心服务
- Phase 3：适配器实现（含 vercel-skills 委托）
- Phase 4：完善发布同步
- v2 文档 §14 全部确认，无遗留
