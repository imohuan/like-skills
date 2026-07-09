<script setup lang="ts">
import { ref, computed, onBeforeUnmount, reactive } from "vue"
import api from "../api"

const props = defineProps<{ platform: string; platformLabel: string }>()
const emit = defineEmits<{ close: [] }>()

const isAllPlatforms = computed(() => props.platform === "__all__")
const loading = ref(false)
const error = ref("")
const scanResult = ref<any>(null)

// --- 选择状态 ---
const selection = reactive<Set<string>>(new Set())
const lastClickedIdx = ref(-1)

function makeKey(item: any): string {
  return `${item.resource?.kind ?? item.kind}:${item.resource?.name ?? item.name}:${item.platform ?? item.resource?.platform ?? ''}`
}

function toggleItem(item: any, idx: number, event: MouseEvent) {
  const key = makeKey(item)
  if (event.shiftKey && lastClickedIdx.value >= 0) {
    const start = Math.min(lastClickedIdx.value, idx)
    const end = Math.max(lastClickedIdx.value, idx)
    const items = currentKindItems.value
    for (let i = start; i <= end; i++) {
      selection.add(makeKey(items[i]))
    }
  } else {
    if (selection.has(key)) {
      selection.delete(key)
    } else {
      selection.add(key)
    }
  }
  lastClickedIdx.value = idx
}

function isSelected(item: any): boolean {
  return selection.has(makeKey(item))
}

function clearSelection() {
  selection.clear()
  lastClickedIdx.value = -1
}

function selectAll() {
  for (const item of currentKindItems.value) {
    selection.add(makeKey(item))
  }
  lastClickedIdx.value = -1
}

const selectedCount = computed(() => selection.size)
const selectedItems = computed(() => {
  const result: any[] = []
  for (const kindItems of Object.values(dataByKind.value) as any[]) {
    for (const item of kindItems) {
      if (selection.has(makeKey(item))) result.push(item)
    }
  }
  return result
})

// --- 详情面板 ---
const detailItem = ref<any>(null)
const detailLoading = ref(false)
const detailContent = ref("")
const detailParsed = ref<any>(null)

async function openDetail(item: any) {
  detailItem.value = item
  detailLoading.value = true
  detailContent.value = ""
  detailParsed.value = null
  try {
    const kind = k(item)
    const result = await api.getFileContent(p(item), kind)
    detailContent.value = result.content || ""
    detailParsed.value = result.parsed || null
  } catch (e: any) {
    detailContent.value = "// 无法读取文件: " + (e?.message || "未知错误")
  }
  detailLoading.value = false
}

function closeDetail() {
  detailItem.value = null
  detailContent.value = ""
  detailParsed.value = null
}

// 合并 agent + command 为 "prompt"
const kindLabel: Record<string, string> = {
  skill: "技能", command: "命令", agent: "命令", mcp: "MCP 服务", hook: "Hook", rule: "规则",
}
const kindIcon: Record<string, string> = {
  skill: "code", command: "terminal", agent: "terminal", mcp: "cable", hook: "link", rule: "description",
}
const kindOrder: Record<string, number> = { skill: 0, agent: 1, command: 1, mcp: 2, rule: 3, hook: 4 }

// 合并 agent 和 command 为同一个 tab
const dataByKind = computed(() => {
  if (!scanResult.value) return {}
  if (isAllPlatforms.value) {
    const merged = scanResult.value.mergedByKind || {}
    // 合并 agent + command
    const result: Record<string, any[]> = {}
    for (const [k, items] of Object.entries(merged)) {
      if (k === "agent" || k === "command") {
        if (!result["agent"]) result["agent"] = []
        result["agent"].push(...(items as any[]))
      } else {
        result[k] = items as any[]
      }
    }
    return result
  }
  const map: Record<string, any[]> = {} as any
  for (const r of (scanResult.value.resources || [])) {
    const k = r.kind || "unknown"
    const mergedKey = (k === "command") ? "agent" : k
    if (!map[mergedKey]) map[mergedKey] = []
    map[mergedKey].push(r)
  }
  return map
})

const kindTabs = computed(() =>
  Object.keys(dataByKind.value).sort((a, b) => (kindOrder[a] ?? 99) - (kindOrder[b] ?? 99))
)

const activeKindTab = ref("")
const currentKindItems = computed(() => dataByKind.value[activeKindTab.value] || [])

function n(item: any) { return item.resource?.name ?? item.name }
function d(item: any) { return item.resource?.description ?? item.description }
function p(item: any) { return item.resource?.path ?? item.path }
function pl(item: any) { return item.platformLabel ?? props.platformLabel }
function hv(item: any) { return item.resource?.hasMultipleVersions ?? false }
function vc(item: any) { return item.resource?.versionCount ?? 1 }
function vs(item: any) { return item.resource?.versions ?? [] }
function k(item: any) { return item.resource?.kind ?? item.kind }
function ext(item: any) { return item.resource?.extension ?? item.extension }
function extraData(item: any) { return item.resource?.extra ?? item.extra }

// --- 导入 ---
const importing = ref(false)
const importReport = ref<any>(null)

async function doImport() {
  if (selectedCount.value === 0) return
  importing.value = true
  importReport.value = null
  try {
    const items = selectedItems.value.map(item => ({
      platform: item.platform ?? props.platform,
      kind: k(item),
      name: n(item),
      path: p(item),
    }))
    const result = await api.importResources(items)
    importReport.value = result
    clearSelection()
  } catch (e: any) {
    importReport.value = { error: e?.message || "导入失败" }
  }
  importing.value = false
}

async function doScan() {
  loading.value = true
  error.value = ""
  scanResult.value = null
  detailItem.value = null
  clearSelection()
  importReport.value = null
  try {
    scanResult.value = isAllPlatforms.value
      ? await api.scanAllPlatforms("global")
      : await api.scanPlatform(props.platform, "global")
    activeKindTab.value = kindTabs.value[0] || ""
  } catch (e: any) {
    error.value = e?.message || "扫描失败"
  } finally {
    loading.value = false
  }
}

// 根据 kind 判断内容渲染方式
function isCodeLike(item: any): boolean {
  const kind = k(item)
  return kind === "hook" || kind === "rule"
}
function isMcp(item: any): boolean {
  return k(item) === "mcp"
}
function isSkill(item: any): boolean {
  return k(item) === "skill"
}

let cancelled = false
onBeforeUnmount(() => { cancelled = true })
doScan()
</script>

<template>
  <div class="flex flex-col bg-white" style="height: 80vh;">
    <!-- 顶部关闭按钮 -->
    <div class="flex items-center justify-between shrink-0 px-4 py-3 border-b border-[#e9e9e7]">
      <span class="text-sm font-semibold text-[#171717]">
        {{ isAllPlatforms ? '全部平台' : props.platformLabel }} · 资源扫描
      </span>
      <button
        class="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#f4f4f3] text-[#8d8d8a] hover:text-[#171717] transition-colors"
        @click="emit('close')"
      >
        <span class="material-symbols-outlined text-lg">close</span>
      </button>
    </div>

    <!-- 加载 / 错误 -->
    <div v-if="loading" class="flex items-center justify-center flex-1 gap-3">
      <span class="material-symbols-outlined animate-spin text-2xl text-[#8d8d8a]">progress_activity</span>
      <span class="text-sm text-[#8d8d8a]">扫描中...</span>
    </div>

    <div v-else-if="error" class="flex flex-col items-center justify-center flex-1 gap-3">
      <span class="material-symbols-outlined text-3xl text-red-400">error</span>
      <p class="text-sm text-red-500">{{ error }}</p>
      <AxButton variant="outline" size="sm" @click="doScan">重试</AxButton>
    </div>

    <template v-else-if="scanResult">
      <!-- Tab -->
      <nav class="flex items-center gap-1 px-4 py-2 shrink-0 border-b border-[#e9e9e7]">
        <button
          v-for="kind in kindTabs" :key="kind"
          class="shrink-0 rounded-lg px-3 py-1 text-xs font-medium transition-colors"
          :class="activeKindTab === kind
            ? 'bg-[#171717] text-white'
            : 'bg-[#f4f4f3] text-[#575757] hover:bg-[#e9e9e7]'"
          @click="activeKindTab = kind"
        >
          <span class="material-symbols-outlined text-xs align-text-bottom mr-0.5">{{ kindIcon[kind] || "inventory_2" }}</span>
          {{ kindLabel[kind] || kind }}
          <span class="ml-1 opacity-60">{{ dataByKind[kind]?.length ?? 0 }}</span>
        </button>
        <button
          v-if="currentKindItems.length > 0"
          class="ml-auto shrink-0 text-[11px] text-[#8d8d8a] hover:text-[#171717] transition-colors"
          @click="selectAll"
        >全选</button>
      </nav>

      <!-- 内容区：列表 + 详情 -->
      <div class="flex-1 flex overflow-hidden">
        <!-- 左侧列表 -->
        <div class="flex-1 overflow-y-auto" :class="{ 'w-1/2': detailItem }">
          <div
            v-for="(item, idx) in currentKindItems"
            :key="activeKindTab + ':' + n(item) + ':' + (item.platform || '')"
            class="flex items-center gap-2 px-3 py-2.5 mx-1 my-0.5 rounded-lg hover:bg-[#f4f4f3] transition-colors group cursor-pointer select-none"
            :class="{
              'bg-indigo-50 ring-1 ring-indigo-200': isSelected(item),
              'bg-[#f8f8f7]': hv(item) && !isSelected(item),
            }"
          >
            <!-- checkbox -->
            <span
              class="shrink-0 material-symbols-outlined text-base transition-colors"
              :class="isSelected(item) ? 'text-indigo-600' : 'text-[#ccc] group-hover:text-[#aaa]'"
              @click.stop="toggleItem(item, idx, $event)"
            >{{ isSelected(item) ? 'check_box' : 'check_box_outline_blank' }}</span>

            <!-- name + desc (点击打开详情) -->
            <div class="min-w-0 flex-1" @click="openDetail(item)">
              <div class="flex items-center gap-1.5">
                <span class="text-sm text-[#171717] truncate group-hover:text-indigo-600 transition-colors">{{ n(item) }}</span>
                <span v-if="hv(item)" class="shrink-0 text-[10px] text-indigo-500 bg-indigo-50 rounded px-1">v{{ vc(item) }}</span>
              </div>
              <p v-if="d(item)" class="text-xs text-[#999] truncate mt-0.5">{{ d(item) }}</p>
            </div>

            <!-- meta -->
            <div class="flex items-center gap-2 shrink-0 text-xs text-[#aaa]">
              <span v-if="isAllPlatforms" class="bg-[#efefed] rounded px-1.5 py-0.5 text-[11px] text-[#888]">{{ pl(item) }}</span>
              <code class="hidden sm:inline text-[11px] text-[#bbb] truncate max-w-[120px]">{{ p(item) }}</code>
              <span
                class="material-symbols-outlined text-sm text-[#ccc] hover:text-indigo-500 transition-colors cursor-pointer"
                @click.stop="openDetail(item)"
                title="查看详情"
              >info</span>
            </div>
          </div>
          <div v-if="!currentKindItems.length" class="text-center py-12 text-sm text-[#bbb]">暂无</div>
        </div>

        <!-- 右侧详情面板 -->
        <div
          v-if="detailItem"
          class="w-1/2 border-l border-[#e9e9e7] flex flex-col overflow-hidden"
        >
          <div class="flex items-center justify-between shrink-0 px-3 py-2 border-b border-[#e9e9e7]">
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-[#f4f4f3] text-[#8d8d8a] font-medium uppercase shrink-0">{{ k(detailItem) }}</span>
              <span class="text-xs font-semibold text-[#171717] truncate">{{ n(detailItem) }}</span>
            </div>
            <button
              class="w-6 h-6 flex items-center justify-center rounded hover:bg-[#f4f4f3] text-[#8d8d8a] hover:text-[#171717] shrink-0 ml-1"
              @click="closeDetail"
            >
              <span class="material-symbols-outlined text-base">close</span>
            </button>
          </div>

          <div class="flex-1 overflow-y-auto">
            <!-- 加载中 -->
            <div v-if="detailLoading" class="flex items-center justify-center py-12">
              <span class="material-symbols-outlined animate-spin text-xl text-[#8d8d8a]">progress_activity</span>
            </div>

            <!-- 内容区 -->
            <div v-else class="p-3">
              <!-- 基本信息 -->
              <div class="space-y-1.5 mb-3">
                <p v-if="d(detailItem)" class="text-sm text-[#575757]">{{ d(detailItem) }}</p>
                <code class="block text-[11px] text-[#aaa] break-all bg-[#f8f8f7] rounded px-2 py-1">{{ p(detailItem) }}</code>
              </div>

              <!-- skill: 渲染 markdown 内容 -->
              <div v-if="isSkill(detailItem) && detailContent" class="border-t border-[#f0f0ee] pt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">SKILL.md</h4>
                <pre class="text-xs text-[#575757] bg-[#f8f8f7] rounded p-3 overflow-x-auto max-h-[50vh] whitespace-pre-wrap font-mono leading-relaxed">{{ detailContent }}</pre>
              </div>

              <!-- mcp: 渲染 JSON 配置 -->
              <div v-if="isMcp(detailItem) && detailContent" class="border-t border-[#f0f0ee] pt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">MCP 配置</h4>
                <pre class="text-xs text-[#575757] bg-[#f8f8f7] rounded p-3 overflow-x-auto max-h-[50vh] font-mono">{{ detailParsed ? JSON.stringify(detailParsed, null, 2) : detailContent }}</pre>
              </div>

              <!-- hook / rule: 代码块 -->
              <div v-if="isCodeLike(detailItem) && detailContent" class="border-t border-[#f0f0ee] pt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">内容</h4>
                <pre class="text-xs text-[#575757] bg-[#f8f8f7] rounded p-3 overflow-x-auto max-h-[50vh] font-mono"><code>{{ detailContent }}</code></pre>
              </div>

              <!-- agent / command: 直接显示文本 -->
              <div v-if="!isSkill(detailItem) && !isMcp(detailItem) && !isCodeLike(detailItem) && detailContent" class="border-t border-[#f0f0ee] pt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">内容</h4>
                <pre class="text-xs text-[#575757] bg-[#f8f8f7] rounded p-3 overflow-x-auto max-h-[50vh] whitespace-pre-wrap font-mono leading-relaxed">{{ detailContent }}</pre>
              </div>

              <!-- 版本列表 -->
              <div v-if="hv(detailItem) && vs(detailItem).length" class="border-t border-[#f0f0ee] pt-3 mt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">版本列表</h4>
                <div class="space-y-1">
                  <div v-for="(ver, vi) in vs(detailItem)" :key="vi"
                    class="flex items-center justify-between py-1.5 px-2 rounded text-xs bg-[#f8f8f7]">
                    <span class="text-[#555]">{{ ver.platformLabel }}</span>
                    <div class="flex items-center gap-3">
                      <code class="text-[11px] text-[#aaa] truncate max-w-[150px]">{{ ver.path }}</code>
                      <code class="text-[10px] text-[#bbb]">{{ ver.contentHash?.slice(0, 8) }}</code>
                    </div>
                  </div>
                </div>
              </div>

              <!-- MCP 工具列表（如果有 extra data） -->
              <div v-if="extraData(detailItem)?.tools?.length" class="border-t border-[#f0f0ee] pt-3 mt-3">
                <h4 class="text-xs font-semibold text-[#8d8d8a] mb-2">工具列表 ({{ extraData(detailItem).tools.length }})</h4>
                <div class="space-y-1">
                  <div v-for="(tool, ti) in extraData(detailItem).tools" :key="ti"
                    class="text-xs text-[#575757] bg-[#f8f8f7] rounded px-2 py-1">
                    <span class="font-medium">{{ tool.name }}</span>
                    <span v-if="tool.description" class="text-[#aaa] ml-2">{{ tool.description }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部操作栏 -->
      <div
        v-if="selectedCount > 0"
        class="shrink-0 flex items-center justify-between px-4 py-2.5 border-t border-[#e9e9e7] bg-[#f8f8f7]"
      >
        <span class="text-xs text-[#8d8d8a]">已选 <strong class="text-[#171717]">{{ selectedCount }}</strong> 项</span>
        <div class="flex items-center gap-2">
          <AxButton variant="ghost" size="sm" @click="clearSelection">取消选择</AxButton>
          <AxButton
            variant="primary"
            size="sm"
            icon="file_download"
            :disabled="importing"
            @click="doImport"
          >
            <span v-if="importing" class="material-symbols-outlined animate-spin text-sm mr-1">progress_activity</span>
            {{ importing ? '导入中...' : `导入 (${selectedCount})` }}
          </AxButton>
        </div>
      </div>

      <!-- 导入结果 -->
      <div
        v-if="importReport"
        class="shrink-0 px-4 py-2 border-t border-[#e9e9e7] text-xs"
        :class="importReport.error ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-700'"
      >
        <template v-if="importReport.error">{{ importReport.error }}</template>
        <template v-else>
          成功导入 {{ importReport.imported ?? importReport.length ?? 0 }} 项
          <span v-if="importReport.skipped">，跳过 {{ importReport.skipped }} 项</span>
        </template>
      </div>
    </template>

    <div v-else class="flex flex-col items-center justify-center flex-1 gap-2">
      <span class="material-symbols-outlined text-3xl text-[#ddd]">manage_search</span>
      <p class="text-sm text-[#bbb]">暂无扫描结果</p>
      <AxButton variant="outline" size="sm" icon="radar" @click="doScan">开始扫描</AxButton>
    </div>
  </div>
</template>
