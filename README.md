# like-skills

一个跨平台的 **AI 技能（Skills）仓库管理与分发工具**，让你像"收藏夹"一样统一管理散落在各个 AI 编程工具里的技能、提示词与 MCP 配置。

## 项目简介

随着 Claude Code、Cursor、Codex、WorkBuddy 等 AI 编码工具普及，每个人的本机都积累了越来越多的 AI 技能（`SKILL.md`）、命令（commands）、规则（rules）、MCP 服务器配置。它们分散在各工具的配置目录中，难以备份、同步与复用。

**like-skills** 提供一个可视化面板，把这些资源统一收进一个 **Git 仓库**（支持私有或公开），并支持：

- **多平台扫描**：一键扫描本机已安装的各 AI 工具，读取其本地的 skills / commands / agents / rules / MCP 配置。
- **导入导出**：将平台资源导入仓库；也可将仓库里的资源安装（export）回各个 AI 工具。
- **内容识别**：拖拽或指定路径，自动识别内容是 Skill、Prompt、MCP 配置还是代码型 MCP（支持 zip 解压递归识别）。
- **仓库管理**：接入任意 Git 仓库（可新建/克隆/Fork），以 `index.json` / `sources.json` / `presets.json` 维护索引。
- **版本合并**：扫描时对同名资源按内容哈希去重，多平台同名技能自动识别多版本。
- **发布同步**：一键 `commit → pull --rebase → push`，并按唯一键自动合并 JSON 冲突。
- **预设（Preset）**：将常用技能组合打包为预设，一键批量安装到多个平台。
- **MCP 调试**：直接调用 MCP server 的 `tools/list` 与 `tools/call`，在线调试工具。

## 技术栈

- **后端**：Fastify + `simple-git`（TypeScript）
- **前端**：Vue 3 + Vite（TypeScript）
- **包管理**：pnpm workspace（backend / frontend / utils）
- **存储**：本地目录 `~/.like-skills/`（配置、仓库、备份）

## 快速开始

```bash
pnpm install

# 启动后端（默认端口 3121）
pnpm dev:backend

# 启动前端
pnpm dev:frontend

# 或一键构建
pnpm build && pnpm start
```

浏览器访问前端地址即可进入管理面板。

## 目录结构

```
backend/     Fastify 后端（API、仓库、导入、发布、平台适配器）
frontend/    Vue 3 前端面板
utils/       公共工具库
bin/         CLI 入口（like-skills start / stop / serve）
```

## 界面预览

### 设置页

![设置](images/设置.png)

### 主页

![主页](images/主页.png)
