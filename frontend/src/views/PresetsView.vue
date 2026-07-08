<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import api from '../api'
import type { Preset, PresetItem, IndexEntry } from '../types'

const presets = ref<Preset[]>([])
const loading = ref(false)
const showCreate = ref(false)
const editingPreset = ref<Preset | null>(null)

// Available items for adding to preset
const allSkills = ref<IndexEntry[]>([])
const allPrompts = ref<IndexEntry[]>([])
const allMcp = ref<IndexEntry[]>([])

// Create/edit form
const presetForm = ref({
  name: '',
  description: '',
  tags: '',
})

// Item picker
const showItemPicker = ref(false)
const pickerType = ref<'skill' | 'prompt' | 'mcp'>('skill')
const pickerItems = computed<IndexEntry[]>(() => {
  if (pickerType.value === 'skill') return allSkills.value
  if (pickerType.value === 'prompt') return allPrompts.value
  return allMcp.value
})

// Target form options for prompts
const targetFormOptions = (platform: string) => {
  const forms: Record<string, string[]> = {
    'claude-code': ['commands', 'agent', 'skill'],
    'cursor': ['rules'],
    'codex': ['agents-md'],
    'workbuddy': ['skill'],
  }
  return forms[platform] || ['commands']
}

onMounted(async () => {
  loading.value = true
  const [p, s, pr, m] = await Promise.all([
    api.getPresets(),
    api.getSkills(),
    api.getPrompts(),
    api.getMcp(),
  ])
  presets.value = p
  allSkills.value = s
  allPrompts.value = pr
  allMcp.value = m
  loading.value = false
})

function openCreate() {
  editingPreset.value = null
  presetForm.value = { name: '', description: '', tags: '' }
  showCreate.value = true
}

function openEdit(preset: Preset) {
  editingPreset.value = { ...preset, items: preset.items || [], tags: preset.tags || [] }
  presetForm.value = {
    name: preset.name,
    description: preset.description,
    tags: (preset.tags || []).join(', '),
  }
  showCreate.value = true
}

async function savePreset() {
  const preset: Preset = {
    id: editingPreset.value?.id || `preset-${Date.now()}`,
    name: presetForm.value.name,
    description: presetForm.value.description,
    tags: presetForm.value.tags.split(',').map(t => t.trim()).filter(Boolean),
    repoId: 'main',
    items: editingPreset.value?.items || [],
    source: 'manual',
    platform: '',
    scope: '',
    createdAt: editingPreset.value?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  const saved = await api.createPreset(preset)
  if (editingPreset.value) {
    const idx = presets.value.findIndex(p => p.id === saved.id)
    if (idx >= 0) presets.value[idx] = saved
  } else {
    presets.value.push(saved)
  }
  showCreate.value = false
}

async function deletePreset(id: string) {
  await api.deletePreset(id)
  presets.value = presets.value.filter(p => p.id !== id)
}

function addItemToPreset(type: string, name: string, opts?: { targetForm?: string }) {
  if (!editingPreset.value) return
  const entry = pickerItems.value.find(i => i.name === name)
  if (!entry) return
  const item: PresetItem = {
    type,
    name: entry.name,
    version: entry.version,
    contentHash: entry.contentHash,
    ...opts,
  }
  if (!editingPreset.value.items.some(i => i.type === type && i.name === name)) {
    editingPreset.value.items.push(item)
  }
  showItemPicker.value = false
}

function removeItemFromPreset(index: number) {
  if (!editingPreset.value) return
  editingPreset.value.items.splice(index, 1)
}

function getItemCount(p: Preset): number {
  return (p.items || []).length
}

function typeName(t: string): string {
  return t === 'skill' ? '技能' : t === 'prompt' ? '提示词' : 'MCP'
}

function typeColor(t: string): string {
  if (t === 'skill') return 'bg-blue-100 text-blue-700'
  if (t === 'prompt') return 'bg-green-100 text-green-700'
  return 'bg-purple-100 text-purple-700'
}

// Available items not yet in the preset
const availableSkills = computed(() =>
  allSkills.value.filter(s => !(editingPreset.value?.items || []).some(i => i.type === 'skill' && i.name === s.name))
)
const availablePrompts = computed(() =>
  allPrompts.value.filter(p => !(editingPreset.value?.items || []).some(i => i.type === 'prompt' && i.name === p.name))
)
const availableMcp = computed(() =>
  allMcp.value.filter(m => !(editingPreset.value?.items || []).some(i => i.type === 'mcp' && i.name === m.name))
)
</script>

<template>
  <div class="p-margin">
    <div class="flex items-center gap-ax-md mb-margin">
      <h3 class="text-headline-md text-on-surface flex-1">预设管理</h3>
      <AxButton variant="primary" size="lg" icon="add" @click="openCreate">新建预设</AxButton>
    </div>

    <div v-if="loading" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
      <p class="mt-ax-sm">加载中...</p>
    </div>

    <!-- Preset cards -->
    <div v-if="!loading && presets.length" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-ax-md">
      <div
        v-for="p in presets"
        :key="p.id"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow"
      >
        <!-- Header -->
        <div class="flex items-start justify-between mb-ax-sm">
          <div class="flex items-center gap-ax-xs min-w-0">
            <span class="material-symbols-outlined text-primary flex-shrink-0">package_2</span>
            <h4 class="text-body-lg font-semibold text-on-surface truncate">{{ p.name }}</h4>
          </div>
          <span
            :class="[
              'px-ax-xs py-0.5 rounded text-xs font-mono flex-shrink-0',
              p.source === 'export' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
            ]"
          >{{ p.source === 'export' ? '导出' : '手动' }}</span>
        </div>

        <p class="text-body-sm text-on-surface-variant mb-ax-sm line-clamp-2">{{ p.description }}</p>

        <!-- Items preview -->
        <div v-if="(p.items || []).length" class="flex flex-wrap gap-ax-xs mb-ax-sm">
          <span
            v-for="item in (p.items || []).slice(0, 5)"
            :key="item.type + item.name"
            :class="['px-ax-xs py-0.5 rounded text-xs', typeColor(item.type)]"
          >
            {{ item.name }}
            <span v-if="item.targetForm" class="opacity-70 ml-ax-xs">→ {{ item.targetForm }}</span>
          </span>
          <span v-if="(p.items || []).length > 5" class="px-ax-xs py-0.5 rounded bg-surface-container text-on-surface-variant text-xs">+{{ (p.items || []).length - 5 }}</span>
        </div>

        <div class="flex items-center gap-ax-sm text-body-sm text-on-surface-variant mb-ax-md">
          <span>{{ getItemCount(p) }} 项</span>
          <span v-if="p.platform" class="px-ax-xs py-0.5 rounded bg-surface-container text-xs">{{ p.platform }}</span>
        </div>

        <!-- Actions -->
        <div class="flex gap-ax-sm">
          <AxButton variant="primary" size="sm" icon="install_desktop" block>安装</AxButton>
          <AxButton variant="outline" size="sm" icon="edit" block @click="openEdit(p)">编辑</AxButton>
          <AxButton variant="ghost" size="sm" icon="delete" @click="deletePreset(p.id)" />
        </div>
      </div>
    </div>

    <div v-if="!loading && !presets.length" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined text-4xl mb-ax-sm block">package_2</span>
      <p class="text-body-lg text-on-surface mb-ax-xs">暂无预设</p>
      <p class="text-body-sm">创建一个预设，将技能+MCP+提示词组合成套，一键安装到多个平台</p>
    </div>

    <!-- Create/Edit Preset Dialog -->
    <AxDialog v-model="showCreate" :title="editingPreset ? '编辑预设' : '新建预设'" icon="package_2" max-width="max-w-2xl">
      <template #default="{ close, setFocusableRef }">
        <div class="space-y-ax-md">
          <!-- Basic info -->
          <div class="grid grid-cols-2 gap-ax-md">
            <div>
              <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">名称</label>
              <AxInput v-model="presetForm.name" placeholder="预设名称" size="lg" :ref="setFocusableRef" />
            </div>
            <div>
              <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">标签（逗号分隔）</label>
              <AxInput v-model="presetForm.tags" placeholder="如 frontend, dev-kit" size="lg" />
            </div>
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">描述</label>
            <AxInput v-model="presetForm.description" placeholder="描述这个预设的用途" size="lg" />
          </div>

          <!-- Items list -->
          <div v-if="editingPreset">
            <div class="flex items-center justify-between mb-ax-sm">
              <label class="text-body-sm font-semibold text-on-surface">包含条目 ({{ editingPreset.items?.length || 0 }})</label>
              <div class="flex gap-ax-xs">
                <AxButton
                  variant="outline" size="sm" icon="add"
                  :disabled="!availableSkills.length"
                  @click="pickerType = 'skill'; showItemPicker = true"
                >技能</AxButton>
                <AxButton
                  variant="outline" size="sm" icon="add"
                  :disabled="!availablePrompts.length"
                  @click="pickerType = 'prompt'; showItemPicker = true"
                >提示词</AxButton>
                <AxButton
                  variant="outline" size="sm" icon="add"
                  :disabled="!availableMcp.length"
                  @click="pickerType = 'mcp'; showItemPicker = true"
                >MCP</AxButton>
              </div>
            </div>

            <div v-if="editingPreset.items?.length" class="space-y-ax-xs max-h-48 overflow-y-auto">
              <div
                v-for="(item, i) in editingPreset.items || []"
                :key="item.type + item.name"
                class="flex items-center gap-ax-sm px-ax-sm py-ax-xs rounded-lg bg-surface-container-low"
              >
                <span :class="['px-ax-xs py-0.5 rounded text-xs font-mono', typeColor(item.type)]">{{ typeName(item.type) }}</span>
                <span class="flex-1 text-body-sm text-on-surface">{{ item.name }}</span>
                <span class="text-body-sm text-on-surface-variant">v{{ item.version }}</span>
                <!-- targetForm for prompts -->
                <AxSelect
                  v-if="item.type === 'prompt'"
                  :model-value="item.targetForm || 'commands'"
                  :options="targetFormOptions('claude-code').map(f => ({ value: f, label: f }))"
                  placeholder="目标形式"
                  size="xs"
                  trigger-max-width="100px"
                  @update:model-value="item.targetForm = $event as string"
                />
                <AxButton variant="ghost" size="icon-xs" icon="close" @click="removeItemFromPreset(i)" />
              </div>
            </div>

            <div v-else class="text-center py-ax-md text-on-surface-variant text-body-sm">
              点击上方按钮添加条目
            </div>
          </div>
        </div>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" @click="close">取消</AxButton>
        <AxButton variant="primary" :disabled="!presetForm.name" @click="savePreset()">
          {{ editingPreset ? '保存' : '创建' }}
        </AxButton>
      </template>
    </AxDialog>

    <!-- Item Picker Dialog -->
    <AxDialog v-model="showItemPicker" :title="`选择${typeName(pickerType)}`" :icon="pickerType === 'skill' ? 'code' : pickerType === 'prompt' ? 'chat' : 'cable'" max-width="max-w-lg">
      <template #default>
        <div class="space-y-ax-xs max-h-64 overflow-y-auto">
          <div
            v-for="item in (pickerType === 'skill' ? availableSkills : pickerType === 'prompt' ? availablePrompts : availableMcp)"
            :key="item.name"
            class="flex items-center gap-ax-sm px-ax-sm py-ax-sm rounded-lg hover:bg-surface-container-low cursor-pointer"
            @click="addItemToPreset(pickerType, item.name)"
          >
            <span class="material-symbols-outlined text-on-surface-variant">{{ pickerType === 'skill' ? 'code' : pickerType === 'prompt' ? 'chat' : 'cable' }}</span>
            <div class="flex-1 min-w-0">
              <p class="text-body-sm font-semibold text-on-surface">{{ item.name }}</p>
              <p class="text-body-sm text-on-surface-variant truncate">{{ item.description }}</p>
            </div>
            <span class="text-body-sm text-on-surface-variant">v{{ item.version }}</span>
          </div>
          <div v-if="(pickerType === 'skill' && !availableSkills.length) || (pickerType === 'prompt' && !availablePrompts.length) || (pickerType === 'mcp' && !availableMcp.length)" class="text-center py-ax-md text-on-surface-variant text-body-sm">
            没有可添加的{{ typeName(pickerType) }}
          </div>
        </div>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" @click="close">取消</AxButton>
      </template>
    </AxDialog>
  </div>
</template>
