<script setup lang="ts">
import { ref, computed, watch } from "vue"
import api from "../api"
import AxJsonViewer from "../components/ui/AxJsonViewer.vue"

const props = defineProps<{
  item: any
  installingKey: string | null
  suiteItems?: any[]
  isInstalled?: boolean
}>()

const emit = defineEmits<{
  close: []
  install: [item: any]
  "select-item": [item: any]
}>()

function resultKey(r: any) {
  return r.adapter && r.source ? r.adapter + ":" + r.source : r.type + ":" + r.name
}

function itemKey(r: any) {
  return [r.adapter || r.type || "item", r.source || "", r.name || ""].join(":")
}

const isSuite = computed(() => (props.suiteItems?.length ?? 0) > 1)
const itemType = computed(() => props.item?.type || "skill")
const isPrompt = computed(() => itemType.value === "prompt")
const isMcp = computed(() => itemType.value === "mcp" || itemType.value === "mcp-config" || itemType.value === "mcp-code")
const isMarketItem = computed(() => Boolean(props.item?.adapter && props.item?.source))
const isSkill = computed(() => itemType.value === "skill")
const showFilesTab = computed(() => isSkill.value && props.isInstalled)

const currentSuiteIndex = computed(() => {
  if (!isSuite.value || !props.suiteItems) return -1
  return props.suiteItems.findIndex((s: any) => itemKey(s) === itemKey(props.item))
})

const suiteItemCount = computed(() => props.suiteItems?.length ?? 0)

function typeLabel(t: string): string {
  if (t === "skill") return "技能"
  if (t === "mcp" || t === "mcp-config" || t === "mcp-code") return "MCP"
  if (t === "prompt") return "提示词"
  return t
}

const detailLoading = ref(false)
const detailData = ref<any>(null)
const detailError = ref("")
const activeTab = ref("content")

async function loadDetail() {
  if (!props.item) return
  detailLoading.value = true
  detailError.value = ""
  try {
    if (isMarketItem.value) {
      detailData.value = await api.getMarketDetail(props.item.adapter, props.item.source, props.item.name)
    } else if (itemType.value === "skill") {
      const result = await api.getSkillContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    } else if (isPrompt.value) {
      const result = await api.getPromptContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    } else if (isMcp.value) {
      const result = await api.getMcpContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    }
  } catch (e: any) {
    detailData.value = null
    detailError.value = e?.message || "详情加载失败"
  } finally {
    detailLoading.value = false
  }
}

watch(
  () => [props.item, props.suiteItems],
  () => {
    detailData.value = null
    if (isSuite.value) {
      if (activeTab.value !== "skills" && activeTab.value !== "detail") activeTab.value = "skills"
    } else if (isMcp.value) {
      if (activeTab.value !== "overview" && activeTab.value !== "tools") activeTab.value = "overview"
    } else if (showFilesTab.value) {
      activeTab.value = "content"
    } else {
      activeTab.value = "content"
    }
    loadDetail()
    // 预加载文件列表（即使当前不在文件 tab）
    if (showFilesTab.value && !isMarketItem.value) {
      loadSkillFiles()
    }
  },
  { immediate: true },
)

const displayItem = computed(() => ({
  ...props.item,
  ...(detailData.value || {}),
}))

const detailContent = computed(() => detailData.value?.detailContent || "")

// MCP 概览 JSON 数据
const mcpOverviewData = computed(() => {
  if (!isMcp.value || !detailContent.value) return null
  try { return JSON.parse(detailContent.value) } catch { return detailContent.value }
})

// ---- MCP 工具检测 & 执行 ----
const mcpToolsLoading = ref(false)
const mcpToolsData = ref<any>(null)
const mcpToolsError = ref("")
const mcpViewMode = ref<"title" | "desc" | "full">("full")
const showMcpCallDialog = ref(false)
const mcpCallTool = ref<any>(null)
const mcpCallArgs = ref<Record<string, string>>({})
const mcpCallArgsText = computed({
  get: () => JSON.stringify(mcpCallArgs.value, null, 2),
  set: (val: string) => {
    try { mcpCallArgs.value = JSON.parse(val) } catch { /* ignore parse errors */ }
  }
})

// ---- 技能文件列表（树形 + 左右分栏） ----
interface FileNode {
  name: string
  path: string
  size: number
  ext: string
  kind: 'file' | 'folder'
  children?: FileNode[]
}

const skillFilesLoading = ref(false)
const skillFileTree = ref<FileNode[]>([])
const skillFilesError = ref("")
const selectedFilePath = ref("")
const selectedFileContent = ref("")
const selectedFileName = ref("")
const fileContentLoading = ref(false)
const expandedFolders = ref<Set<string>>(new Set())

async function loadSkillFiles() {
  if (!isSkill.value || !props.item) return
  if (isMarketItem.value) return
  skillFilesLoading.value = true
  skillFilesError.value = ""
  skillFileTree.value = []
  try {
    const result = await api.getSkillFiles(props.item.name)
    skillFileTree.value = (result.files || []) as FileNode[]
    // 自动选中 SKILL.md 或第一个 .md 文件
    const flat = flattenTree(skillFileTree.value)
    const skillMd = flat.find(f => f.name === 'SKILL.md')
    const firstMd = flat.find(f => f.ext === 'md')
    const target = skillMd || firstMd || flat[0]
    if (target) {
      // 展开目标文件所在的父目录
      expandToFile(target.path)
      await selectFile(target)
    }
  } catch (e: any) {
    skillFilesError.value = e?.message || "获取文件列表失败"
  }
  skillFilesLoading.value = false
}

function flattenTree(nodes: FileNode[]): FileNode[] {
  const result: FileNode[] = []
  for (const n of nodes) {
    result.push(n)
    if (n.children) result.push(...flattenTree(n.children))
  }
  return result
}

function expandToFile(filePath: string) {
  // expand all parent folders (skip root "skills/name" prefix)
  const parts = filePath.replace(/\\/g, '/').split('/')
  // Build paths incrementally, expanding each ancestor
  let current = ''
  for (let i = 0; i < parts.length; i++) {
    current += (current ? '/' : '') + parts[i]
    expandedFolders.value.add(current)
  }
}

async function selectFile(file: FileNode) {
  selectedFilePath.value = file.path
  selectedFileName.value = file.name
  fileContentLoading.value = true
  selectedFileContent.value = ""
  try {
    const result = await api.getSkillFileContent(props.item.name, file.path)
    selectedFileContent.value = result.content
  } catch (e: any) {
    selectedFileContent.value = "读取失败: " + (e?.message || "")
  }
  fileContentLoading.value = false
}

function toggleFolder(folderPath: string) {
  if (expandedFolders.value.has(folderPath)) {
    expandedFolders.value.delete(folderPath)
  } else {
    expandedFolders.value.add(folderPath)
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B"
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB"
  return (bytes / (1024 * 1024)).toFixed(1) + " MB"
}

function fileIcon(ext: string): string {
  if (ext === "md") return "description"
  if (ext === "json") return "data_object"
  if (ext === "js" || ext === "ts") return "code"
  if (ext === "toml") return "settings"
  if (ext === "yml" || ext === "yaml") return "settings"
  if (ext === "py") return "code"
  if (ext === "txt") return "article"
  return "draft"
}

function folderIcon(): string {
  return "folder"
}

watch(activeTab, (tab) => {
  if (tab === "tools" && isMcp.value && !isMarketItem.value && !mcpToolsData.value && !mcpToolsLoading.value) {
    loadMcpTools()
  }
  if (tab === "files" && isSkill.value && !isMarketItem.value && !skillFileTree.value.length && !skillFilesLoading.value) {
    loadSkillFiles()
  }
})

const mcpCallLoading = ref(false)
const mcpCallResult = ref<any>(null)
const mcpCallError = ref("")

async function loadMcpTools() {
  if (!isMcp.value || !props.item) return
  if (isMarketItem.value) return
  mcpToolsLoading.value = true
  mcpToolsError.value = ""
  mcpToolsData.value = null
  try {
    const itemPath = props.item.path || ""
    let fullPath = itemPath
    if (itemPath && !itemPath.match(/^[A-Za-z]:/) && !itemPath.startsWith("/")) {
      const repo = await api.getRepo()
      if (repo && repo.localPath) { fullPath = repo.localPath.replace(/[\\/]+$/, "") + "/" + itemPath }
    }
    mcpToolsData.value = await api.getMcpTools(fullPath, props.item.name)
  } catch (e: any) {
    mcpToolsError.value = (e && e.message) ? e.message : "无法获取工具列表"
  }
  mcpToolsLoading.value = false
}

function openMcpCall(tool: any) {
  mcpCallTool.value = tool
  mcpCallArgs.value = {}
  mcpCallResult.value = null
  mcpCallError.value = ""
  if (tool.inputSchema && tool.inputSchema.properties) {
    for (const [key, prop] of Object.entries(tool.inputSchema.properties) as any[]) {
      if ((prop as any).default !== undefined) mcpCallArgs.value[key] = String((prop as any).default)
      else if ((prop as any).type === "boolean") mcpCallArgs.value[key] = "false"
      else mcpCallArgs.value[key] = ""
    }
  }
  showMcpCallDialog.value = true
}

async function executeMcpTool() {
  if (!mcpCallTool.value) return
  mcpCallLoading.value = true
  mcpCallError.value = ""
  mcpCallResult.value = null
  try {
    const parsedArgs: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(mcpCallArgs.value)) {
      try { parsedArgs[key] = JSON.parse(val) } catch { parsedArgs[key] = val }
    }
    const itemPath = props.item.path || ""
    let fullPath = itemPath
    if (itemPath && !itemPath.match(/^[A-Za-z]:/) && !itemPath.startsWith("/")) {
      const repo = await api.getRepo()
      if (repo && repo.localPath) { fullPath = repo.localPath.replace(/[\\/]+$/, "") + "/" + itemPath }
    }
    mcpCallResult.value = await api.callMcpTool(fullPath, props.item.name, mcpCallTool.value.name, parsedArgs)
  } catch (e: any) {
    mcpCallError.value = (e && e.message) ? e.message : "执行失败"
  }
  mcpCallLoading.value = false
}

watch(activeTab, (tab) => {
  if (tab === "tools" && isMcp.value && !isMarketItem.value && !mcpToolsData.value && !mcpToolsLoading.value) {
    loadMcpTools()
  }
})

const mcpServers = computed(() => {
  if (!isMcp.value || !detailContent.value) return []
  try {
    const parsed = JSON.parse(detailContent.value)
    const servers = parsed.mcpServers || parsed
    if (!servers || typeof servers !== "object") return []
    return Object.entries(servers).map(([name, config]: [string, any]) => ({
      name,
      command: config?.command || "",
      args: Array.isArray(config?.args) ? config.args.join(" ") : "",
      envCount: config?.env && typeof config.env === "object" ? Object.keys(config.env).length : 0,
    }))
  } catch {
    return []
  }
})


function renderMarkdown(md: string): string {
  if (!md) return ""
  // remove frontmatter
  let content = md.replace(/^---[\s\S]*?---\n*/, "").trim()
  // basic markdown rendering
  content = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // headers
    .replace(/^### (.+)$/gm, "<h4 class=\"text-base font-bold mt-5 mb-2 text-[#171717]\">$1</h4>")
    .replace(/^## (.+)$/gm, "<h3 class=\"text-lg font-bold mt-6 mb-3 text-[#171717]\">$1</h3>")
    .replace(/^# (.+)$/gm, "<h2 class=\"text-xl font-bold mt-7 mb-4 text-[#171717]\">$1</h2>")
    // code blocks
    .replace(/```(\w*)\n([\s\S]*?)```/g, "<pre class=\"bg-[#f4f4f3] rounded-lg p-4 my-3 overflow-x-auto text-xs font-mono text-[#171717]\">$2</pre>")
    // inline code
    .replace(/`([^`]+)`/g, "<code class=\"bg-[#f4f4f3] px-1.5 py-0.5 rounded text-xs font-mono text-[#171717]\">$1</code>")
    // bold
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    // italic
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    // unordered lists
    .replace(/^- (.+)$/gm, "<li class=\"ml-4 list-disc text-sm leading-7 text-[#555]\">$1</li>")
    // paragraphs (double newlines)
    .replace(/\n\n/g, "</p><p class=\"text-sm leading-7 text-[#555] my-2\">")
    // single newlines to <br>
    .replace(/\n/g, "<br>")
  return "<p class=\"text-sm leading-7 text-[#555]\">" + content + "</p>"
}

function logoChar(name: string) {
  return (name || "?")[0].toUpperCase()
}

function switchTab(tab: string) {
  activeTab.value = tab
}

function selectSuiteItem(item: any) {
  activeTab.value = "detail"
  emit("select-item", item)
}

const detailTitle = computed(() => {
  if (isSuite.value && activeTab.value === "skills") return "套件技能"
  if (isPrompt.value) return "提示词内容"
  if (isMcp.value && activeTab.value === "tools") return "工具"
  if (isSkill.value && activeTab.value === "files") return "文件"
  return "详情介绍"
})

const headerTitle = computed(() => {
  if (isSuite.value) return props.item?.source || displayItem.value.name
  return displayItem.value.name
})

const headerDescription = computed(() => {
  if (isSuite.value) return `${suiteItemCount.value} 个技能来自同一个套件`
  return displayItem.value.description
})

</script>

<template>
  <div class="fade-in fixed inset-0 z-50 overflow-y-auto bg-[#f7f7f6]" role="dialog" aria-modal="true">
    <section class="min-h-dvh bg-[#f7f7f6]">
      <header class="slide-up z-10 border-b border-[#e9e9e7] bg-white/95 p-7 backdrop-blur">
        <AxButton class="!absolute right-6 top-6" variant="ghost" size="icon-lg" icon="close" aria-label="关闭详情" @click="emit('close')" />
        <div class="mx-auto flex max-w-[1380px] gap-6 pr-10">
          <div class="grid h-12 w-12 place-items-center rounded-full bg-blue-50">
            <span class="text-lg font-bold text-blue-600">{{ logoChar(item.name) }}</span>
          </div>
          <div class="min-w-0">
            <p class="mb-4 text-sm text-[#8d8d8a] space-x-2">
              <span>{{ isMarketItem ? "市场" : "已安装" }}</span>
              <span class="text-[#c4c4c0]">›</span>
              <span>{{ typeLabel(item.type) }}</span>
              <template v-if="isSuite">
                <span class="text-[#c4c4c0]">›</span>
                <span>{{ item.source }}</span>
                <span class="text-[#c4c4c0]">›</span>
                <span class="text-[#171717]">{{ item.name }}</span>
              </template>
              <template v-else>
                <span class="text-[#c4c4c0]">›</span>
                <span class="text-[#171717]">{{ item.name }}</span>
              </template>
            </p>
            <h2 class="clamp1 text-3xl font-bold tracking-tight text-[#171717]">{{ headerTitle }}</h2>
            <p class="mt-4 text-sm text-[#8d8d8a]">
              {{ item.source }}
              <template v-if="isSuite">
                <span class="mx-2 text-[#c4c4c0]">·</span>
                <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs bg-indigo-50 text-indigo-600">
                  <span class="material-symbols-outlined text-xs">package_2</span>
                  套件 · {{ suiteItemCount }} 项
                </span>
                <span v-if="currentSuiteIndex >= 0" class="ml-1 text-xs text-[#8d8d8a]">（第 {{ currentSuiteIndex + 1 }}/{{ suiteItemCount }} 项）</span>
              </template>
            </p>
          </div>
        </div>
        <p class="mx-auto mt-5 max-w-[1380px] text-sm leading-7 text-[#575752]">{{ headerDescription }}</p>
      </header>
      <div class="slide-up mx-auto grid max-w-[1380px] gap-7 p-7 lg:grid-cols-[1fr_400px]">
        <div class="w-full overflow-hidden">
          <nav v-if="isSuite || isMcp || showFilesTab" class="mb-4 flex gap-8 text-sm">
            <button
              v-if="isSuite"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'skills' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('skills')"
            >技能</button>
            <button
              v-if="isSuite"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'detail' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('detail')"
            >详情介绍</button>
            <button
              v-if="isMcp"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'overview' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('overview')"
            >概览</button>
            <button
              v-if="isMcp"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'tools' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('tools')"
            >工具</button>
            <button
              v-if="showFilesTab"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'files' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('files')"
            >文件</button>
            <button
              v-if="showFilesTab"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'content' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('content')"
            >详情</button>
          </nav>
          <article class="rounded-2xl border border-[#e9e9e7] bg-white p-6 overflow-x-hidden">
            <h3 class="text-2xl font-bold text-[#171717]">{{ detailTitle }}</h3>

            <div v-if="isSuite && activeTab === 'skills' && suiteItems" class="mt-5 grid gap-3 md:grid-cols-2">
              <button
                v-for="sub in suiteItems"
                :key="itemKey(sub)"
                class="flex min-w-0 items-start gap-4 rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4 text-left transition-all hover:border-indigo-300 hover:bg-white hover:shadow-sm"
                @click="selectSuiteItem(sub)"
              >
                <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-50">
                  <span class="text-sm font-bold text-indigo-600">{{ logoChar(sub.name) }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <h4 class="clamp1 text-sm font-bold text-[#171717]">{{ sub.name }}</h4>
                  <p class="clamp2 mt-1 text-xs leading-5 text-[#8d8d8a]">{{ sub.description || "暂无描述" }}</p>
                  <span class="mt-3 inline-flex items-center gap-1 text-[11px] text-indigo-600">
                    查看详情
                    <span class="material-symbols-outlined text-xs">chevron_right</span>
                  </span>
                </div>
              </button>
            </div>

            <!-- 工具 tab：MCP 实际工具列表 + 3 种视图 + 执行弹框 -->
            <div v-else-if="isMcp && activeTab === 'tools'" class="mt-5">
              <!-- 顶部：视图切换 -->
              <div class="flex items-center justify-between mb-4">
                <span class="text-xs text-[#8d8d8a]">{{ mcpToolsData ? mcpToolsData.toolCount + ' 个工具' : '' }}</span>
                <div class="flex rounded-lg border border-[#e9e9e7] overflow-hidden">
                  <button class="px-3 py-1.5 text-xs font-medium transition-colors"
                    :class="mcpViewMode === 'title' ? 'bg-[#171717] text-white' : 'bg-white text-[#8d8d8a] hover:text-[#171717]'"
                    @click="mcpViewMode = 'title'">标题</button>
                  <button class="px-3 py-1.5 text-xs font-medium transition-colors border-l border-[#e9e9e7]"
                    :class="mcpViewMode === 'desc' ? 'bg-[#171717] text-white' : 'bg-white text-[#8d8d8a] hover:text-[#171717]'"
                    @click="mcpViewMode = 'desc'">描述</button>
                  <button class="px-3 py-1.5 text-xs font-medium transition-colors border-l border-[#e9e9e7]"
                    :class="mcpViewMode === 'full' ? 'bg-[#171717] text-white' : 'bg-white text-[#8d8d8a] hover:text-[#171717]'"
                    @click="mcpViewMode = 'full'">参数</button>
                </div>
              </div>

              <div v-if="mcpToolsLoading" class="text-sm text-[#8d8d8a] animate-pulse py-8 text-center">检测工具中...</div>
              <p v-else-if="mcpToolsError" class="text-sm leading-7 text-red-500 py-4">{{ mcpToolsError }}</p>

              <!-- 模式1：只显示标题 -->
              <div v-else-if="mcpToolsData && mcpToolsData.tools && mcpToolsData.tools.length && mcpViewMode === 'title'" class="space-y-2">
                <div v-for="tool in mcpToolsData.tools" :key="tool.name"
                  class="flex items-center justify-between gap-3 rounded-lg border border-[#e9e9e7] bg-[#fbfbfa] px-4 py-2.5">
                  <span class="text-sm font-medium text-[#171717] break-words">{{ tool.name }}</span>
                  <AxButton variant="secondary" size="sm" class="!rounded-lg shrink-0" icon="play_arrow" @click="openMcpCall(tool)">执行</AxButton>
                </div>
              </div>

              <!-- 模式2：标题 + 描述 -->
              <div v-else-if="mcpToolsData && mcpToolsData.tools && mcpToolsData.tools.length && mcpViewMode === 'desc'" class="space-y-3">
                <div v-for="tool in mcpToolsData.tools" :key="tool.name"
                  class="rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4">
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0 flex-1">
                      <h4 class="text-sm font-bold text-[#171717] break-words">{{ tool.name }}</h4>
                      <p v-if="tool.description" class="mt-1 text-xs leading-5 text-[#555] line-clamp-3 break-words">{{ tool.description }}</p>
                    </div>
                    <AxButton variant="secondary" size="sm" class="!rounded-lg shrink-0" icon="play_arrow" @click="openMcpCall(tool)">执行</AxButton>
                  </div>
                </div>
              </div>

              <!-- 模式3：标题 + 描述 + 参数 -->
              <div v-else-if="mcpToolsData && mcpToolsData.tools && mcpToolsData.tools.length && mcpViewMode === 'full'" class="space-y-3">
                <div v-for="tool in mcpToolsData.tools" :key="tool.name"
                  class="rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4">
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0 flex-1">
                      <h4 class="text-sm font-bold text-[#171717] break-words">{{ tool.name }}</h4>
                      <p v-if="tool.description" class="mt-1 text-xs leading-5 text-[#555] line-clamp-3 break-words">{{ tool.description }}</p>
                      <div v-if="tool.inputSchema && tool.inputSchema.properties" class="mt-2 space-y-1.5">
                        <div v-for="(prop, pkey) in tool.inputSchema.properties" :key="pkey" class="flex items-baseline gap-2">
                          <span class="inline-flex items-center gap-1 rounded bg-[#f0f0ee] px-1.5 py-0.5 text-[10px] text-[#8d8d8a] shrink-0">{{ pkey }}</span>
                          <span v-if="prop.description" class="text-[10px] leading-4 text-[#8d8d8a] break-words line-clamp-2">{{ prop.description }}</span>
                        </div>
                      </div>
                    </div>
                    <AxButton variant="secondary" size="sm" class="!rounded-lg shrink-0" icon="play_arrow" @click="openMcpCall(tool)">执行</AxButton>
                  </div>
                </div>
              </div>

              <p v-else-if="mcpToolsData && (!mcpToolsData.tools || !mcpToolsData.tools.length)" class="text-sm text-[#8d8d8a] py-8 text-center">该 MCP 没有可用的工具</p>
            </div>

            <!-- 技能文件 tab：左右分栏 -->
            <div v-else-if="isSkill && activeTab === 'files'" class="mt-5 flex gap-0 h-[calc(100vh-320px)] min-h-[400px] overflow-hidden">
              <!-- 左侧：文件树 -->
              <div class="w-64 shrink-0 border-r border-[#e9e9e7] overflow-y-auto pr-3">
                <div v-if="skillFilesLoading" class="text-xs text-[#8d8d8a] animate-pulse py-4 px-2">加载中...</div>
                <p v-else-if="skillFilesError" class="text-xs text-red-500 py-4 px-2">{{ skillFilesError }}</p>
                <div v-else-if="skillFileTree.length" class="py-1">
                  <template v-for="node in skillFileTree" :key="node.path">
                    <!-- 文件夹（递归渲染） -->
                    <div v-if="node.kind === 'folder'" class="select-none">
                      <div
                        class="flex items-center gap-1.5 px-2 py-1 text-xs text-[#8d8d8a] hover:text-[#171717] cursor-pointer rounded hover:bg-[#f4f4f3] transition-colors"
                        @click="toggleFolder(node.path)"
                      >
                        <span class="material-symbols-outlined text-sm transition-transform" :class="expandedFolders.has(node.path) ? 'rotate-90' : ''">chevron_right</span>
                        <span class="material-symbols-outlined text-sm">{{ folderIcon() }}</span>
                        <span class="truncate">{{ node.name }}</span>
                      </div>
                      <div v-if="expandedFolders.has(node.path) && node.children" class="ml-3 border-l border-[#e9e9e7] pl-2">
                        <!-- 递归：遍历子节点 -->
                        <template v-for="child in node.children" :key="child.path">
                          <!-- 子文件夹 -->
                          <div v-if="child.kind === 'folder'" class="select-none">
                            <div
                              class="flex items-center gap-1.5 px-2 py-1 text-xs text-[#8d8d8a] hover:text-[#171717] cursor-pointer rounded hover:bg-[#f4f4f3] transition-colors"
                              @click="toggleFolder(child.path)"
                            >
                              <span class="material-symbols-outlined text-sm transition-transform" :class="expandedFolders.has(child.path) ? 'rotate-90' : ''">chevron_right</span>
                              <span class="material-symbols-outlined text-sm">{{ folderIcon() }}</span>
                              <span class="truncate">{{ child.name }}</span>
                            </div>
                            <div v-if="expandedFolders.has(child.path) && child.children" class="ml-3 border-l border-[#e9e9e7] pl-2">
                              <template v-for="grandchild in child.children" :key="grandchild.path">
                                <div
                                  class="flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer rounded transition-colors"
                                  :class="selectedFilePath === grandchild.path ? 'bg-blue-50 text-blue-700 font-medium' : 'text-[#8d8d8a] hover:text-[#171717] hover:bg-[#f4f4f3]'"
                                  @click="selectFile(grandchild)"
                                >
                                  <span class="material-symbols-outlined text-sm">{{ grandchild.kind === 'folder' ? folderIcon() : fileIcon(grandchild.ext) }}</span>
                                  <span class="truncate">{{ grandchild.name }}</span>
                                </div>
                              </template>
                            </div>
                          </div>
                          <!-- 子文件 -->
                          <div
                            v-else
                            class="flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer rounded transition-colors"
                            :class="selectedFilePath === child.path ? 'bg-blue-50 text-blue-700 font-medium' : 'text-[#8d8d8a] hover:text-[#171717] hover:bg-[#f4f4f3]'"
                            @click="selectFile(child)"
                          >
                            <span class="material-symbols-outlined text-sm">{{ fileIcon(child.ext) }}</span>
                            <span class="truncate">{{ child.name }}</span>
                          </div>
                        </template>
                      </div>
                    </div>
                    <!-- 根级文件 -->
                    <div
                      v-else
                      class="flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer rounded transition-colors"
                      :class="selectedFilePath === node.path ? 'bg-blue-50 text-blue-700 font-medium' : 'text-[#8d8d8a] hover:text-[#171717] hover:bg-[#f4f4f3]'"
                      @click="selectFile(node)"
                    >
                      <span class="material-symbols-outlined text-sm">{{ fileIcon(node.ext) }}</span>
                      <span class="truncate">{{ node.name }}</span>
                    </div>
                  </template>
                </div>
                <p v-else class="text-xs text-[#8d8d8a] py-4 px-2">暂无文件</p>
              </div>

              <!-- 右侧：内容预览 -->
              <div class="flex-1 min-w-0 overflow-x-auto overflow-y-auto pl-4">
                <div v-if="!selectedFilePath" class="text-sm text-[#8d8d8a] py-8 text-center">选择左侧文件查看内容</div>
                <div v-else-if="fileContentLoading" class="text-sm text-[#8d8d8a] animate-pulse py-4">加载中...</div>
                <!-- Markdown 渲染 -->
                <div v-else-if="selectedFileName.endsWith('.md')" class="max-w-full prose prose-sm max-w-none text-[#555] leading-7 break-words overflow-x-hidden" v-html="renderMarkdown(selectedFileContent)"></div>
                <!-- 代码文件 -->
                <div v-else class="max-w-full"><pre class="text-xs font-mono text-[#171717] whitespace-pre-wrap break-all leading-relaxed m-0">{{ selectedFileContent }}</pre></div>
              </div>
            </div>

            <!-- MCP 概览 tab -->
            <div v-else-if="isMcp && activeTab === 'overview'" class="mt-5">
              <div v-if="detailLoading" class="text-sm text-[#8d8d8a] animate-pulse">加载详情中...</div>
              <p v-else-if="detailError" class="text-sm leading-7 text-red-500">{{ detailError }}</p>
              <div v-else-if="detailContent" class="mt-3 rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4 overflow-auto">
                <AxJsonViewer :data="mcpOverviewData" :is-root="true" :default-expand-all="true" :expand-level="2" />
              </div>
              <p v-else class="mt-4 text-sm leading-7 text-[#555]">{{ displayItem.description }}</p>
            </div>

            <template v-else>
            <h4 v-if="!isPrompt" class="mt-6 border-b border-[#e9e9e7] pb-2 text-lg font-bold text-[#171717]">它是什么？</h4>
            <p v-if="detailLoading" class="mt-4 text-sm text-[#8d8d8a] animate-pulse">加载详情中...</p>
            <p v-else-if="detailError" class="mt-4 text-sm leading-7 text-red-500">{{ detailError }}</p>
            <div v-else-if="detailContent" class="mt-4 prose prose-sm max-w-none text-[#555] leading-7 break-words overflow-x-hidden" v-html="renderMarkdown(detailContent)"></div>
            <p v-else class="mt-4 text-sm leading-7 text-[#555]">{{ displayItem.description }}</p>
            </template>
          </article>

          <!-- MCP 工具执行弹框 -->
          <AxDialog v-model="showMcpCallDialog" :title="'执行: ' + (mcpCallTool ? mcpCallTool.name : '')" max-width="max-w-xl">
            <template v-if="mcpCallTool && mcpCallTool.inputSchema && mcpCallTool.inputSchema.properties">
              <div class="space-y-4">
                <p class="text-[10px] text-secondary uppercase tracking-wider">参数</p>
                <div v-for="(prop, pkey) in mcpCallTool.inputSchema.properties" :key="pkey" class="space-y-1.5">
                  <!-- label + description 占一行 -->
                  <div>
                    <p class="text-xs font-semibold text-[#171717]">{{ pkey }}</p>
                    <p v-if="prop.description" class="text-[10px] text-[#8d8d8a] mt-0.5 line-clamp-2">{{ prop.description }}</p>
                  </div>
                  <!-- 控件独占一行 -->
                  <div>
                    <template v-if="prop.type === 'boolean'">
                      <label class="inline-flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" :checked="mcpCallArgs[pkey] === 'true'" @change="mcpCallArgs[pkey] = ($event.target as HTMLInputElement).checked ? 'true' : 'false'" class="rounded" />
                        <span class="text-xs text-[#555]">{{ mcpCallArgs[pkey] === 'true' ? 'true' : 'false' }}</span>
                      </label>
                    </template>
                    <template v-else-if="prop.enum && Array.isArray(prop.enum)">
                      <select v-model="mcpCallArgs[pkey]" class="w-full rounded-lg border border-[#e9e9e7] bg-[#efefed] px-3 py-2 text-xs text-[#171717] focus:outline-none focus:ring-2 focus:ring-primary/10">
                        <option v-for="v in prop.enum" :key="v" :value="v">{{ v }}</option>
                      </select>
                    </template>
                    <template v-else>
                      <textarea
                        v-model="mcpCallArgs[pkey]"
                        rows="3"
                        :placeholder="prop.default !== undefined ? String(prop.default) : ''"
                        class="w-full rounded-lg border border-[#e9e9e7] bg-[#efefed] px-3 py-2 font-mono text-xs text-[#171717] focus:outline-none focus:ring-2 focus:ring-primary/10 resize-y placeholder:text-[#8d8d8a]"
                      ></textarea>
                    </template>
                  </div>
                </div>
              </div>
            </template>
            <div v-else>
              <p class="text-sm text-[#8d8d8a]">该工具不需要参数</p>
            </div>

            <div v-if="mcpCallError" class="mt-4 text-sm text-red-500 bg-red-50 rounded-lg p-3">{{ mcpCallError }}</div>
            <div v-if="mcpCallResult" class="mt-4 rounded-lg border border-[#e9e9e7] bg-[#fbfbfa] p-3 max-h-60 overflow-auto">
              <pre class="text-xs font-mono text-[#171717] whitespace-pre-wrap break-all">{{ typeof mcpCallResult.result === 'object' ? JSON.stringify(mcpCallResult.result, null, 2) : mcpCallResult.result }}</pre>
            </div>
            <template #footer>
              <AxButton variant="ghost" size="md" @click="showMcpCallDialog = false">取消</AxButton>
              <AxButton variant="primary" size="md" icon="play_arrow" :loading="mcpCallLoading" @click="executeMcpTool">执行</AxButton>
            </template>
          </AxDialog>

        </div>
        <aside>
          <AxButton
            v-if="isMarketItem"
            variant="primary"
            size="lg"
            block
            class="mb-5 !rounded-xl"
            :icon="installingKey === resultKey(props.item) ? undefined : 'download'"
            :loading="installingKey === resultKey(props.item)"
            :disabled="installingKey === resultKey(props.item)"
            @click="emit('install', props.item)"
          >
            安装此{{ typeLabel(item.type) }}
          </AxButton>

          <div class="rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <h3 class="mb-4 text-lg font-bold text-[#171717]">信息</h3>
            <dl class="space-y-3 text-sm">
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">类型</dt><dd class="text-[#171717]">{{ typeLabel(item.type) }}</dd></div>
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">来源</dt><dd class="text-[#171717]">{{ item.adapter }}</dd></div>
              <div v-if="item.source" class="flex justify-between"><dt class="text-[#8d8d8a]">套件</dt><dd class="text-[#171717]">{{ item.source }}</dd></div>
              <div v-if="item.version" class="flex justify-between"><dt class="text-[#8d8d8a]">版本</dt><dd class="font-mono text-[#171717]">v{{ item.version }}</dd></div>
              <div v-if="item.installs != null" class="flex justify-between"><dt class="text-[#8d8d8a]">安装量</dt><dd class="text-[#171717]">{{ item.installs }}</dd></div>
              <div v-if="isSuite" class="flex justify-between"><dt class="text-[#8d8d8a]">套件项数</dt><dd class="text-[#171717]">{{ suiteItemCount }}</dd></div>
            </dl>
          </div>
        </aside>
      </div>
    </section>
  </div>
</template>

<style scoped>
.clamp1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clamp2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.fade-in { animation: fadeIn 0.18s ease-out both; }
.slide-up { animation: slideUp 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes slideUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
</style>
