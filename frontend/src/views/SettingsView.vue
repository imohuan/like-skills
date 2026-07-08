<script setup lang="ts">
import { ref, onMounted } from 'vue'
import api from '../api'
import type { RepoInfo } from '../types'

const repos = ref<RepoInfo[]>([])
const loading = ref(false)
const showAddRepo = ref(false)
const newRepo = ref({ name: '', url: '' })
const adding = ref(false)

// General settings
const defaultScope = ref<'global' | 'local'>('global')
const autoBackup = ref(true)

onMounted(async () => {
  loading.value = true
  repos.value = await api.listRepos()
  loading.value = false
})

async function switchRepo(id: string) {
  const r = await api.switchRepo(id)
  repos.value = repos.value.map(re => ({
    ...re,
    active: re.id === r.id,
  }))
}

async function addRepo() {
  if (!newRepo.value.name || !newRepo.value.url) return
  adding.value = true
  try {
    const repo = await api.addRepo({
      id: `repo-${Date.now()}`,
      name: newRepo.value.name,
      url: newRepo.value.url,
    })
    repos.value.push(repo)
    newRepo.value = { name: '', url: '' }
    showAddRepo.value = false
  } finally {
    adding.value = false
  }
}

async function removeRepo(id: string) {
  await api.removeRepo(id)
  repos.value = repos.value.filter(r => r.id !== id)
}

async function openRepoFolder(id: string) {
  await api.openRepoFolder(id)
}
</script>

<template>
  <div class="p-margin max-w-2xl">
    <h3 class="text-headline-md text-on-surface mb-margin">设置</h3>

    <!-- Repo management -->
    <section class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow mb-margin">
      <div class="flex items-center justify-between mb-ax-md">
        <h4 class="text-headline-sm text-on-surface">仓库管理</h4>
        <AxButton variant="primary" size="sm" icon="add" @click="showAddRepo = true">添加仓库</AxButton>
      </div>

      <div v-if="loading" class="text-center py-margin text-on-surface-variant">
        <span class="material-symbols-outlined animate-spin text-2xl">progress_activity</span>
        <p class="mt-ax-sm">加载中...</p>
      </div>

      <div v-if="!loading" class="space-y-ax-sm">
        <div
          v-for="r in repos"
          :key="r.id"
          :class="[
            'flex items-center gap-ax-md p-ax-md rounded-xl border transition-colors',
            r.active ? 'border-primary bg-surface-container-low' : 'border-outline-variant hover:border-outline'
          ]"
        >
          <span class="material-symbols-outlined text-2xl flex-shrink-0" :class="r.active ? 'text-primary' : 'text-on-surface-variant'">folder</span>
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-ax-sm mb-ax-xs">
              <h5 class="text-body-lg font-semibold text-on-surface">{{ r.name }}</h5>
              <span v-if="r.active" class="px-ax-xs py-0.5 rounded-full bg-green-100 text-green-700 text-body-sm">当前</span>
            </div>
            <p class="text-body-sm text-on-surface-variant truncate">{{ r.url }}</p>
            <button
              type="button"
              class="mt-ax-xs flex max-w-full items-center gap-ax-xs text-left text-body-sm text-on-surface-variant hover:text-on-surface"
              :title="r.localPath"
              @click="openRepoFolder(r.id)"
            >
              <span class="material-symbols-outlined text-sm flex-shrink-0">folder_open</span>
              <span class="font-mono truncate">{{ r.localPath }}</span>
            </button>
            <div class="flex items-center gap-ax-sm mt-ax-xs">
              <span class="text-body-sm text-on-surface-variant">
                <span class="material-symbols-outlined text-sm align-text-bottom">call_split</span>
                {{ r.branch }}
              </span>
              <span class="text-body-sm text-on-surface-variant">{{ r.commitCount }} commits</span>
              <span :class="['text-body-sm', r.isClean ? 'text-green-600' : 'text-error']">
                {{ r.isClean ? 'Clean' : 'Dirty' }}
              </span>
            </div>
          </div>
          <div class="flex gap-ax-xs">
            <AxButton
              v-if="!r.active"
              variant="outline"
              size="sm"
              @click="switchRepo(r.id)"
            >切换</AxButton>
            <AxButton
              v-if="repos.length > 1"
              variant="ghost"
              size="icon"
              icon="delete"
              @click="removeRepo(r.id)"
            />
          </div>
        </div>
      </div>

      <div v-if="!loading && !repos.length" class="text-center py-ax-md text-on-surface-variant">
        <p class="text-body-sm">暂无仓库，点击"添加仓库"开始</p>
      </div>
    </section>

    <!-- General settings -->
    <section class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow mb-margin">
      <h4 class="text-headline-sm text-on-surface mb-ax-md">通用设置</h4>

      <div class="space-y-ax-md">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-body-lg text-on-surface">默认安装范围</p>
            <p class="text-body-sm text-on-surface-variant">安装 Preset 时的默认 scope</p>
          </div>
          <div class="flex gap-ax-xs bg-surface-container-low rounded-xl p-ax-xs">
            <button
              @click="defaultScope = 'global'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', defaultScope === 'global' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >全局</button>
            <button
              @click="defaultScope = 'local'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', defaultScope === 'local' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >项目</button>
          </div>
        </div>

        <div class="flex items-center justify-between">
          <div>
            <p class="text-body-lg text-on-surface">安装前自动备份</p>
            <p class="text-body-sm text-on-surface-variant">安装 Preset 时自动备份目标平台当前配置到 ~/.like-skills/backups/</p>
          </div>
          <AxSwitch v-model="autoBackup" size="sm" />
        </div>
      </div>
    </section>

    <!-- About -->
    <section class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow">
      <h4 class="text-headline-sm text-on-surface mb-ax-md">关于</h4>
      <div class="space-y-ax-sm text-body-sm text-on-surface-variant">
        <div class="flex justify-between">
          <span>版本</span>
          <span class="font-mono">0.1.0</span>
        </div>
        <div class="flex justify-between">
          <span>数据目录</span>
          <span class="font-mono">~/.like-skills/</span>
        </div>
        <div class="flex justify-between">
          <span>备份目录</span>
          <span class="font-mono">~/.like-skills/backups/</span>
        </div>
        <div class="flex justify-between">
          <span>仓库目录</span>
          <span class="font-mono">~/.like-skills/repos/&lt;id&gt;/</span>
        </div>
      </div>
    </section>

    <!-- Add repo dialog -->
    <AxDialog v-model="showAddRepo" title="添加仓库" icon="folder" max-width="max-w-sm">
      <template #default="{ close, setFocusableRef }">
        <div class="space-y-ax-md">
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">仓库名称</label>
            <AxInput v-model="newRepo.name" placeholder="如 主技能仓库" size="lg" :ref="setFocusableRef" />
          </div>
          <div>
            <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">Git URL</label>
            <AxInput v-model="newRepo.url" placeholder="如 https://github.com/user/my-skills" size="lg" />
          </div>
          <AxAlert type="info">
            仓库将 clone 到 <code class="font-mono">~/.like-skills/repos/&lt;id&gt;/</code>
          </AxAlert>
        </div>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" @click="close">取消</AxButton>
        <AxButton
          variant="primary"
          :disabled="!newRepo.name || !newRepo.url || adding"
          @click="addRepo()"
        >
          {{ adding ? '添加中...' : '添加' }}
        </AxButton>
      </template>
    </AxDialog>
  </div>
</template>
