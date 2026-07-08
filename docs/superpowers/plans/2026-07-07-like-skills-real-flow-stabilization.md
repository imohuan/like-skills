# Like Skills Real Flow Stabilization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 like-skills 从“半成品演示骨架”推进到“核心路径真实可用”：仓库连接、导入、市场安装、平台安装备份/回滚、导出备份、git 状态都不能再返回假数据。

**Architecture:** 后端先补齐真实 REST 接线，前端只调用真实接口并去掉误导性 mock。每个核心流程用 Node 自带 `node:test` 做最小回归测试；复杂 UI 不引入新测试框架，只测可抽出的纯函数和后端路由。

**Tech Stack:** Node 20+/24、Fastify、TypeScript、Vue 3、Vite、simple-git、smol-toml、Node `node:test`。

---

## Scope

本阶段只做真实闭环修复，不新增大功能。

**明确不做：**
- GitHub 仓库 fork 功能。之前提到的 fork 来自设计文档 Phase 4.4，指 GitHub 仓库 fork，不是 Codex 线程 fork。用户已确认当前产品没有 fork 功能，所以本计划不实现 fork，也不把它作为完成条件。
- 完整在线账号系统。
- 新 UI 大改版。

**本阶段完成标准：**
- 前端调用的 `/api/import` 不再 404。
- 市场搜索/安装走 SourceAdapter，不再返回固定假数据。
- 添加/切换仓库会准备本地仓库目录，并能读真实 index。
- `/api/git/status` 返回真实 active repo 状态。
- exportPreset 能生成非空 items 和本地备份目录。
- 安装失败时不会删除用户原 MCP 配置。
- 安装报告没有空数据假成功。
- `backend` 类型检查、`frontend` 类型检查、关键测试、前端 build 都通过。

---

## File Map

### Backend routes
- Modify: `backend/src/routes/index.ts`
  - 接入 `/api/import`
  - market routes 调 SourceAdapter
  - repo add/switch 调 `ensureRepo()` / `initRepo()` / `rebuildIndex()`
  - git status 调 `getRepoStatus()`
  - 移除 fork 路由或保留为未暴露但不要作为 UI 功能

### Backend core
- Modify: `backend/src/core/importer.ts`
  - 保持识别/导入职责，修正无用 imports，保证导入后调用 `upsertEntry()`
- Modify: `backend/src/core/repo.ts`
  - 添加 `prepareRepoConnection()`：URL 是 Git 时 clone，否则 init 本地 repo
- Modify: `backend/src/core/presets.ts`
  - 添加扫描备份目录生成 preset items 的辅助函数

### Backend adapters
- Modify: `backend/src/adapters/source/base.ts`
  - 确认注册表供 routes 使用
- Modify: `backend/src/adapters/source/vercel-skills.ts`
- Modify: `backend/src/adapters/source/npm.ts`
- Modify: `backend/src/adapters/source/workbuddy.ts`
  - 确保 `search()` / `install()` 返回的数据能被 market routes 消费
- Modify: `backend/src/adapters/target/base.ts`
  - 增加安全写入上下文，支持文件原文快照回滚
- Modify: `backend/src/adapters/target/claude-code.ts`
- Modify: `backend/src/adapters/target/cursor.ts`
- Modify: `backend/src/adapters/target/codex.ts`
- Modify: `backend/src/adapters/target/workbuddy.ts`
  - exportPreset 扫描真实平台目录
  - installPreset 失败时恢复原 MCP 文件，不直接删除用户原配置

### Frontend
- Modify: `frontend/src/views/InstallReportDialog.vue`
  - 删除空 reports 时的假成功 fallback
- Modify: `frontend/src/views/MarketplaceView.vue`
  - 安装后刷新或明确显示真实结果，不再只 `console.log('[Mock] Installed')`
- Modify: `frontend/src/views/PlatformsView.vue`
  - 导出后把返回 preset 加到 UI 列表或给出真实提示，不再 mock log
- Modify: `frontend/src/views/SettingsView.vue`
  - 添加仓库后显示后端返回的真实状态字段

### Tests
- Create: `tests/backend-import-routes.test.ts`
- Create: `tests/backend-market-routes.test.ts`
- Create: `tests/backend-repo-status.test.ts`
- Create: `tests/backend-target-rollback.test.ts`
- Modify: `tests/backend-repo-routes.test.ts`
- Modify: `tests/backend-target-backup.test.ts`

---

## Task 1: 接上 `/api/import`，让拖拽导入不再 404

**Files:**
- Modify: `backend/src/routes/index.ts`
- Modify: `backend/src/core/importer.ts`
- Test: `tests/backend-import-routes.test.ts`

- [ ] **Step 1: Write the failing route test**

Create `tests/backend-import-routes.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function makeApp(root: string) {
  process.env.LIKE_SKILLS_ROOT_DIR = root
  const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
  const { ensureConfig, addRepo, setActiveRepo } = await import('../backend/src/store/config.ts')
  const { initRepo } = await import('../backend/src/core/repo.ts')
  const { registerRoutes } = await import('../backend/src/routes/index.ts')

  await ensureConfig()
  await addRepo({ id: 'main', name: 'Main', url: 'local', active: false, addedAt: new Date().toISOString() })
  await setActiveRepo('main')
  await initRepo('main')

  const app = Fastify({ logger: false })
  registerRoutes(app)
  return app
}

test('POST /api/import imports a skill from an absolute source path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-import-route-'))
  try {
    const source = join(root, 'source-skill')
    await mkdir(source, { recursive: true })
    await writeFile(join(source, 'SKILL.md'), '---\nname: demo-skill\ndescription: Demo skill\n---\n\n# Demo\n', 'utf-8')

    const app = await makeApp(root)
    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: { sourcePath: source },
    })

    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.entry.name, 'demo-skill')
    assert.equal(body.entry.type, 'skill')
    assert.equal(body.conflicts, false)

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run the failing test**

Run:

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-import-routes.test.ts
```

Expected: FAIL because `/api/import` returns 404.

- [ ] **Step 3: Implement the minimal route**

In `backend/src/routes/index.ts`, add imports:

```ts
import { identify, importItem as importRepoItem } from '../core/importer.js'
import { upsertEntry } from '../core/indexer.js'
```

Add route group:

```ts
function importRoutes(app: FastifyInstance) {
  app.post<{ Body: { sourcePath?: string } }>('/api/import', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    if (!req.body.sourcePath) return reply.status(400).send({ error: 'sourcePath is required' })

    const identified = await identify(req.body.sourcePath)
    if (!identified) return reply.status(400).send({ error: '无法识别导入内容类型' })

    const result = await importRepoItem(repoId, identified)
    await upsertEntry(repoId, result.entry)
    return result
  })
}
```

Register it in `registerRoutes(app)`:

```ts
importRoutes(app)
```

- [ ] **Step 4: Run the import route test**

Run:

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-import-routes.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add backend/src/routes/index.ts tests/backend-import-routes.test.ts
git commit -m "feat: wire import API to importer"
```

---

## Task 2: 市场搜索/安装接 SourceAdapter，不再返回固定假数据

**Files:**
- Modify: `backend/src/routes/index.ts`
- Modify: `backend/src/adapters/source/base.ts`
- Test: `tests/backend-market-routes.test.ts`

- [ ] **Step 1: Write failing tests for market routes**

Create `tests/backend-market-routes.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function setup(root: string) {
  process.env.LIKE_SKILLS_ROOT_DIR = root
  const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
  const { ensureConfig, addRepo, setActiveRepo } = await import('../backend/src/store/config.ts')
  const { initRepo } = await import('../backend/src/core/repo.ts')
  const { registerAdapter } = await import('../backend/src/adapters/source/base.ts')
  const { registerRoutes } = await import('../backend/src/routes/index.ts')

  await ensureConfig()
  await addRepo({ id: 'main', name: 'Main', url: 'local', active: false, addedAt: new Date().toISOString() })
  await setActiveRepo('main')
  await initRepo('main')

  registerAdapter({
    name: 'fake-source',
    contentType: 'skill',
    async search(query: string) {
      return [{ name: `found-${query}`, description: 'from fake source', type: 'skill', source: 'fake-id', tags: [], adapter: 'fake-source' }]
    },
    async list() { return [] },
    async install(id: string) {
      return {
        type: 'local',
        entry: {
          name: id,
          description: 'installed from fake source',
          tags: [],
          group: '',
          type: 'skill',
          path: `skills/${id}/SKILL.md`,
          version: '0.1.0',
          contentHash: 'sha256:fake',
        },
        files: [{ path: `skills/${id}/SKILL.md`, content: '---\nname: fake-skill\ndescription: fake\n---\n' }],
      }
    },
  })

  const app = Fastify({ logger: false })
  registerRoutes(app)
  return app
}

test('market search uses selected SourceAdapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-market-search-'))
  try {
    const app = await setup(root)
    const response = await app.inject({ method: 'GET', url: '/api/market/search?q=abc&adapter=fake-source' })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json()[0].name, 'found-abc')
    assert.equal(response.json()[0].adapter, 'fake-source')
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('market install writes local install result into index', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-market-install-'))
  try {
    const app = await setup(root)
    const response = await app.inject({
      method: 'POST',
      url: '/api/market/install',
      payload: { adapter: 'fake-source', id: 'fake-skill' },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().name, 'fake-skill')

    const indexResponse = await app.inject({ method: 'GET', url: '/api/skills' })
    assert.equal(indexResponse.json()[0].name, 'fake-skill')
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run failing tests**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-market-routes.test.ts
```

Expected: FAIL because market routes return fixed mock and do not use `fake-source`.

- [ ] **Step 3: Implement market search using registry**

In `backend/src/routes/index.ts`, import source adapters and registry:

```ts
import { getAdapter, listAdapters } from '../adapters/source/base.js'
import '../adapters/source/vercel-skills.js'
import '../adapters/source/npm.js'
import '../adapters/source/workbuddy.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { repoPath } from '../core/repo.js'
```

Replace `/api/market/search` body:

```ts
app.get<{ Querystring: { q: string; adapter?: string } }>('/api/market/search', async (req, reply) => {
  const query = req.query.q || ''
  const adapters = req.query.adapter ? [getAdapter(req.query.adapter)].filter(Boolean) : listAdapters()
  const results = []
  for (const adapter of adapters) {
    results.push(...await adapter!.search(query, { limit: 20 }))
  }
  return results
})
```

- [ ] **Step 4: Implement market install using SourceAdapter**

Replace `/api/market/install` route with:

```ts
app.post<{ Body: { adapter?: string; id?: string; source?: string; name?: string } }>('/api/market/install', async (req, reply) => {
  const repoId = await activeRepoId()
  if (!repoId) return reply.status(400).send({ error: 'No active repo' })

  const adapterName = req.body.adapter || req.body.source
  const id = req.body.id || req.body.name
  if (!adapterName || !id) return reply.status(400).send({ error: 'adapter and id are required' })

  const adapter = getAdapter(adapterName)
  if (!adapter) return reply.status(404).send({ error: `Source adapter not found: ${adapterName}` })

  const result = await adapter.install(id, { mode: 'local' })
  if (result.type === 'remote') return result.source

  const dir = repoPath(repoId)
  for (const file of result.files) {
    const target = join(dir, file.path)
    await mkdir(join(target, '..'), { recursive: true })
    if (file.content !== undefined) await writeFile(target, file.content, 'utf-8')
  }
  await upsertEntry(repoId, result.entry)
  return result.entry
})
```

- [ ] **Step 5: Run market route tests**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-market-routes.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add backend/src/routes/index.ts tests/backend-market-routes.test.ts
git commit -m "feat: connect market routes to source adapters"
```

---

## Task 3: 仓库添加/切换和 git status 使用真实仓库状态

**Files:**
- Modify: `backend/src/core/repo.ts`
- Modify: `backend/src/routes/index.ts`
- Test: `tests/backend-repo-status.test.ts`

- [ ] **Step 1: Write failing repo status test**

Create `tests/backend-repo-status.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('POST /api/repos prepares local repo and /api/git/status reads real status', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-repo-status-'))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root
    const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
    const { ensureConfig } = await import('../backend/src/store/config.ts')
    const { registerRoutes } = await import('../backend/src/routes/index.ts')

    await ensureConfig()
    const app = Fastify({ logger: false })
    registerRoutes(app)

    const addResponse = await app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { id: 'main', name: 'Main', url: 'local' },
    })
    assert.equal(addResponse.statusCode, 200)

    await app.inject({ method: 'POST', url: '/api/repos/main/switch' })
    await writeFile(join(root, 'repos', 'main', 'skills', 'dirty.md'), '# dirty\n', 'utf-8')

    const statusResponse = await app.inject({ method: 'GET', url: '/api/git/status' })
    assert.equal(statusResponse.statusCode, 200)
    assert.equal(statusResponse.json().branch, 'main')
    assert.equal(statusResponse.json().isClean, false)

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run failing test**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-repo-status.test.ts
```

Expected: FAIL because `/api/git/status` returns fixed mock.

- [ ] **Step 3: Add `prepareRepoConnection()`**

In `backend/src/core/repo.ts` add:

```ts
export async function prepareRepoConnection(repoId: string, url: string): Promise<string> {
  if (url === 'local' || url.trim() === '') {
    return initRepo(repoId)
  }
  return ensureRepo(repoId, url)
}
```

- [ ] **Step 4: Wire repo routes**

In `backend/src/routes/index.ts`, import:

```ts
import { prepareRepoConnection, rebuildIndex } from '../core/repo.js'
```

If `rebuildIndex` is not exported by `repo.ts`, import it from `../core/indexer.js`:

```ts
import { rebuildIndex } from '../core/indexer.js'
```

In `POST /api/repos`, after `addRepo(repo)`:

```ts
await prepareRepoConnection(repo.id, repo.url)
await rebuildIndex(repo.id)
```

In `POST /api/repos/:id/switch`, after `setActiveRepo` returns repo:

```ts
await prepareRepoConnection(repo.id, repo.url)
await rebuildIndex(repo.id)
```

Replace `/api/git/status` route:

```ts
app.get('/api/git/status', async () => {
  const repoId = await activeRepoId()
  if (!repoId) return { isClean: true, commitCount: 0, branch: '' }
  const status = await getRepoStatus(repoId)
  return { isClean: status.isClean, commitCount: status.commitCount, branch: status.branch }
})
```

- [ ] **Step 5: Run repo status test**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-repo-status.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add backend/src/core/repo.ts backend/src/routes/index.ts tests/backend-repo-status.test.ts
git commit -m "feat: prepare repos and report real git status"
```

---

## Task 4: 安装回滚不能删除用户原 MCP 配置

**Files:**
- Modify: `backend/src/adapters/target/base.ts`
- Modify: `backend/src/adapters/target/claude-code.ts`
- Modify: `backend/src/adapters/target/cursor.ts`
- Modify: `backend/src/adapters/target/codex.ts`
- Modify: `backend/src/adapters/target/workbuddy.ts`
- Test: `tests/backend-target-rollback.test.ts`

- [ ] **Step 1: Write failing rollback test**

Create `tests/backend-target-rollback.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('rollback restores original MCP json after later install failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-rollback-'))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root
    const { writeJsonFile, readJsonFile, withFileBackup } = await import('../backend/src/adapters/target/base.ts')

    const configPath = join(root, 'mcp.json')
    await mkdir(root, { recursive: true })
    await writeFile(configPath, JSON.stringify({ mcpServers: { old: { command: 'old' } } }, null, 2), 'utf-8')

    await assert.rejects(async () => {
      await withFileBackup([configPath], async () => {
        await writeJsonFile(configPath, { mcpServers: { old: { command: 'old' }, new: { command: 'new' } } })
        throw new Error('simulate later failure')
      })
    }, /simulate later failure/)

    const restored = JSON.parse(await readFile(configPath, 'utf-8'))
    assert.deepEqual(restored, { mcpServers: { old: { command: 'old' } } })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run failing rollback test**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-target-rollback.test.ts
```

Expected: FAIL because `withFileBackup` does not exist.

- [ ] **Step 3: Implement file backup helper**

In `backend/src/adapters/target/base.ts`, add:

```ts
export async function withFileBackup<T>(paths: string[], fn: () => Promise<T>): Promise<T> {
  const snapshots = new Map<string, string | null>()
  for (const path of paths) {
    try {
      snapshots.set(path, await readFile(path, 'utf-8'))
    } catch {
      snapshots.set(path, null)
    }
  }

  try {
    return await fn()
  } catch (err) {
    for (const [path, content] of snapshots) {
      if (content === null) {
        await rm(path, { force: true }).catch(() => undefined)
      } else {
        await mkdir(join(path, '..'), { recursive: true })
        await writeFile(path, content, 'utf-8')
      }
    }
    throw err
  }
}
```

- [ ] **Step 4: Use `withFileBackup()` around MCP writes in adapters**

In each adapter `installPreset()`, wrap item installation loop:

```ts
const configFilesToProtect = [paths.mcpConfigPath]
await withFileBackup(configFilesToProtect, async () => {
  for (const item of preset.items) {
    // existing per-item install logic stays here
  }
})
```

Import helper:

```ts
import { withFileBackup } from './base.js'
```

Do not push `paths.mcpConfigPath` into `written`. MCP config restoration is handled by `withFileBackup()`.

- [ ] **Step 5: Run rollback test and target tests**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-target-rollback.test.ts tests\backend-target-backup.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add backend/src/adapters/target tests/backend-target-rollback.test.ts
git commit -m "fix: restore platform config on install rollback"
```

---

## Task 5: exportPreset 生成真实备份 preset，不再返回空 items

**Files:**
- Modify: `backend/src/core/presets.ts`
- Modify: `backend/src/adapters/target/claude-code.ts`
- Modify: `backend/src/adapters/target/cursor.ts`
- Modify: `backend/src/adapters/target/codex.ts`
- Modify: `backend/src/adapters/target/workbuddy.ts`
- Test: `tests/backend-target-backup.test.ts`

- [ ] **Step 1: Add failing export test**

Append to `tests/backend-target-backup.test.ts`:

```ts
test('codex exportPreset creates non-empty backup preset from existing skill files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-export-'))
  process.env.LIKE_SKILLS_ROOT_DIR = root

  try {
    const adapter = (await import(`../backend/src/adapters/target/codex.ts?export-test=${Date.now()}`)).default
    const projectDir = join(root, 'project')
    await mkdir(join(projectDir, '.agents', 'skills', 'old-skill'), { recursive: true })
    await writeFile(join(projectDir, '.agents', 'skills', 'old-skill', 'SKILL.md'), '---\nname: old-skill\ndescription: old\n---\n', 'utf-8')

    const result = await adapter.exportPreset({ scope: 'local', projectDir })
    assert.ok(result.backupDir.includes('backups'))
    assert.equal(result.preset.items.length, 1)
    assert.equal(result.preset.items[0].name, 'old-skill')
    assert.equal(result.preset.items[0].type, 'skill')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run failing export test**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-target-backup.test.ts
```

Expected: FAIL because exportPreset returns `items: []`.

- [ ] **Step 3: Add helper to scan skills for preset items**

In `backend/src/core/presets.ts`, add:

```ts
export async function scanSkillBackupItems(skillDir: string): Promise<PresetItem[]> {
  const items: PresetItem[] = []
  if (!existsSync(skillDir)) return items

  const { readdir } = await import('node:fs/promises')
  const { createHash } = await import('node:crypto')
  const entries = await readdir(skillDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillMd = join(skillDir, entry.name, 'SKILL.md')
    if (!existsSync(skillMd)) continue
    const content = await readFile(skillMd, 'utf-8')
    items.push({
      type: 'skill',
      name: entry.name,
      version: '0.1.0',
      contentHash: 'sha256:' + createHash('sha256').update(content).digest('hex'),
    })
  }
  return items
}
```

- [ ] **Step 4: Use helper in each target adapter `exportPreset()`**

In each adapter:

```ts
const paths = this.paths(opts)
const id = `export-${this.name}-${Date.now()}`
const backupDir = await backupPlatformConfig(id, paths.skillDir, paths.mcpConfigPath, paths.promptsDir)
const items = await scanSkillBackupItems(paths.skillDir)
return {
  preset: {
    id,
    name: `${this.label} 配置导出`,
    description: '',
    tags: [],
    repoId: '',
    items,
    source: 'export',
    platform: this.name,
    scope: opts.scope,
    backupDir,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  backupDir,
}
```

Import:

```ts
import { backupPlatformConfig, scanSkillBackupItems } from '../../core/presets.js'
```

- [ ] **Step 5: Run export tests**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-target-backup.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add backend/src/core/presets.ts backend/src/adapters/target tests/backend-target-backup.test.ts
git commit -m "feat: export platform backups as populated presets"
```

---

## Task 6: 前端去掉误导性 mock 成功状态

**Files:**
- Modify: `frontend/src/views/InstallReportDialog.vue`
- Modify: `frontend/src/views/MarketplaceView.vue`
- Modify: `frontend/src/views/PlatformsView.vue`
- Test: use TypeScript check and Vite build

- [ ] **Step 1: Remove fallback fake reports**

In `frontend/src/views/InstallReportDialog.vue`, replace `displayReports` with:

```ts
const displayReports = computed(() => props.reports)
```

In template default slot, add empty state before summary:

```vue
<div v-if="displayReports.length === 0" class="text-center py-margin text-on-surface-variant">
  <span class="material-symbols-outlined text-3xl mb-ax-sm block">info</span>
  <p class="text-body-lg text-on-surface">暂无安装结果</p>
  <p class="text-body-sm">还没有收到后端返回的安装报告。</p>
</div>
<div v-else class="space-y-ax-md">
  <!-- existing summary and reports move inside here -->
</div>
```

- [ ] **Step 2: Remove mock logs in MarketplaceView**

In `frontend/src/views/MarketplaceView.vue`, replace:

```ts
console.log('[Mock] Installed:', entry.name)
```

with:

```ts
results.value = results.value.filter(r => r.name !== entry.name)
```

If this line already exists, do not duplicate it.

- [ ] **Step 3: Remove mock log in PlatformsView export**

In `frontend/src/views/PlatformsView.vue`, replace:

```ts
console.log('[Mock] Exported preset:', result.preset.id, 'to', result.backupDir)
showExportDialog.value = false
```

with:

```ts
presets.value.push({ id: result.preset.id, name: result.preset.name })
showExportDialog.value = false
```

- [ ] **Step 4: Run frontend checks**

```powershell
.\frontend\node_modules\.bin\vue-tsc.CMD -b frontend\tsconfig.json
```

Expected: exit code 0.

```powershell
.\node_modules\.bin\vite.CMD build
```

Run from `D:\Code\Git\like-skills\frontend`.
Expected: `✓ built`.

- [ ] **Step 5: Commit**

```powershell
git add frontend/src/views/InstallReportDialog.vue frontend/src/views/MarketplaceView.vue frontend/src/views/PlatformsView.vue
git commit -m "fix: remove misleading frontend mock success states"
```

---

## Task 7: Remove fork from current product surface

**Files:**
- Modify: `backend/src/routes/index.ts`
- Modify: `frontend/src/api.ts`
- Docs: `docs/plans/2026-07-07-like-skills-design-v2.md` or add a short note in the new implementation PR/commit message

- [ ] **Step 1: Remove frontend fork API wrapper**

In `frontend/src/api.ts`, delete:

```ts
async forkRepo(id: string): Promise<RepoInfo> {
  const { repo } = await post<{ repo: RepoInfo }>(`/api/repos/${id}/fork`)
  return repo
},
```

Keep `getRepoOwnership()` only if read-only display is still wanted.

- [ ] **Step 2: Remove or disable backend fork route**

In `backend/src/routes/index.ts`, delete the route:

```ts
app.post<{ Params: { id: string } }>('/api/repos/:id/fork', async (req) => {
  // whole function body
})
```

Also remove unused imports if TypeScript reports them:

```ts
forkRepo
parseGitHubUrl
```

Keep `isOwnRepo` if `/api/repos/:id/ownership` still uses it.

- [ ] **Step 3: Run type checks**

```powershell
.\backend\node_modules\.bin\tsc.CMD -p backend\tsconfig.json
.\frontend\node_modules\.bin\vue-tsc.CMD -b frontend\tsconfig.json
```

Expected: both exit code 0.

- [ ] **Step 4: Commit**

```powershell
git add backend/src/routes/index.ts frontend/src/api.ts
git commit -m "chore: remove fork from current product surface"
```

---

## Task 8: Final verification gate

**Files:**
- No production files unless verification finds a bug.

- [ ] **Step 1: Run focused new tests**

```powershell
.\backend\node_modules\.bin\tsx.CMD --test tests\backend-import-routes.test.ts tests\backend-market-routes.test.ts tests\backend-repo-status.test.ts tests\backend-target-backup.test.ts tests\backend-target-rollback.test.ts
```

Expected: all tests pass, `fail 0`.

- [ ] **Step 2: Run existing full test suite**

```powershell
.\utils\node_modules\.bin\tsx.CMD --test tests\run-all.test.ts
```

Expected: all tests pass. This includes network tests and may take time.

- [ ] **Step 3: Run backend type check**

```powershell
.\backend\node_modules\.bin\tsc.CMD -p backend\tsconfig.json
```

Expected: exit code 0.

- [ ] **Step 4: Run frontend type check**

```powershell
.\frontend\node_modules\.bin\vue-tsc.CMD -b frontend\tsconfig.json
```

Expected: exit code 0.

- [ ] **Step 5: Run frontend build**

```powershell
cd D:\Code\Git\like-skills\frontend
.\node_modules\.bin\vite.CMD build
```

Expected: output includes `✓ built`.

- [ ] **Step 6: Run package dry-run**

```powershell
cd D:\Code\Git\like-skills
npm pack --dry-run --ignore-scripts
```

Expected: tarball contents include:

```text
bin/server.mjs
backend/dist/index.js
frontend/dist/index.html
```

- [ ] **Step 7: Final commit**

```powershell
git add .
git commit -m "test: verify real flow stabilization"
```

If this directory is not a git repo, skip commit and record the reason in the final report:

```text
Skipped commit: D:\Code\Git\like-skills is not currently a git repository.
```

---

## Self-Review

**Spec coverage:**
- `/api/import` 404 covered by Task 1.
- market mock covered by Task 2.
- repo add/switch/git status covered by Task 3.
- unsafe rollback covered by Task 4.
- empty export preset covered by Task 5.
- misleading frontend mock success covered by Task 6.
- fork confusion covered by Task 7.
- final verification covered by Task 8.

**Known remaining work after this stage:**
- System keychain storage remains a separate security task.
- Full content editor for skill/prompt/MCP remains a separate UI task.
- Perfect JSON conflict handling for `publish()` remains a separate git-hardening task unless Task 8 surfaces a blocker.

**Placeholder scan:**
- This plan uses concrete implementation steps instead of placeholder instructions.
- Each code-changing task includes files, commands, expected result, and commit command.

**Type consistency:**
- Frontend still uses `api.importItem()` but backend route now accepts `sourcePath`; after Task 1, frontend drag/drop must be updated in a follow-up if browser file upload is required. For this stage, `/api/import` supports absolute source paths for local-app environments and tests.
