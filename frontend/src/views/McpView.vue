<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import api from '../api'
import type { IndexEntry } from '../types'
import { detectImportCandidate } from '../importDetection'
import EditItemDialog from '../components/EditItemDialog.vue'
import { toast } from 'vue-sonner'

const mcpList = ref<IndexEntry[]>([])
const searchQuery = ref('')
const loading = ref(false)
const typeFilter = ref<'all' | 'mcp-config' | 'mcp-code'>('all')
const showEditDialog = ref(false)
const editMode = ref<'create' | 'edit' | 'view'>('edit')
const editName = ref('')

const filteredMcp = computed(() => {
  let list = mcpList.value
  if (typeFilter.value !== 'all') {
    list = list.filter(m => m.type === typeFilter.value)
  }
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase()
    list = list.filter(m =>
      m.name.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q) ||
      m.tags.some(t => t.toLowerCase().includes(q))
    )
  }
  return list
})

onMounted(async () => {
  loading.value = true
  mcpList.value = await api.getMcp()
  loading.value = false
})

function openMcp(name: string, type: string) {
  if (type === 'mcp-code') {
    toast.info('代码型 MCP 当前不支持在线编辑，请到本地仓库目录编辑')
    return
  }
  editMode.value = 'view'
  editName.value = name
  showEditDialog.value = true
}

function editMcp(name: string, type: string) {
  if (type === 'mcp-code') {
    toast.info('代码型 MCP 当前不支持在线编辑，请到本地仓库目录编辑')
    return
  }
  editMode.value = 'edit'
  editName.value = name
  showEditDialog.value = true
}

function createMcp() {
  editMode.value = 'create'
  editName.value = ''
  showEditDialog.value = true
}

async function handleSaved() {
  mcpList.value = await api.getMcp()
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
  mcpList.value = await api.getMcp()
}

async function deleteMcp(name: string) {
  await api.removeMcp(name)
  mcpList.value = mcpList.value.filter(m => m.name !== name)
}

function typeLabel(type: string): string {
  return type === 'mcp-config' ? '配置型' : type === 'mcp-code' ? '代码型' : type
}
</script>

<template>
  <div class="p-margin">
    <!-- Search & Filters -->
    <div class="flex items-center gap-ax-md mb-margin flex-wrap">
      <div class="flex-1 min-w-[200px] max-w-md">
        <AxInput v-model="searchQuery" placeholder="搜索 MCP..." size="lg">
          <template #prefix>
            <span class="material-symbols-outlined text-on-surface-variant">search</span>
          </template>
        </AxInput>
      </div>
      <div class="flex gap-ax-xs bg-surface-container-low rounded-xl p-ax-xs">
        <button
          v-for="opt in [{ v: 'all', l: '全部' }, { v: 'mcp-config', l: '配置型' }, { v: 'mcp-code', l: '代码型' }]"
          :key="opt.v"
          @click="typeFilter = opt.v as any"
          :class="[
            'px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors',
            typeFilter === opt.v ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant'
          ]"
        >{{ opt.l }}</button>
      </div>
      <AxButton variant="primary" size="lg" icon="add" @click="createMcp">添加</AxButton>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
      <p class="mt-ax-sm">加载中...</p>
    </div>

    <!-- Card Grid -->
    <div v-if="filteredMcp.length" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-ax-md">
      <div
        v-for="mcp in filteredMcp"
        :key="mcp.name"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow hover:border-outline transition-colors cursor-pointer"
        @click="openMcp(mcp.name, mcp.type)"
      >
        <div class="flex items-start justify-between mb-ax-sm">
          <div class="flex items-center gap-ax-xs min-w-0">
            <span class="material-symbols-outlined text-primary flex-shrink-0">cable</span>
            <h3 class="text-body-lg font-semibold text-on-surface truncate">{{ mcp.name }}</h3>
          </div>
          <AxDropdown trigger="click">
            <template #trigger="{ toggle }">
              <AxButton variant="ghost" size="icon" icon="more_vert" @click="toggle" />
            </template>
            <template #default="{ close }">
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); openMcp(mcp.name, mcp.type)">打开</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); editMcp(mcp.name, mcp.type)">编辑</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-error-container text-error text-body-sm" @click="close(); deleteMcp(mcp.name)">删除</button>
            </template>
          </AxDropdown>
        </div>

        <p class="text-body-sm text-on-surface-variant mb-ax-sm line-clamp-2">{{ mcp.description }}</p>

        <!-- Type badge -->
        <div class="flex items-center gap-ax-sm mb-ax-sm">
          <span
            :class="[
              'px-ax-xs py-0.5 rounded text-xs font-mono',
              mcp.type === 'mcp-config' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'
            ]"
          >{{ typeLabel(mcp.type) }}</span>
          <span v-if="mcp.group" class="px-ax-xs py-0.5 rounded bg-surface-container text-on-surface-variant font-mono text-xs">{{ mcp.group }}</span>
          <span class="text-on-surface-variant/60 text-xs">v{{ mcp.version }}</span>
        </div>

        <!-- Tags -->
        <div v-if="mcp.tags.length" class="flex flex-wrap gap-ax-xs">
          <span v-for="tag in mcp.tags" :key="tag" class="px-ax-sm py-0.5 rounded-full bg-surface-container-low text-body-sm text-on-surface-variant">{{ tag }}</span>
        </div>
      </div>
    </div>

    <div
      v-if="!loading && !mcpList.length"
      class="text-center py-margin text-on-surface-variant border-2 border-dashed border-outline-variant rounded-xl hover:border-primary transition-colors"
      @dragover="handleDragOver"
      @drop="handleDrop"
    >
      <span class="material-symbols-outlined text-4xl mb-ax-sm block">cable</span>
      <p class="text-body-lg text-on-surface mb-ax-xs">暂无 MCP 服务</p>
      <p class="text-body-sm">点击"添加"添加第一个 MCP 服务</p>
    </div>

    <div v-if="!loading && searchQuery && !filteredMcp.length && mcpList.length" class="text-center py-margin text-on-surface-variant">
      <p>未找到匹配 "{{ searchQuery }}" 的 MCP 服务</p>
    </div>
    <EditItemDialog
      v-model="showEditDialog"
      type="mcp"
      :mode="editMode"
      :initial-name="editName"
      @saved="handleSaved"
    />
</div>
</template>
