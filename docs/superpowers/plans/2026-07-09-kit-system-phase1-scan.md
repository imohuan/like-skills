# 套件系统第一阶段：平台扫描预览 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在平台卡片上新增"扫描资源"按钮，后端扫描 Claude Code 平台的所有原生资源（skills、commands、agents、mcp），前端展示扫描结果预览。

**Architecture:** 后端 `TargetAdapter` 接口新增 `scanResources()` 方法，`ClaudeCodeAdapter` 实现该方法扫描 `~/.claude/` 目录。新增 `POST /api/platforms/scan` 路由。前端 `SettingsPanel.vue` 中每个平台卡片底部加"扫描资源"按钮，点击后弹出 `PlatformScanDialog.vue` 展示按类型分组的结果。

**Tech Stack:** Fastify (后端), Vue 3 + TypeScript (前端), 纯文件系统扫描（fs.readdir/fs.readFile）

---

## 文件结构

```
backend/src/
  adapters/target/
    base.ts                    ← 修改：TargetAdapter 接口新增 scanResources
    claude-code.ts             ← 修改：实现 scanResources
    cursor.ts                  ← 修改：实现 scanResources（返回空数组）
    codex.ts                   ← 修改：实现 scanResources（返回空数组）
    workbuddy.ts               ← 修改：实现 scanResources（返回空数组）
  routes/
    index.ts                   ← 修改：新增 POST /api/platforms/scan 路由

frontend/src/
  views/
    SettingsPanel.vue          ← 修改：平台卡片底部加"扫描资源"按钮
    PlatformScanDialog.vue     ← 新建：扫描结果预览对话框
  api.ts                       ← 修改：新增 scanPlatform API
```

---

### Task 1: 后端类型定义和接口扩展

**Files:**
- Modify: `backend/src/adapters/target/base.ts`

- [ ] **Step 1: 新增 PlatformResource 类型和 scanResources 方法签名**

在 `base.ts` 中添加 `PlatformResource` 接口和在 `TargetAdapter` 接口中新增 `scanResources` 方法：

```ts
// 在 InstallReport 接口后面添加：

/** 平台扫描结果 — 单个资源 */
export interface PlatformResource {
  kind: string        // "skill" | "command" | "agent" | "mcp" | "hook" | "rule"
  name: string
  description: string
  path: string        // 平台目录下的相对路径
  exists: boolean
}

// 在 TargetAdapter 接口中添加（在 exportPreset 方法之后）：

  /** 扫描平台原生资源（不修改任何文件） */
  scanResources(opts: {
    scope: 'global' | 'local'
    projectDir?: string
  }): Promise<PlatformResource[]>
```

- [ ] **Step 2: 运行类型检查确认编译通过**

```powershell
cd backend
npx tsc --noEmit
```

期望：编译通过，没有类型错误。

- [ ] **Step 3: 给其余三个 TargetAdapter 添加空实现**

在 `cursor.ts`、`codex.ts`、`workbuddy.ts` 中各自添加：

```ts
async scanResources(_opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
  return []
}
```

- [ ] **Step 4: 再次编译确认**

```powershell
cd backend
npx tsc --noEmit
```

期望：编译通过。

- [ ] **Step 5: Commit**

```bash
git add backend/src/adapters/target/base.ts backend/src/adapters/target/cursor.ts backend/src/adapters/target/codex.ts backend/src/adapters/target/workbuddy.ts
git commit -m "feat: add scanResources to TargetAdapter interface"
```

---

### Task 2: ClaudeCodeAdapter 实现扫描

**Files:**
- Modify: `backend/src/adapters/target/claude-code.ts`

- [ ] **Step 1: 实现 scanResources 方法**

在 `ClaudeCodeAdapter` 类中添加：

```ts
async scanResources(opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
  const resources: PlatformResource[] = []
  const paths = this.paths(opts)
  const { readdir, readFile } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')

  // 1. 扫描 skills/
  if (existsSync(paths.skillDir)) {
    const entries = await readdir(paths.skillDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillMd = join(paths.skillDir, entry.name, 'SKILL.md')
      const exists = existsSync(skillMd)
      let description = ''
      if (exists) {
        try {
          const content = await readFile(skillMd, 'utf-8')
          const fm = this._parseFrontmatter(content)
          description = fm.description || ''
        } catch { /* ignore */ }
      }
      resources.push({
        kind: 'skill',
        name: entry.name,
        description,
        path: `.claude/skills/${entry.name}/`,
        exists,
      })
    }
  }

  // 2. 扫描 commands/
  if (paths.promptsDir && existsSync(paths.promptsDir)) {
    const entries = await readdir(paths.promptsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const cmdPath = join(paths.promptsDir, entry.name)
      let description = ''
      try {
        const content = await readFile(cmdPath, 'utf-8')
        const fm = this._parseFrontmatter(content)
        description = fm.description || content.split('\n').find(l => l.trim() && !l.startsWith('#') && !l.startsWith('---'))?.trim() || ''
      } catch { /* ignore */ }
      resources.push({
        kind: 'command',
        name: entry.name.replace('.md', ''),
        description,
        path: `.claude/commands/${entry.name}`,
        exists: true,
      })
    }
  }

  // 3. 扫描 agents/
  const agentsDir = join(paths.skillDir, '..', 'agents')
  if (existsSync(agentsDir)) {
    const entries = await readdir(agentsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const agentPath = join(agentsDir, entry.name)
      let description = ''
      try {
        const content = await readFile(agentPath, 'utf-8')
        const fm = this._parseFrontmatter(content)
        description = fm.description || ''
      } catch { /* ignore */ }
      resources.push({
        kind: 'agent',
        name: entry.name.replace('.md', ''),
        description,
        path: `.claude/agents/${entry.name}`,
        exists: true,
      })
    }
  }

  // 4. 扫描 MCP 配置
  const mcpConfig = await readJsonFile(paths.mcpConfigPath)
  if (mcpConfig?.mcpServers && typeof mcpConfig.mcpServers === 'object') {
    for (const [name, config] of Object.entries(mcpConfig.mcpServers as Record<string, unknown>)) {
      resources.push({
        kind: 'mcp',
        name,
        description: (config as any)?.description || `MCP Server: ${name}`,
        path: paths.mcpConfigPath.includes('claude.json') ? '~/.claude.json' : '.mcp.json',
        exists: true,
      })
    }
  }

  return resources
}

/** 简单的 frontmatter 解析 */
private _parseFrontmatter(content: string): { description?: string } {
  if (!content.startsWith('---')) return {}
  const end = content.indexOf('---', 3)
  if (end === -1) return {}
  const fm = content.slice(3, end)
  const descMatch = fm.match(/^description:\s*(.+)$/m)
  return { description: descMatch?.[1]?.trim().replace(/^["']|["']$/g, '') }
}
```

- [ ] **Step 2: 确保 import 正确**

确认文件顶部已有 `import { join } from 'node:path'` 和 `import { readJsonFile } from './base.js'`，如果没有则添加。

- [ ] **Step 3: 编译确认**

```powershell
cd backend
npx tsc --noEmit
```

期望：编译通过。

- [ ] **Step 4: Commit**

```bash
git add backend/src/adapters/target/claude-code.ts
git commit -m "feat: implement scanResources for ClaudeCodeAdapter"
```

---

### Task 3: 后端 API 路由

**Files:**
- Modify: `backend/src/routes/index.ts`

- [ ] **Step 1: 新增 POST /api/platforms/scan 路由**

在路由注册函数中添加（放在 `/api/platforms/detect` 路由附近）：

```ts
// 平台资源扫描
app.post<{ Body: { platform: string; scope?: string; projectDir?: string } }>('/api/platforms/scan', async (req, reply) => {
  const { platform, scope = 'global', projectDir } = req.body
  const adapter = getTargetAdapter(platform)
  if (!adapter) return reply.status(404).send({ error: `Platform "${platform}" not found` })
  try {
    const resources = await adapter.scanResources({ scope: scope as 'global' | 'local', projectDir })
    return { platform, scope, resources }
  } catch (e: any) {
    return reply.status(500).send({ error: e?.message || 'Scan failed' })
  }
})
```

- [ ] **Step 2: 编译确认**

```powershell
cd backend
npx tsc --noEmit
```

期望：编译通过。

- [ ] **Step 3: 手动测试接口**

启动后端后运行：

```powershell
Invoke-RestMethod -Uri 'http://localhost:3121/api/platforms/scan' -Method POST -ContentType 'application/json' -Body '{"platform":"claude-code","scope":"global"}' | ConvertTo-Json -Depth 3
```

期望：返回 `{ platform: "claude-code", resources: [...] }`，resources 数组包含 skill/command/agent/mcp 类型。

- [ ] **Step 4: Commit**

```bash
git add backend/src/routes/index.ts
git commit -m "feat: add POST /api/platforms/scan route"
```

---

### Task 4: 前端 API 层

**Files:**
- Modify: `frontend/src/api.ts`

- [ ] **Step 1: 添加 scanPlatform 方法**

在 `api` 对象中添加（放在 `getPlatforms` 附近）：

```ts
// 扫描平台资源
async scanPlatform(platform: string, scope: string = 'global', projectDir?: string): Promise<{ platform: string; scope: string; resources: Array<{ kind: string; name: string; description: string; path: string; exists: boolean }> }> {
  return post('/api/platforms/scan', { platform, scope, projectDir })
},
```

- [ ] **Step 2: 编译确认**

```powershell
cd frontend
npx vue-tsc --noEmit
```

期望：编译通过。

- [ ] **Step 3: Commit**

```bash
git add frontend/src/api.ts
git commit -m "feat: add scanPlatform API method"
```

---

### Task 5: 前端扫描结果对话框

**Files:**
- Create: `frontend/src/views/PlatformScanDialog.vue`

- [ ] **Step 1: 创建 PlatformScanDialog.vue**

```vue
<script setup lang="ts">
import { ref, computed } from 'vue'
import api from '../api'

const props = defineProps<{
  platform: string
  platformLabel: string
}>()

const emit = defineEmits<{
  close: []
}>()

const loading = ref(false)
const error = ref('')
const scanResult = ref<{ platform: string; scope: string; resources: any[] } | null>(null)

const groupedResources = computed(() => {
  if (!scanResult.value) return []
  const map = new Map<string, any[]>()
  for (const r of scanResult.value.resources) {
    if (!map.has(r.kind)) map.set(r.kind, [])
    map.get(r.kind)!.push(r)
  }
  return [...map.entries()]
})

const totalCount = computed(() => scanResult.value?.resources.length ?? 0)

const kindLabel: Record<string, string> = {
  skill: '技能',
  command: '命令',
  agent: 'Agent',
  mcp: 'MCP 服务',
  hook: 'Hook',
  rule: '规则',
}

const kindIcon: Record<string, string> = {
  skill: 'code',
  command: 'terminal',
  agent: 'smart_toy',
  mcp: 'cable',
  hook: 'link',
  rule: 'description',
}

async function doScan() {
  loading.value = true
  error.value = ''
  scanResult.value = null
  try {
    scanResult.value = await api.scanPlatform(props.platform, 'global')
  } catch (e: any) {
    error.value = e?.message || '扫描失败'
  }
  loading.value = false
}

// 自动扫描
doScan()
</script>

<template>
  <div class="flex flex-col" style="max-height: 70vh;">
    <!-- Header -->
    <div class="flex items-center justify-between p-5 pb-3">
      <div>
        <h3 class="text-xl font-bold text-[#171717]">{{ platformLabel }} 平台资源</h3>
        <p class="mt-1 text-sm text-[#8d8d8a]">扫描全局目录下的所有原生资源</p>
      </div>
      <AxButton variant="ghost" size="icon-lg" icon="close" aria-label="关闭" @click="emit('close')" />
    </div>

    <!-- Loading -->
    <div v-if="loading" class="flex items-center justify-center py-16">
      <span class="material-symbols-outlined animate-spin text-3xl text-[#8d8d8a]">progress_activity</span>
      <span class="ml-3 text-sm text-[#8d8d8a]">扫描中...</span>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="flex flex-col items-center py-16 text-center">
      <span class="material-symbols-outlined text-4xl text-red-400">error</span>
      <p class="mt-3 text-sm text-red-500">{{ error }}</p>
      <AxButton variant="outline" size="md" class="mt-4" @click="doScan">重试</AxButton>
    </div>

    <!-- Results -->
    <template v-else-if="scanResult">
      <div class="px-5 pb-2">
        <p class="text-sm text-[#8d8d8a]">
          共扫描到 <span class="font-bold text-[#171717]">{{ totalCount }}</span> 个资源，
          来自 {{ groupedResources.length }} 个类别
        </p>
      </div>
      <div class="flex-1 overflow-y-auto px-5 pb-5 space-y-4">
        <div v-for="[kind, items] in groupedResources" :key="kind">
          <h4 class="mb-2 flex items-center gap-2 text-sm font-bold text-[#171717]">
            <span class="material-symbols-outlined text-base">{{ kindIcon[kind] || 'inventory_2' }}</span>
            {{ kindLabel[kind] || kind }}
            <span class="text-xs font-normal text-[#8d8d8a]">{{ items.length }} 个</span>
          </h4>
          <div class="space-y-1.5">
            <div
              v-for="item in items"
              :key="kind + ':' + item.name"
              class="flex items-center justify-between rounded-lg border border-[#e9e9e7] bg-[#fbfbfa] px-3 py-2"
            >
              <div class="min-w-0 flex-1">
                <span class="text-sm font-medium text-[#171717] truncate block">{{ item.name }}</span>
                <span v-if="item.description" class="text-xs text-[#8d8d8a] truncate block">{{ item.description }}</span>
              </div>
              <div class="flex items-center gap-2 ml-3 shrink-0">
                <code class="text-[10px] text-[#8d8d8a] bg-[#efefed] px-1.5 py-0.5 rounded truncate max-w-[160px]">{{ item.path }}</code>
                <span v-if="item.exists" class="material-symbols-outlined text-sm text-green-500">check_circle</span>
                <span v-else class="material-symbols-outlined text-sm text-[#c4c4c0]">cancel</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Empty -->
    <div v-else class="flex flex-col items-center py-16 text-center">
      <span class="material-symbols-outlined text-4xl text-[#c4c4c0]">inventory_2</span>
      <p class="mt-3 text-sm text-[#8d8d8a]">暂无扫描结果</p>
    </div>
  </div>
</template>
```

- [ ] **Step 2: 编译确认**

```powershell
cd frontend
npx vue-tsc --noEmit
```

期望：编译通过。

- [ ] **Step 3: Commit**

```bash
git add frontend/src/views/PlatformScanDialog.vue
git commit -m "feat: add PlatformScanDialog component"
```

---

### Task 6: 平台卡片添加"扫描资源"按钮

**Files:**
- Modify: `frontend/src/views/SettingsPanel.vue`

- [ ] **Step 1: 在 script 中添加弹窗控制状态**

在 `SettingsPanel.vue` 的 `<script setup>` 中添加：

```ts
import PlatformScanDialog from './PlatformScanDialog.vue'

const scanPlatform = ref<string | null>(null)
const scanPlatformLabel = ref('')
```

- [ ] **Step 2: 在平台卡片底部添加"扫描资源"按钮**

在平台卡片模板中（`v-for="p in platforms"` 的 `<div>` 内部，`supportedPromptForms` 显示之后），在卡片的底部（`</div>` 闭合之前）添加：

```html
<div class="mt-4 flex items-center justify-end">
  <AxButton
    variant="ghost"
    size="sm"
    icon="radar"
    @click="scanPlatform = p.name; scanPlatformLabel = p.label"
  >
    扫描资源
  </AxButton>
</div>
```

- [ ] **Step 3: 在模板底部添加弹窗**

在 `</template>` 闭合之前添加：

```html
<AxDialog
  v-model="!!scanPlatform"
  no-header
  max-width="max-w-2xl"
  body-class="!p-0 !space-y-0"
  @close="scanPlatform = null"
>
  <template #default>
    <PlatformScanDialog
      v-if="scanPlatform"
      :platform="scanPlatform"
      :platform-label="scanPlatformLabel"
      @close="scanPlatform = null"
    />
  </template>
</AxDialog>
```

- [ ] **Step 4: 编译确认**

```powershell
cd frontend
npx vue-tsc --noEmit
```

期望：编译通过。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/views/SettingsPanel.vue
git commit -m "feat: add scan resources button to platform cards"
```

---

### Task 7: 端到端验证

**Files:** 无新建/修改文件

- [ ] **Step 1: 确保前后端都在运行**

```powershell
# 后端（另一个终端）
cd backend
npx tsx src/index.ts

# 前端（另一个终端）
cd frontend
npx vite
```

- [ ] **Step 2: 验证接口返回数据**

```powershell
Invoke-RestMethod -Uri 'http://localhost:3121/api/platforms/scan' -Method POST -ContentType 'application/json' -Body '{"platform":"claude-code","scope":"global"}' | ConvertTo-Json -Depth 3
```

期望：
- 返回对象有 `platform: "claude-code"`、`scope: "global"`、`resources: [...]`
- resources 包含 skill 类型（如果有安装 skills）
- resources 包含 command 类型（如果有 commands）
- resources 包含 agent 类型（如果有 agents）
- resources 包含 mcp 类型（如果有 MCP 配置）

- [ ] **Step 3: 浏览器验证**

打开 `http://localhost:5173/`，进入设置 → 平台功能，找到 Claude Code 卡片，点击"扫描资源"按钮。

期望：
- 弹出对话框显示扫描结果
- 资源按类型分组展示（技能 / 命令 / Agent / MCP 服务）
- 每个资源显示名称、描述（如果有）、文件路径

- [ ] **Step 4: Commit**

```bash
git commit --allow-empty -m "chore: end-to-end verification completed"
```

---

## 验证检查点

完成所有 Task 后，运行以下命令确认一切正常：

```powershell
# 后端类型检查
cd backend
npx tsc --noEmit

# 前端类型检查
cd frontend
npx vue-tsc --noEmit

# 后端已有测试
cd ..
.\backend\node_modules\.bin\tsx.cmd --test tests\backend-market-routes.test.ts
```

所有命令应返回 exit code 0。

---

## 不做什么

- 不添加 hooks、rules、settings 扫描（第二阶段再加）
- 不实现"导出为套件"功能（第二阶段）
- 不修改任何文件（纯预览）
- 不改变现有 TargetAdapter 的 installPreset/exportPreset 逻辑
- 不改变前端首页布局
