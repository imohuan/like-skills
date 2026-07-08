<script setup lang="ts">
import { ref } from 'vue'
import api from '../api'
import type { SearchResult } from '../types'

const query = ref('')
const adapter = ref('vercel-skills')
const results = ref<SearchResult[]>([])
const searching = ref(false)
const installing = ref<string | null>(null)

const adapterOptions = [
  { value: '', label: '全部来源' },
  { value: 'vercel-skills', label: 'Vercel Skills' },
  { value: 'npm', label: 'npm (MCP)' },
  { value: 'workbuddy', label: 'WorkBuddy' },
]

async function doSearch() {
  if (!query.value.trim()) return
  searching.value = true
  try {
    results.value = await api.searchMarket(query.value, adapter.value || undefined)
  } catch {
    results.value = []
  }
  searching.value = false
}

function resultKey(r: SearchResult) {
  return `${r.adapter}:${r.source}`
}

function typeLabel(t: string): string {
  if (t === 'skill') return '技能'
  if (t === 'mcp') return 'MCP'
  if (t === 'prompt') return '提示词'
  return t
}

function typeIcon(t: string): string {
  if (t === 'skill') return 'code'
  if (t === 'mcp') return 'cable'
  if (t === 'prompt') return 'chat'
  return 'category'
}

function typeBadgeClass(t: string): string {
  if (t === 'skill') return 'bg-primary-container text-on-primary-container'
  if (t === 'mcp') return 'bg-tertiary-container text-on-tertiary-container'
  if (t === 'prompt') return 'bg-secondary-container text-on-secondary-container'
  return 'bg-surface-container text-on-surface-variant'
}

async function doInstall(r: SearchResult) {
  const key = resultKey(r)
  installing.value = key
  try {
    await api.installFromMarket(r.adapter, r.source)
    results.value = results.value.filter(item => resultKey(item) !== key)
  } catch {
    // handle error
  }
  installing.value = null
}
</script>

<template>
  <div class="p-margin">
    <div class="max-w-2xl">
      <h3 class="text-headline-md text-on-surface mb-ax-md">技能市场</h3>

      <!-- Search bar -->
      <div class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow mb-margin">
        <div class="flex items-end gap-ax-sm mb-ax-md">
          <div class="flex-1">
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">搜索关键词</label>
            <AxInput
              v-model="query"
              placeholder="搜索技能 (如 react, tdd, frontend)..."
              size="lg"
              @keydown.enter="doSearch"
            >
              <template #prefix>
                <span class="material-symbols-outlined text-on-surface-variant">search</span>
              </template>
            </AxInput>
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">来源</label>
            <AxSelect
              v-model="adapter"
              :options="adapterOptions"
              size="lg"
              trigger-max-width="160px"
            />
          </div>
          <AxButton variant="primary" size="lg" @click="doSearch" :disabled="!query.trim() || searching">
            搜索
          </AxButton>
        </div>
      </div>

      <!-- Results -->
      <div v-if="searching" class="text-center py-margin text-on-surface-variant">
        <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
        <p class="mt-ax-sm">搜索中...</p>
      </div>

      <div v-if="!searching && results.length" class="space-y-ax-sm">
        <div
          v-for="r in results"
          :key="resultKey(r)"
          class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow flex items-center gap-ax-md"
        >
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-ax-sm mb-ax-xs">
              <span class="material-symbols-outlined text-lg" :class="typeBadgeClass(r.type)">{{ typeIcon(r.type) }}</span>
              <h4 class="text-body-lg font-semibold text-on-surface">{{ r.name }}</h4>
              <span class="px-ax-xs py-0.5 rounded text-xs font-semibold" :class="typeBadgeClass(r.type)">{{ typeLabel(r.type) }}</span>
              <span v-if="r.version" class="px-ax-xs py-0.5 rounded text-xs font-mono bg-surface-container text-on-surface-variant">v{{ r.version }}</span>
              <span v-if="r.installs != null" class="px-ax-xs py-0.5 rounded text-xs font-mono bg-surface-container text-on-surface-variant">{{ r.installs }} 安装</span>
            </div>
            <p class="text-body-sm text-on-surface-variant line-clamp-2 mb-ax-sm">{{ r.description }}</p>
            <div v-if="r.tags?.length" class="flex gap-ax-xs">
              <span v-for="tag in r.tags" :key="tag" class="px-ax-xs py-0.5 rounded-full bg-surface-container-low text-body-sm text-on-surface-variant">{{ tag }}</span>
            </div>
            <div class="flex items-center gap-ax-xs mt-ax-sm text-body-sm text-on-surface-variant">
              <span class="material-symbols-outlined text-sm">link</span>
              <span class="truncate">{{ r.source }}</span>
              <span class="px-ax-xs py-0.5 rounded text-xs bg-surface-container">{{ r.adapter }}</span>
            </div>
          </div>
          <AxButton
            variant="outline"
            size="lg"
            icon="download"
            :disabled="installing === resultKey(r)"
            @click="doInstall(r)"
          >
            {{ installing === resultKey(r) ? '安装中...' : '安装' }}
          </AxButton>
        </div>
      </div>

      <div v-if="!searching && query && !results.length" class="text-center py-margin text-on-surface-variant">
        <span class="material-symbols-outlined text-3xl mb-ax-sm block">search_off</span>
        <p class="text-body-lg text-on-surface">未找到匹配 "{{ query }}" 的技能</p>
        <p class="text-body-sm mt-ax-xs">尝试换个关键词或切换来源</p>
      </div>

      <div v-if="!searching && !query" class="text-center py-margin text-on-surface-variant">
        <span class="material-symbols-outlined text-4xl mb-ax-sm block">storefront</span>
        <p class="text-body-lg text-on-surface mb-ax-xs">搜索技能市场</p>
        <p class="text-body-sm">输入关键词搜索 vercel-skills、npm、WorkBuddy 等来源的技能</p>
      </div>
    </div>
  </div>
</template>
