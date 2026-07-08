# Phase 0：核心链路功能测试计划

> **目标：** 用最小 TS 项目跑通"搜索 skills.sh → 安装 skill 到本地文件夹 → git commit/push"核心链路，验证设计文档的 SourceAdapter + indexer + publisher 逻辑可行。
> **前置：** 设计文档 `docs/plans/2026-07-07-like-skills-design-v2.md`

---

## 技术方案（已验证）

### 1. 搜索：skills.sh API（已实测）
- 端点：`GET https://skills.sh/api/search?q={query}&limit={limit}`
- 返回：
```json
{
  "query": "react",
  "searchType": "fuzzy",
  "skills": [
    { "id": "vercel-labs/agent-skills/vercel-react-best-practices", "skillId": "vercel-react-native-skills", "name": "vercel-react-best-practices", "installs": 530888, "source": "vercel-labs/agent-skills" }
  ],
  "count": 3,
  "duration_ms": 301
}
```
- `source` = `owner/repo` 格式，用于 git clone

### 2. 安装：git clone + 扫描 SKILL.md + 复制到本地
- `git clone --depth=1 https://github.com/{source}` 到临时目录
- 扫描 `skills/<name>/SKILL.md`（扁平）或 `skills/<category>/<name>/SKILL.md`（分类，最多 2 层）
- 复制 skill 目录到目标仓库的 `skills/<name>/`
- 解析 frontmatter 取 name/description，计算 contentHash

### 3. git 操作：脚本封装
- 封装 `git add → commit → push` 为可调用函数/脚本
- 用 simple-git 库（设计文档已定）
- push 前 pull --rebase（设计文档 §8.4）

---

## 项目结构

```
like-skills/
├── backend/
│   ├── package.json          # 依赖：tsx, typescript, simple-git
│   ├── tsconfig.json
│   └── src/
│       ├── types.ts          # 类型：SearchSkill / IndexEntry / IndexFile
│       ├── search.ts         # skills.sh 搜索
│       ├── discover.ts       # 扫描 SKILL.md（discoverSkills 简化版）
│       ├── installer.ts      # clone + 复制 skill 到本地 + 算 hash
│       ├── indexer.ts        # index.json 读写
│       ├── git-ops.ts        # git add/commit/push 封装
│       └── cli.ts            # 端到端测试入口
└── test-repo/                # 测试用本地仓库（git init，gitignore）
    ├── index.json
    └── skills/
```

---

## 编号任务

### Task 0.1：初始化 backend TS 项目
**文件：** `backend/package.json`、`backend/tsconfig.json`、根 `.gitignore`
**内容：**
- package.json：name=like-skills-backend，type=module，依赖 tsx + typescript + simple-git
- tsconfig.json：target ES2022，module ESNext，strict
- 根 .gitignore：忽略 node_modules/、test-repo/（测试仓库）、.like-skills/

**验收：** `cd backend && pnpm install && npx tsx --version` 成功

### Task 0.2：类型定义
**文件：** `backend/src/types.ts`
**内容：**
```typescript
export interface SearchSkill {
  id: string          // "owner/repo/skillName"
  skillId: string
  name: string
  installs: number
  source: string      // "owner/repo"
}

export interface IndexEntry {
  name: string
  description: string
  tags: string[]
  group: string
  type: 'skill' | 'prompt' | 'mcp-config' | 'mcp-code'
  path: string
  version: string
  contentHash: string
  origin?: { adapter: string; url: string; originalPath: string; syncedAt: string; updatable: boolean }
}

export interface IndexFile {
  version: number
  updatedAt: string
  skills: IndexEntry[]
  prompts: IndexEntry[]
  mcp: IndexEntry[]
}
```

**验收：** 类型可被其他模块 import

### Task 0.3：搜索模块
**文件：** `backend/src/search.ts`
**内容：**
- `searchSkills(query: string, limit = 10): Promise<SearchSkill[]>`
- fetch `https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=${limit}`
- 解析返回的 `skills` 数组
- 错误处理：网络错误/非 200 抛出明确错误

**验收：** `searchSkills('react', 3)` 返回 3 条结果，含 name/source/installs

### Task 0.4：发现模块（扫描 SKILL.md）
**文件：** `backend/src/discover.ts`
**内容：**
- `discoverSkills(baseDir: string): Promise<IndexEntry[]>`
- 扫描 `<baseDir>/skills/` 目录：
  - 扁平：`skills/<name>/SKILL.md`
  - 分类：`skills/<category>/<name>/SKILL.md`（最多 2 层）
- 解析每个 SKILL.md 的 frontmatter（name/description）
- 返回 IndexEntry[]（type='skill'，path 相对 baseDir）

**验收：** clone 一个真实仓库后，能扫出其 skills 列表

### Task 0.5：安装模块
**文件：** `backend/src/installer.ts`
**内容：**
- `installSkill(source: string, skillName: string, targetRepoDir: string): Promise<IndexEntry>`
- 流程：
  1. `git clone --depth=1 https://github.com/${source}` 到临时目录（os.tmpdir）
  2. `discoverSkills(tempDir)` 找到指定 skillName
  3. 复制 skill 目录到 `targetRepoDir/skills/<skillName>/`
  4. 解析 frontmatter，计算 contentHash（SKILL.md 内容 SHA-256）
  5. 构造 IndexEntry（带 origin：adapter/source/url/syncedAt/updatable）
  6. 清理临时目录
  7. 返回 entry

**验收：** 安装后 `targetRepoDir/skills/<name>/SKILL.md` 存在，entry 含正确 contentHash

### Task 0.6：索引模块
**文件：** `backend/src/indexer.ts`
**内容：**
- `readIndex(repoDir: string): Promise<IndexFile>` — 读 index.json，不存在返回空结构
- `writeIndex(repoDir: string, index: IndexFile): Promise<void>` — 写 index.json（更新 updatedAt）
- `addSkillEntry(repoDir: string, entry: IndexEntry): Promise<IndexFile>` — 按 name 去重添加到 skills 数组

**验收：** 安装 skill 后 index.json 含该条目，重复安装同名 skill 替换旧条目

### Task 0.7：git 操作模块
**文件：** `backend/src/git-ops.ts`
**内容：**
- `initRepo(repoDir: string): Promise<void>` — git init + 创建空 index.json（首次）
- `commitAll(repoDir: string, message: string): Promise<void>` — git add -A + commit
- `pushWithRebase(repoDir: string, remote?: string, branch?: string): Promise<void>` — pull --rebase + push（无 remote 时跳过，仅本地 commit）
- 可作为脚本调用：`npx tsx src/git-ops.ts commit <dir> <message>`

**验收：** `commitAll` 后 `git log` 有记录；配置 remote 后 `pushWithRebase` 能 push

### Task 0.8：端到端测试入口
**文件：** `backend/src/cli.ts`
**内容：**
命令行交互流程：
```
npx tsx src/cli.ts
→ 搜索：输入关键词 "react"
→ 列出搜索结果（name + installs + source）
→ 选第 1 个
→ 安装到 test-repo/skills/<name>/
→ 更新 test-repo/index.json
→ git commit（message: "feat: add skill <name>"）
→ 打印完整结果
```
也支持参数模式：`npx tsx src/cli.ts search react` / `npx tsx src/cli.ts install <source> <name>`

**验收：** 一条命令跑通搜索→安装→索引→提交全链路

---

## 测试方式

```bash
# 1. 安装依赖
cd backend && pnpm install

# 2. 初始化测试仓库
npx tsx src/cli.ts init test-repo

# 3. 搜索
npx tsx src/cli.ts search react

# 4. 安装（用搜索结果的 source + name）
npx tsx src/cli.ts install vercel-labs/agent-skills vercel-react-best-practices

# 5. 查看 index.json
cat test-repo/index.json

# 6. git 状态
cd test-repo && git log --oneline
```

**push 测试（可选，需配置 GitHub remote）：**
```bash
cd test-repo
git remote add origin https://github.com/<user>/<test-repo>.git
cd ../backend
npx tsx src/git-ops.ts push test-repo
```

---

## 依赖清单

| 包 | 用途 |
|----|------|
| tsx | 直接运行 TS，免编译 |
| typescript | 类型检查 |
| simple-git | git 操作封装 |

不引入 Fastify / Vue / ax-ui-kit——纯核心逻辑测试。

---

## 与设计文档的对应

| 本测试模块 | 设计文档章节 |
|-----------|------------|
| search.ts | §5.1 SourceAdapter.search |
| discover.ts | vercel-skills discoverSkills 简化版 |
| installer.ts | §5.1 SourceAdapter.install (local 模式) |
| indexer.ts | §4.2 index.json + §2.2 Task 2.5 |
| git-ops.ts | §2.2 Task 2.7 publisher + §8.4 发布同步 |

跑通后，这些模块直接成为 Phase 2 backend 的基础。
