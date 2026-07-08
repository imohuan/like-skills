# MCP 市场 / 目录站调研

> 调研日期：2026-07-08
> 目的：确认是否存在类似 skills.sh 那样的 MCP 服务器浏览/发现/搜索平台
>
> 结论：**有，而且不止一个，生态挺活跃。**

## 主要 MCP 市场

### 1. mcp.so — 最大的 MCP 市场

- 网址：https://mcp.so
- 自称 "The largest collection of MCP Servers"
- 支持搜索、分类浏览（Servers、Clients、Categories、Tags）
- 分三个区：
  - **Hosted MCP Servers**（托管服务，即远程 MCP）
  - **Official MCP Servers**（官方出品）
  - **Community**（社区贡献）
- 每个服务器都有星级评分、描述、GitHub 链接
- 支持中文界面（https://mcp.so/zh/）

### 2. mcpservers.org — Awesome MCP Servers

- 网址：https://mcpservers.org
- 自称 "Awesome MCP Servers" 目录
- 按分类浏览：Search、Web Scraping、Communication、Productivity、Marketing、Design、Memory、Finance、Development、Database、Cloud Service、File System、Version Control 等
- 有 **Featured**（精选）、**Official**（官方）、**All**（全部）筛选
- 还有 **Remote MCP Servers** 专区（远程托管的 MCP）
- **还有 Agent Skills 专区**（跟 skills.sh 类似的 agent skills 目录！）
- 支持中文等多语言
- 任何人都可以提交自己的 MCP 服务器
- 有广告位（Slim Tools、Cursor 等赞助）

### 3. GitHub 官方仓库

- 网址：https://github.com/modelcontextprotocol/servers
- Anthropic 官方维护的 MCP 服务器列表
- 偏向参考实现和官方示例
- 不是"市场"而是"awesome list"风格

## 与 skills.sh 的对比

| 维度 | skills.sh | mcp.so / mcpservers.org |
|------|-----------|--------------------------|
| 定位 | Skills 市场 | MCP 服务器目录 |
| 内容 | Agent skills | MCP 服务器 |
| 搜索 | ✅ | ✅ |
| 分类浏览 | ✅ | ✅ |
| 社区提交 | ✅ | ✅ |
| 评分/精选 | ✅ | ✅ |
| 多语言 | 英文为主 | 支持中文 |

## 值得注意的发现

1. **mcpservers.org 同时做了 MCP 和 skills 两个目录**——它有一个 `agent-skills` 子目录，等于一个站覆盖了两个品类。

2. **远程 MCP（Remote/Hosted MCP）是一个新趋势**——不像传统 MCP 需要在本地跑，这些是托管在云端的 MCP 服务，直接给一个 URL 就能用。两个市场都有专门的远程 MCP 分区。

3. **竞争格局**——mcp.so 和 mcpservers.org 是直接竞品，功能高度重合，但 mcpservers.org 更成熟（有分类体系、FAQ、多语言、SEO 更好）。

4. **对 like-skills 的参考价值**：
   - MCP 市场的分类体系可以参考（Search、Web Scraping、Communication、Productivity 等）
   - mcpservers.org 的 "Featured / Official / All" 三级筛选模式值得借鉴
   - "Remote MCP" 概念对应 skills 的 "托管/远程 skill" 概念
   - 社区提交 + 审核机制是标配

## 相关链接汇总

| 站点 | URL | 类型 |
|------|-----|------|
| mcp.so | https://mcp.so | MCP 市场 |
| mcpservers.org | https://mcpservers.org | MCP 市场 + Skills 目录 |
| GitHub 官方 | https://github.com/modelcontextprotocol/servers | 官方 awesome list |
| skills.sh | https://skills.sh | Skills 市场（参考对比） |
