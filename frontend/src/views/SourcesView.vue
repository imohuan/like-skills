<script setup lang="ts">
import { ref, onMounted } from 'vue'
import api from '../api'
import type { SourceEntry } from '../types'

const sources = ref<SourceEntry[]>([])
const loading = ref(false)
const showAdd = ref(false)

// Add source form
const newSource = ref({ name: '', url: '', adapter: 'vercel-skills', tags: '' })

onMounted(async () => {
  loading.value = true
  sources.value = await api.getSources()
  loading.value = false
})

async function removeSource(id: string) {
  await api.removeSource(id)
  sources.value = sources.value.filter(s => s.id !== id)
}

async function addSource() {
  if (!newSource.value.name || !newSource.value.url) return
  const source: SourceEntry = {
    id: `src-${Date.now()}`,
    name: newSource.value.name,
    type: 'skill',
    adapter: newSource.value.adapter,
    url: newSource.value.url,
    tags: newSource.value.tags.split(',').map(t => t.trim()).filter(Boolean),
    addedAt: new Date().toISOString(),
    installCmd: `npx skills add ${newSource.value.url}`,
  }
  const saved = await api.addSource(source)
  sources.value.push(saved)
  newSource.value = { name: '', url: '', adapter: 'vercel-skills', tags: '' }
  showAdd.value = false
}

const adapterOptions = [
  { value: 'vercel-skills', label: 'Vercel Skills' },
  { value: 'npm', label: 'npm' },
  { value: 'workbuddy', label: 'WorkBuddy' },
  { value: 'custom', label: '自定义' },
]
</script>

<template>
  <div class="p-margin">
    <div class="flex items-center gap-ax-md mb-margin">
      <h3 class="text-headline-md text-on-surface flex-1">外部源管理</h3>
      <AxButton variant="primary" size="lg" icon="add" @click="showAdd = true">添加源</AxButton>
    </div>

    <div v-if="loading" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
      <p class="mt-ax-sm">加载中...</p>
    </div>

    <!-- Source cards -->
    <div v-if="!loading && sources.length" class="space-y-ax-sm">
      <div
        v-for="src in sources"
        :key="src.id"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow flex items-center gap-ax-md"
      >
        <span class="material-symbols-outlined text-2xl text-primary">cloud</span>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-ax-sm mb-ax-xs">
            <h4 class="text-body-lg font-semibold text-on-surface">{{ src.name }}</h4>
            <span class="px-ax-xs py-0.5 rounded text-xs font-mono bg-surface-container text-on-surface-variant">{{ src.adapter }}</span>
          </div>
          <p class="text-body-sm text-on-surface-variant truncate">{{ src.url }}</p>
          <div class="flex gap-ax-xs mt-ax-xs">
            <span v-for="tag in src.tags" :key="tag" class="px-ax-xs py-0.5 rounded-full bg-surface-container-low text-body-sm text-on-surface-variant">{{ tag }}</span>
          </div>
        </div>
        <div class="flex gap-ax-xs">
          <AxButton variant="outline" size="sm" icon="sync">同步</AxButton>
          <AxButton variant="ghost" size="icon" icon="delete" @click="removeSource(src.id)" />
        </div>
      </div>
    </div>

    <div v-if="!loading && !sources.length" class="text-center py-margin text-on-surface-variant">
      <span class="material-symbols-outlined text-4xl mb-ax-sm block">cloud_download</span>
      <p class="text-body-lg text-on-surface mb-ax-xs">暂无外部源</p>
      <p class="text-body-sm">添加 vercel-skills / npm 等外部内容源，便可在市场中搜索安装</p>
    </div>

    <!-- Add source dialog -->
    <AxDialog v-model="showAdd" title="添加外部源" icon="cloud_download" max-width="max-w-lg">
      <template #default="{ close, setFocusableRef }">
        <div class="space-y-ax-md">
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">名称</label>
            <AxInput v-model="newSource.name" placeholder="如 Vercel Agent Skills" size="lg" :ref="setFocusableRef" />
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">URL</label>
            <AxInput v-model="newSource.url" placeholder="如 https://github.com/vercel-labs/agent-skills" size="lg" />
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">适配器</label>
            <AxSelect v-model="newSource.adapter" :options="adapterOptions" size="lg" />
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">标签（逗号分隔）</label>
            <AxInput v-model="newSource.tags" placeholder="如 official, frontend" size="lg" />
          </div>
        </div>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" @click="close">取消</AxButton>
        <AxButton variant="primary" :disabled="!newSource.name || !newSource.url" @click="addSource()">添加</AxButton>
      </template>
    </AxDialog>
  </div>
</template>
