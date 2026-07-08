<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import api from '../api'
import type { IndexEntry } from '../types'
import { detectImportCandidate } from '../importDetection'
import EditItemDialog from '../components/EditItemDialog.vue'
import { toast } from 'vue-sonner'

const prompts = ref<IndexEntry[]>([])
const searchQuery = ref('')
const loading = ref(false)
const showEditDialog = ref(false)
const editMode = ref<'create' | 'edit' | 'view'>('edit')
const editName = ref('')

const filteredPrompts = computed(() => {
  if (!searchQuery.value) return prompts.value
  const q = searchQuery.value.toLowerCase()
  return prompts.value.filter(p =>
    p.name.toLowerCase().includes(q) ||
    p.description.toLowerCase().includes(q) ||
    p.tags.some(t => t.toLowerCase().includes(q))
  )
})

onMounted(async () => {
  loading.value = true
  prompts.value = await api.getPrompts()
  loading.value = false
})

function openPrompt(name: string) {
  editMode.value = 'view'
  editName.value = name
  showEditDialog.value = true
}

function editPrompt(name: string) {
  editMode.value = 'edit'
  editName.value = name
  showEditDialog.value = true
}

function createPrompt() {
  editMode.value = 'create'
  editName.value = ''
  showEditDialog.value = true
}

async function handleSaved() {
  prompts.value = await api.getPrompts()
}

function handleDragOver(e: DragEvent) {
  e.preventDefault()
}

async function handleDrop(e: DragEvent) {
  e.preventDefault()
  const files = e.dataTransfer?.files
  if (!files?.length) return
  const candidate = detectImportCandidate(Array.from(files))
  if (!candidate) return
  await api.importItem(candidate.type, candidate.name, candidate.files)
  prompts.value = await api.getPrompts()
}

async function deletePrompt(name: string) {
  await api.removePrompt(name)
  prompts.value = prompts.value.filter(p => p.name !== name)
}
</script>

<template>
  <div class="p-margin">
    <!-- Search & Actions -->
    <div class="flex items-center gap-ax-md mb-margin">
      <div class="flex-1 max-w-md">
        <AxInput v-model="searchQuery" placeholder="搜索提示词..." size="lg">
          <template #prefix>
            <span class="material-symbols-outlined text-on-surface-variant">search</span>
          </template>
        </AxInput>
      </div>
      <AxButton variant="primary" size="lg" icon="add" @click="createPrompt">
        新建
      </AxButton>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
      <p class="mt-ax-sm">加载中...</p>
    </div>

    <!-- Card Grid -->
    <div v-if="filteredPrompts.length" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-ax-md">
      <div
        v-for="prompt in filteredPrompts"
        :key="prompt.name"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow hover:border-outline transition-colors cursor-pointer"
        @click="openPrompt(prompt.name)"
      >
        <div class="flex items-start justify-between mb-ax-sm">
          <div class="flex items-center gap-ax-xs">
            <span class="material-symbols-outlined text-primary">chat</span>
            <h3 class="text-body-lg font-semibold text-on-surface">{{ prompt.name }}</h3>
          </div>
          <AxDropdown trigger="click">
            <template #trigger="{ toggle }">
              <AxButton variant="ghost" size="icon" icon="more_vert" @click="toggle" />
            </template>
            <template #default="{ close }">
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); openPrompt(prompt.name)">打开</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); editPrompt(prompt.name)">编辑</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-error-container text-error text-body-sm" @click="close(); deletePrompt(prompt.name)">删除</button>
            </template>
          </AxDropdown>
        </div>

        <p class="text-body-sm text-on-surface-variant mb-ax-sm line-clamp-2">{{ prompt.description }}</p>

        <div class="flex items-center gap-ax-sm text-body-sm">
          <span v-if="prompt.group" class="px-ax-xs py-0.5 rounded bg-surface-container text-on-surface-variant font-mono text-xs">{{ prompt.group }}</span>
          <span class="text-on-surface-variant/60">v{{ prompt.version }}</span>
        </div>

        <div v-if="prompt.tags.length" class="flex flex-wrap gap-ax-xs mt-ax-sm">
          <span v-for="tag in prompt.tags" :key="tag" class="px-ax-sm py-0.5 rounded-full bg-surface-container-low text-body-sm text-on-surface-variant">{{ tag }}</span>
        </div>
      </div>
    </div>

    <div
      v-if="!loading && !prompts.length"
      class="text-center py-margin text-on-surface-variant border-2 border-dashed border-outline-variant rounded-xl hover:border-primary transition-colors"
      @dragover="handleDragOver"
      @drop="handleDrop"
    >
      <span class="material-symbols-outlined text-4xl mb-ax-sm block">chat</span>
      <p class="text-body-lg text-on-surface mb-ax-xs">暂无提示词</p>
      <p class="text-body-sm">点击"新建"创建第一个提示词</p>
    </div>

    <div v-if="!loading && searchQuery && !filteredPrompts.length && prompts.length" class="text-center py-margin text-on-surface-variant">
      <p>未找到匹配 "{{ searchQuery }}" 的提示词</p>
    </div>
    <EditItemDialog
      v-model="showEditDialog"
      type="prompt"
      :mode="editMode"
      :initial-name="editName"
      @saved="handleSaved"
    />
</div>
</template>
