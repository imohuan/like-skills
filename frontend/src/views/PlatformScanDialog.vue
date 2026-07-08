<script setup lang="ts">
import { ref, computed, onBeforeUnmount } from "vue"
import api from "../api"

const props = defineProps<{
  platform: string
  platformLabel: string
}>()

const emit = defineEmits<{
  close: []
}>()

const isAllPlatforms = computed(() => props.platform === "__all__")

const loading = ref(false)
const error = ref("")
const scanResult = ref<any>(null)

const kindLabel: Record<string, string> = {
  skill: "技能", command: "命令", agent: "Agent", mcp: "MCP 服务", hook: "Hook", rule: "规则",
}
const kindIcon: Record<string, string> = {
  skill: "code", command: "terminal", agent: "smart_toy", mcp: "cable", hook: "link", rule: "description",
}
const kindOrder: Record<string, number> = { skill: 0, agent: 1, command: 2, mcp: 3, rule: 4, hook: 5 }

// ---- 统一数据：不管是单平台还是全平台，都转成 { [kind]: items[] } ----
const dataByKind = computed<Record<string, any[]>>(() => {
  if (!scanResult.value) return {}

  if (isAllPlatforms.value) {
    // 全平台：mergedByKind 已经是 { skill: [...], agent: [...] }
    return scanResult.value.mergedByKind || {}
  }

  // 单平台：resources 是 [{ kind, name, ... }]，按 kind 分组
  const map: Record<string, any[]> = {}
  for (const r of (scanResult.value.resources || [])) {
    const k = r.kind || "unknown"
    if (!map[k]) map[k] = []
    map[k].push(r)
  }
  return map
})

const kindTabs = computed(() => {
  return Object.keys(dataByKind.value).sort((a, b) => (kindOrder[a] ?? 99) - (kindOrder[b] ?? 99))
})

const activeKindTab = ref("")

const currentKindItems = computed(() => dataByKind.value[activeKindTab.value] || [])

const totalCount = computed(() => {
  if (isAllPlatforms.value) return scanResult.value?.total ?? 0
  return scanResult.value?.resources?.length ?? 0
})

const multiVersionCount = computed(() => {
  if (isAllPlatforms.value) return scanResult.value?.multiVersionCount ?? 0
  return 0
})

function multiCountForKind(kind: string) {
  if (!isAllPlatforms.value) return 0
  return (dataByKind.value[kind] || []).filter((i: any) => i.resource?.hasMultipleVersions).length
}

// 版本展开（仅全平台）
const expandedVersions = ref<Set<string>>(new Set())
function toggleVersions(name: string) {
  const s = new Set(expandedVersions.value)
  if (s.has(name)) s.delete(name)
  else s.add(name)
  expandedVersions.value = s
}

function itemName(item: any) { return item.resource?.name ?? item.name }
function itemDesc(item: any) { return item.resource?.description ?? item.description }
function itemPath(item: any) { return item.resource?.path ?? item.path }
function itemPlatform(item: any) { return item.platformLabel ?? props.platformLabel }
function itemHasVersions(item: any) { return item.resource?.hasMultipleVersions ?? false }
function itemVersionCount(item: any) { return item.resource?.versionCount ?? 1 }
function itemVersions(item: any) { return item.resource?.versions ?? [] }
function itemExists(item: any) { return item.resource?.exists ?? item.exists }

async function doScan() {
  loading.value = true
  error.value = ""
  scanResult.value = null
  try {
    if (isAllPlatforms.value) {
      scanResult.value = await api.scanAllPlatforms("global")
    } else {
      scanResult.value = await api.scanPlatform(props.platform, "global")
    }
    activeKindTab.value = kindTabs.value[0] || ""
  } catch (e: any) {
    error.value = e?.message || "扫描失败"
  }
  loading.value = false
}

let cancelled = false
onBeforeUnmount(() => { cancelled = true })
doScan()
</script>

<template>
  <div class="flex flex-col bg-white" style="height: 80vh;">
    <!-- Header -->
    <div class="flex items-center justify-between p-5 pb-3 shrink-0">
      <div>
        <h3 class="text-xl font-bold text-[#171717]">
          {{ isAllPlatforms ? "全部平台" : platformLabel }} 资源扫描
        </h3>
        <p class="mt-1 text-sm text-[#8d8d8a]">
          {{ isAllPlatforms ? "扫描所有已安装平台的资源，同名项自动对比版本差异" : "扫描全局目录下的所有原生资源" }}
        </p>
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

    <!-- ===== Tab 切换（单平台 + 全平台统一） ===== -->
    <template v-else-if="scanResult">
      <!-- Stats bar -->
      <div class="px-5 pb-3 shrink-0 text-sm text-[#8d8d8a]">
        共 <span class="font-bold text-[#171717]">{{ totalCount }}</span> 个资源
        <span v-if="isAllPlatforms && multiVersionCount" class="ml-2 text-indigo-600 font-medium">{{ multiVersionCount }} 个有多版本</span>
      </div>

      <!-- Tab bar -->
      <nav class="flex gap-1 px-5 pb-3 shrink-0 overflow-x-auto thin-scroll border-b border-[#e9e9e7]">
        <button
          v-for="kind in kindTabs"
          :key="kind"
          class="shrink-0 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          :class="activeKindTab === kind
            ? 'bg-[#171717] text-white'
            : 'bg-[#f4f4f3] text-[#8d8d8a] hover:bg-[#e9e9e7] hover:text-[#171717]'"
          @click="activeKindTab = kind"
        >
          <span class="material-symbols-outlined text-sm align-text-bottom mr-1">{{ kindIcon[kind] || "inventory_2" }}</span>
          {{ kindLabel[kind] || kind }}
          <span class="ml-1.5 text-xs opacity-70">{{ dataByKind[kind]?.length ?? 0 }}</span>
          <span v-if="multiCountForKind(kind)" class="ml-1 text-[10px] bg-indigo-400 text-white rounded-full px-1.5 py-0.5">{{ multiCountForKind(kind) }}</span>
        </button>
      </nav>

      <!-- Content -->
      <div class="flex-1 overflow-y-auto px-5 py-3 space-y-1.5">
        <div
          v-for="item in currentKindItems"
          :key="activeKindTab + ':' + itemName(item) + ':' + (item.platform || '')"
        >
          <div
            class="flex items-center justify-between rounded-lg border border-[#e9e9e7] bg-[#fbfbfa] px-3 py-2 transition-colors"
            :class="{ 'cursor-pointer hover:border-indigo-300 hover:bg-white': itemHasVersions(item) }"
            @click="itemHasVersions(item) && toggleVersions(itemName(item))"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium text-[#171717] truncate">{{ itemName(item) }}</span>
                <span v-if="itemHasVersions(item)" class="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-600 font-medium">
                  {{ itemVersionCount(item) }} 版本
                </span>
              </div>
              <span v-if="itemDesc(item)" class="text-xs text-[#8d8d8a] truncate block mt-0.5">{{ itemDesc(item) }}</span>
            </div>
            <div class="flex items-center gap-2 ml-3 shrink-0">
              <span v-if="isAllPlatforms" class="rounded bg-[#efefed] px-1.5 py-0.5 text-[10px] text-[#8d8d8a]">{{ itemPlatform(item) }}</span>
              <code class="text-[10px] text-[#8d8d8a] bg-[#efefed] px-1.5 py-0.5 rounded truncate max-w-[140px] hidden sm:inline">{{ itemPath(item) }}</code>
              <span v-if="!isAllPlatforms && itemExists(item)" class="material-symbols-outlined text-sm text-green-500">check_circle</span>
              <span v-else-if="!isAllPlatforms" class="material-symbols-outlined text-sm text-[#c4c4c0]">cancel</span>
              <span v-if="itemHasVersions(item)" class="material-symbols-outlined text-sm text-[#8d8d8a] transition-transform duration-200" :class="{ 'rotate-180': expandedVersions.has(itemName(item)) }">expand_more</span>
            </div>
          </div>

          <!-- 版本展开（仅全平台） -->
          <div
            v-if="isAllPlatforms && itemHasVersions(item) && expandedVersions.has(itemName(item))"
            class="mt-1 ml-4 border-l-2 border-indigo-100 pl-4 space-y-1"
          >
            <div
              v-for="(ver, vi) in itemVersions(item)"
              :key="vi"
              class="flex items-center justify-between rounded-md bg-[#f4f4f3] px-3 py-1.5"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-xs font-medium text-[#171717]">{{ ver.platformLabel }}</span>
                <code class="text-[10px] text-[#8d8d8a] truncate">{{ ver.path }}</code>
              </div>
              <div class="flex items-center gap-2 ml-2 shrink-0">
                <code class="text-[10px] text-[#8d8d8a]">{{ ver.contentHash?.slice(0, 12) }}</code>
                <span v-if="ver.contentHash === 'missing'" class="text-[10px] text-red-400">缺失</span>
              </div>
            </div>
          </div>
        </div>

        <div v-if="!currentKindItems.length" class="text-center py-10 text-sm text-[#8d8d8a]">
          此类别暂无资源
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

<style scoped>
.thin-scroll::-webkit-scrollbar { height: 4px; }
.thin-scroll::-webkit-scrollbar-thumb { background: #cfcfcb; border-radius: 999px; }
</style>