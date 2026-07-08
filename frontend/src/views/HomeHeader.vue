<script setup lang="ts">
import { computed } from "vue"

type ActiveTab = "skills" | "mcp" | "prompts"

const props = defineProps<{
  activeTab: ActiveTab
  showInstalled: boolean
  installedCount: number
}>()

const emit = defineEmits<{
  "update:activeTab": [value: ActiveTab]
  "toggleInstalled": []
  "add": []
  "openSettings": []
}>()

const tabItems = [
  { key: "skills" as const, label: "技能", icon: "code" },
  { key: "prompts" as const, label: "提示词", icon: "chat" },
  { key: "mcp" as const, label: "MCP", icon: "cable" },
]

const addLabel = computed(() => {
  if (props.activeTab === "skills") return "添加技能"
  if (props.activeTab === "mcp") return "添加 MCP"
  return "添加提示词"
})
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-[#e9e9e7] bg-white/95 backdrop-blur">
    <div class="mx-auto flex h-16 max-w-[1560px] items-center justify-between gap-4 px-6">
      <div class="flex items-center gap-6 min-w-0">
        <div class="flex items-center gap-2 text-lg font-bold tracking-tight text-[#171717] shrink-0">
          <span class="text-primary">⚡</span>
          Like Skills
        </div>
        <nav class="flex items-center gap-1 text-sm font-medium text-[#8d8d8a]">
          <button
            v-for="tab in tabItems"
            :key="tab.key"
            class="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 transition-colors"
            :class="activeTab === tab.key && !showInstalled ? 'bg-[#3c3c3a] text-white shadow-sm' : 'hover:bg-[#efefed] hover:text-[#171717]'"
            @click="emit('update:activeTab', tab.key)"
          >
            <span class="material-symbols-outlined text-base">{{ tab.icon }}</span>
            {{ tab.label }}
          </button>
        </nav>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <AxButton
          :variant="showInstalled ? 'primary' : 'outline'"
          size="lg"
          icon="checklist"
          @click="emit('toggleInstalled')"
        >
          已安装
          <span class="rounded-full bg-[#efefed] px-1.5 text-xs text-[#8d8d8a]">{{ installedCount }}</span>
        </AxButton>
        <AxButton variant="outline" size="lg" icon="add" :aria-label="addLabel" @click="emit('add')">
          {{ addLabel }}
        </AxButton>
        <AxButton variant="ghost" size="icon-lg" icon="settings" aria-label="打开设置" @click="emit('openSettings')" />
      </div>
    </div>
  </header>
</template>
