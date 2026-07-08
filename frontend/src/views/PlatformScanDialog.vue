<script setup lang="ts">
import { ref, computed, onBeforeUnmount } from "vue"
import api from "../api"

const props = defineProps<{ platform: string; platformLabel: string }>()
const emit = defineEmits<{ close: [] }>()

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

const dataByKind = computed<Record<string, any[]>>(() => {
  if (!scanResult.value) return {}
  if (isAllPlatforms.value) return scanResult.value.mergedByKind || {}
  const map: Record<string, any[]> = {}
  for (const r of (scanResult.value.resources || [])) {
    const k = r.kind || "unknown"
    if (!map[k]) map[k] = []
    map[k].push(r)
  }
  return map
})

const kindTabs = computed(() =>
  Object.keys(dataByKind.value).sort((a, b) => (kindOrder[a] ?? 99) - (kindOrder[b] ?? 99))
)

const activeKindTab = ref("")
const currentKindItems = computed(() => dataByKind.value[activeKindTab.value] || [])

const expandedVersions = ref<Set<string>>(new Set())
function toggleVersions(name: string) {
  const s = new Set(expandedVersions.value)
  if (s.has(name)) s.delete(name); else s.add(name)
  expandedVersions.value = s
}

function n(item: any) { return item.resource?.name ?? item.name }
function d(item: any) { return item.resource?.description ?? item.description }
function p(item: any) { return item.resource?.path ?? item.path }
function pl(item: any) { return item.platformLabel ?? props.platformLabel }
function hv(item: any) { return item.resource?.hasMultipleVersions ?? false }
function vc(item: any) { return item.resource?.versionCount ?? 1 }
function vs(item: any) { return item.resource?.versions ?? [] }

async function doScan() {
  loading.value = true
  error.value = ""
  scanResult.value = null
  try {
    scanResult.value = isAllPlatforms.value
      ? await api.scanAllPlatforms("global")
      : await api.scanPlatform(props.platform, "global")
    activeKindTab.value = kindTabs.value[0] || ""
  } catch (e: any) { error.value = e?.message || "扫描失败" }
  loading.value = false
}

let cancelled = false
onBeforeUnmount(() => { cancelled = true })
doScan()
</script>

<template>
  <div class="flex flex-col bg-white" style="height: 80vh;">

    <div v-if="loading" class="flex items-center justify-center flex-1">
      <span class="material-symbols-outlined animate-spin text-2xl text-[#8d8d8a]">progress_activity</span>
      <span class="ml-2 text-sm text-[#8d8d8a]">扫描中...</span>
    </div>

    <div v-else-if="error" class="flex flex-col items-center justify-center flex-1 gap-3">
      <span class="material-symbols-outlined text-3xl text-red-400">error</span>
      <p class="text-sm text-red-500">{{ error }}</p>
      <AxButton variant="outline" size="sm" @click="doScan">重试</AxButton>
    </div>

    <template v-else-if="scanResult">
      <!-- Tab bar -->
      <nav class="flex items-center gap-1 px-4 pt-4 pb-3 shrink-0 border-b border-[#e9e9e7]">
        <button
          v-for="kind in kindTabs" :key="kind"
          class="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
          :class="activeKindTab === kind
            ? 'bg-[#171717] text-white'
            : 'bg-[#f4f4f3] text-[#575757] hover:bg-[#e9e9e7]'"
          @click="activeKindTab = kind"
        >
          <span class="material-symbols-outlined text-sm align-text-bottom mr-0.5">{{ kindIcon[kind] || "inventory_2" }}</span>
          {{ kindLabel[kind] || kind }}
          <span class="ml-1 opacity-60">{{ dataByKind[kind]?.length ?? 0 }}</span>
        </button>
      </nav>

      <!-- List -->
      <div class="flex-1 overflow-y-auto px-4 py-2">
        <div
          v-for="item in currentKindItems"
          :key="activeKindTab + ':' + n(item) + ':' + (item.platform || '')"
          class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-[#f4f4f3] transition-colors group cursor-pointer"
          :class="{ 'bg-[#f8f8f7]': hv(item) }"
          @click="hv(item) && toggleVersions(n(item))"
        >
          <!-- name + desc -->
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="text-sm text-[#171717] truncate">{{ n(item) }}</span>
              <span v-if="hv(item)" class="shrink-0 text-[10px] text-indigo-500 bg-indigo-50 rounded px-1">v{{ vc(item) }}</span>
            </div>
            <p v-if="d(item)" class="text-xs text-[#999] truncate mt-0.5">{{ d(item) }}</p>
          </div>

          <!-- meta -->
          <div class="flex items-center gap-2 shrink-0 text-xs text-[#aaa]">
            <span v-if="isAllPlatforms" class="bg-[#efefed] rounded px-1.5 py-0.5 text-[11px] text-[#888]">{{ pl(item) }}</span>
            <code class="hidden sm:inline text-[11px] text-[#bbb] truncate max-w-[120px]">{{ p(item) }}</code>
            <span v-if="hv(item)" class="material-symbols-outlined text-sm transition-transform duration-200" :class="{ 'rotate-180': expandedVersions.has(n(item)) }">expand_more</span>
          </div>
        </div>

        <!-- 版本展开 -->
        <div
          v-for="verItem in currentKindItems.filter(i => hv(i) && expandedVersions.has(n(i)))"
          :key="'ver-' + n(verItem)"
          class="ml-6 border-l-2 border-indigo-100 pl-4 space-y-0.5 mb-1"
        >
          <div v-for="(ver, vi) in vs(verItem)" :key="vi" class="flex items-center justify-between py-1 px-2 rounded text-xs">
            <span class="text-[#555]">{{ ver.platformLabel }}</span>
            <div class="flex items-center gap-3">
              <code class="text-[11px] text-[#aaa] truncate max-w-[180px]">{{ ver.path }}</code>
              <code class="text-[10px] text-[#bbb]">{{ ver.contentHash?.slice(0, 8) }}</code>
            </div>
          </div>
        </div>

        <div v-if="!currentKindItems.length" class="text-center py-12 text-sm text-[#bbb]">暂无</div>
      </div>
    </template>

    <div v-else class="flex flex-col items-center justify-center flex-1 gap-2">
      <span class="material-symbols-outlined text-3xl text-[#ddd]">inventory_2</span>
      <p class="text-sm text-[#bbb]">暂无扫描结果</p>
    </div>
  </div>
</template>
