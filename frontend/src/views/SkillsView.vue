<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import api from '../api'
import type { IndexEntry } from '../types'
import { detectImportCandidate } from '../importDetection'
import EditItemDialog from '../components/EditItemDialog.vue'
import { toast } from 'vue-sonner'

const skills = ref<IndexEntry[]>([])
const searchQuery = ref('')
const loading = ref(false)
const showImportDialog = ref(false)
const showEditDialog = ref(false)
const editMode = ref<'create' | 'edit' | 'view'>('edit')
const editName = ref('')

const filteredSkills = computed(() => {
  if (!searchQuery.value) return skills.value
  const q = searchQuery.value.toLowerCase()
  return skills.value.filter(s =>
    s.name.toLowerCase().includes(q) ||
    s.description.toLowerCase().includes(q) ||
    s.tags.some(t => t.toLowerCase().includes(q))
  )
})

onMounted(async () => {
  loading.value = true
  skills.value = await api.getSkills()
  loading.value = false
})

function handleDragOver(e: DragEvent) {
  e.preventDefault()
}

async function handleDrop(e: DragEvent) {
  e.preventDefault()
  const files = e.dataTransfer?.files
  if (!files?.length) return
  const candidate = detectImportCandidate(Array.from(files))
  if (!candidate) return
  try {
    await api.importItem(candidate.type, candidate.name, candidate.files)
    skills.value = await api.getSkills()
  } catch (e) {
    console.error('Import failed:', e)
  }
}

function openSkill(name: string) {
  editMode.value = 'view'
  editName.value = name
  showEditDialog.value = true
}

function editSkill(name: string) {
  editMode.value = 'edit'
  editName.value = name
  showEditDialog.value = true
}

function createSkill() {
  editMode.value = 'create'
  editName.value = ''
  showEditDialog.value = true
}

async function handleSaved() {
  skills.value = await api.getSkills()
}

async function deleteSkill(name: string) {
  await api.removeSkill(name)
  skills.value = skills.value.filter(s => s.name !== name)
}
</script>

<template>
  <div class="p-margin">
    <!-- Search & Actions -->
    <div class="flex items-center gap-ax-md mb-margin">
      <div class="flex-1 max-w-md">
        <AxInput
          v-model="searchQuery"
          placeholder="搜索技能..."
          size="lg"
        >
          <template #prefix>
            <span class="material-symbols-outlined text-on-surface-variant">search</span>
          </template>
        </AxInput>
      </div>
      <AxButton variant="outline" size="lg" icon="upload" @click="showImportDialog = true">
        导入
      </AxButton>
      <AxButton variant="primary" size="lg" icon="add" @click="createSkill">
        新建
      </AxButton>
    </div>

    <!-- Drop Zone -->
    <div
      v-if="!skills.length && !loading"
      class="border-2 border-dashed border-outline-variant rounded-xl p-margin text-center hover:border-primary transition-colors cursor-pointer"
      @dragover="handleDragOver"
      @drop="handleDrop"
    >
      <span class="material-symbols-outlined text-4xl text-on-surface-variant mb-ax-sm block">cloud_upload</span>
      <p class="text-body-lg text-on-surface mb-ax-xs">拖拽技能文件到此处</p>
      <p class="text-body-sm text-on-surface-variant">支持 .md 文件、目录、.zip 压缩包</p>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
      <p class="mt-ax-sm">加载中...</p>
    </div>

    <!-- Card Grid -->
    <div v-if="filteredSkills.length" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-ax-md">
      <div
        v-for="skill in filteredSkills"
        :key="skill.name"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow hover:border-outline transition-colors cursor-pointer"
        @click="openSkill(skill.name)"
      >
        <!-- Header -->
        <div class="flex items-start justify-between mb-ax-sm">
          <div class="flex items-center gap-ax-xs">
            <span class="material-symbols-outlined text-primary">code</span>
            <h3 class="text-body-lg font-semibold text-on-surface">{{ skill.name }}</h3>
          </div>
          <AxDropdown trigger="click">
            <template #trigger="{ toggle }">
              <AxButton variant="ghost" size="icon" icon="more_vert" @click="toggle" />
            </template>
            <template #default="{ close }">
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); openSkill(skill.name)">打开</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-surface-container-low text-body-sm" @click="close(); editSkill(skill.name)">编辑</button>
              <button class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-error-container text-error text-body-sm" @click="close(); deleteSkill(skill.name)">删除</button>
            </template>
          </AxDropdown>
        </div>

        <!-- Description -->
        <p class="text-body-sm text-on-surface-variant mb-ax-sm line-clamp-2">{{ skill.description }}</p>

        <!-- Meta -->
        <div class="flex items-center gap-ax-sm text-body-sm">
          <span v-if="skill.group" class="px-ax-xs py-0.5 rounded bg-surface-container text-on-surface-variant font-mono text-xs">
            {{ skill.group }}
          </span>
          <span class="text-on-surface-variant/60">v{{ skill.version }}</span>
          <span v-if="skill.origin" class="ml-auto text-on-surface-variant/60 flex items-center gap-ax-xs">
            <span class="material-symbols-outlined text-xs">cloud</span>
            {{ skill.origin.adapter }}
          </span>
        </div>

        <!-- Tags -->
        <div v-if="skill.tags.length" class="flex flex-wrap gap-ax-xs mt-ax-sm">
          <span
            v-for="tag in skill.tags"
            :key="tag"
            class="px-ax-sm py-0.5 rounded-full bg-surface-container-low text-body-sm text-on-surface-variant"
          >{{ tag }}</span>
        </div>
      </div>
    </div>

    <!-- Empty search result -->
    <div v-if="!loading && searchQuery && !filteredSkills.length" class="text-center py-margin text-on-surface-variant">
      <p>未找到匹配 "{{ searchQuery }}" 的技能</p>
    </div>
    <EditItemDialog
      v-model="showEditDialog"
      type="skill"
      :mode="editMode"
      :initial-name="editName"
      @saved="handleSaved"
    />
</div>
</template>
