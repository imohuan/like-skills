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

const loading = ref(false)
const error = ref("")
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
  skill: "技能",
  command: "命令",
  agent: "Agent",
  mcp: "MCP 服务",
  hook: "Hook",
  rule: "规则",
}

const kindIcon: Record<string, string> = {
  skill: "code",
  command: "terminal",
  agent: "smart_toy",
  mcp: "cable",
  hook: "link",
  rule: "description",
}

async function doScan() {
  loading.value = true
  error.value = ""
  scanResult.value = null
  try {
    const result = await api.scanPlatform(props.platform, "global")
    if (!cancelled) scanResult.value = result
  } catch (e: any) {
    error.value = e?.message || "扫描失败"
  }
  loading.value = false
}

// 自动扫描

let cancelled = false
onBeforeUnmount(() => { cancelled = true })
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
            <span class="material-symbols-outlined text-base">{{ kindIcon[kind] || "inventory_2" }}</span>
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
