# Agent Skills 市场 / 目录站调研

> 调研日期：2026-07-08
> 目的：确认除了 skills.sh 之外，还有哪些 Agent Skills 的浏览/发现/搜索/分享平台
>
> 结论：**Skills 生态正在快速成型，已经有多个专门平台，而且大厂（Anthropic、Microsoft、OpenAI、GitHub、Google、Vercel 等）都在大规模发布 skills。**

## 主要 Skills 平台

### 1. skills.sh — 最早的 Skills 市场

- 网址：https://skills.sh
- 定位：Agent Skills 的发现和分享平台
- 社区驱动，用户提交 skills
- 支持搜索、分类浏览
- 目前是 skills 领域的"品牌"站点

### 2. mcpservers.org/agent-skills — 最大的 Skills 目录（强烈关注！）

- 网址：https://mcpservers.org/agent-skills
- 这是一个 MCP 目录站，但它的 **Agent Skills 专区**是目前内容最丰富的
- 自称 "Agent Skills Library"
- 数据量惊人：
  - Anthropic: **353 skills**
  - OpenAI: **211 skills**
  - GitHub: **376 skills**
  - Microsoft: **670 skills**（！）
  - Cloudflare: **61 skills**
  - Figma: **22 skills**
  - Vercel: **312 skills**
  - Google Workspace: **99 skills**
- 支持按标签筛选：featured、official、development、browser-automation、code-review、testing、web-scraping、research、security 等
- 有视频教程（YouTube 嵌入）
- 支持 ZIP 下载 + 安装说明
- 支持中文等多语言
- 社区可提交（Submit 按钮）

### 3. agentskills.io — Agent Skills 标准/文档站

- 网址：https://agentskills.io
- 定位：**Agent Skills 的标准化文档站**（不是市场，是规范/文档）
- 描述："A standardized way to give AI agents new capabilities and expertise"
- 基于 Mintlify 构建
- 有 Discord 社区（https://discord.gg/MKPE9g8aUy）
- 有 agent-skills 协议支持（`.well-known/agent-skills/index.json`）
- 提供 llms.txt 给 LLM 读取文档索引
- GitHub: https://github.com/agentskills/agentskills

### 4. skillhunt.dev — Product Hunt 风格的 Skills 平台

- 网址：https://skillhunt.dev
- 定位：**"Discover and upvote the best Claude Code skills"**
- **Product Hunt 风格**——投票/排行机制
- 专注 Claude Code skills
- 支持多语言（英文、繁体中文）
- 社区分享 + 发现 + 投票

### 5. skilldirectory.com — Skills 目录

- 网址：https://skilldirectory.com
- 看起来是另一个 skills 目录站（页面加载了 Leaflet 地图，可能有地理位置相关的 skill）

### 6. claudeskills.com — Claude Skills 专区

- 网址：https://claudeskills.com（重定向到 www.claudeskills.com）
- 专注 Claude 生态的 skills

### 7. 跨平台的 Skills 专区

多个非 skills 专属的平台也开了 skills 专区：

| 平台 | Skills 专区 | 说明 |
|------|------------|------|
| PromptBase | /agent-skills | 提示词交易市场也做 skills |
| prompts.chat | /skills | 提示词社区也有 skills 板块 |
| Snack Prompt | AI Agents 板块 | 包含 agent skills |

## 与 skills.sh 的对比

| 维度 | skills.sh | mcpservers.org/agent-skills | skillhunt.dev | agentskills.io |
|------|-----------|---------------------------|---------------|----------------|
| 定位 | 市场 | 目录（内容最丰富） | 投票社区 | 标准文档 |
| 内容量 | 较小 | **极大**（数千 skills） | 中等 | 文档为主 |
| 大厂 skills | 少 | ✅（Anthropic、MS、OpenAI 等） | 少 | 协议标准 |
| 投票机制 | ❌ | ❌ | ✅ Product Hunt 风 | ❌ |
| 下载/安装 | ❌ | ✅ ZIP 下载 | ❌ | ❌ |
| 社区提交 | ✅ | ✅ | ✅ | ❌ |
| 多语言 | 英文 | ✅ 15+ 语言 | ✅ 英文+繁体中文 | 英文 |

## 值得注意的发现

1. **mcpservers.org 的 Agent Skills 目录是目前最大的**——Microsoft 一家就有 670 个 skills，Anthropic 353 个，GitHub 376 个，Vercel 312 个。大厂正在批量生产 skills，这不是小打小闹。

2. **skills.sh 有被超越的风险**——mcpservers.org 的内容量远超 skills.sh，而且有更好的基础设施（多语言、下载、SEO）。skills.sh 的先发优势正在被侵蚀。

3. **agentskills.io 在推动标准化**——他们有 agent-skills 协议（`.well-known/agent-skills/index.json`）、llms.txt 支持、Discord 社区。这是在给 skills 生态建基础设施。

4. **skillhunt.dev 的模式值得关注**——Product Hunt 风格的投票机制，让社区来筛选优质 skills。这是 skills.sh 和 mcpservers.org 都没有的。

5. **Skills 正在成为 AI 生态的"应用商店"**——大厂在大量发布、多个平台在竞争、标准化在推进。这跟早期的 App Store / Chrome Web Store 很像。

6. **对 like-skills 的参考价值**：
   - mcpservers.org 的大厂 skills 聚合模式——如果能聚合 GitHub 上所有大厂的 skills 仓库，内容量一下就上去了
   - skillhunt.dev 的投票机制——社区驱动的内容质量筛选
   - agentskills.io 的标准化方向——skills 需要协议标准，这是 like-skills 可以参与建设的
   - mcpservers.org 的 ZIP 下载 + 安装说明——用户体验闭环

## 相关链接汇总

| 站点 | URL | 类型 |
|------|-----|------|
| skills.sh | https://skills.sh | Skills 市场 |
| mcpservers.org/agent-skills | https://mcpservers.org/agent-skills | Skills 目录（最大） |
| agentskills.io | https://agentskills.io | Skills 标准/文档 |
| skillhunt.dev | https://skillhunt.dev | Skills 投票社区 |
| skilldirectory.com | https://skilldirectory.com | Skills 目录 |
| claudeskills.com | https://claudeskills.com | Claude Skills |
| PromptBase /agent-skills | https://promptbase.com/agent-skills | 交易市场 skills 专区 |
| prompts.chat /skills | https://prompts.chat/skills | 社区 skills 专区 |
| GitHub agentskills | https://github.com/agentskills/agentskills | 开源标准 |
