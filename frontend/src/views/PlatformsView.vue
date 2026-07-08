<script setup lang="ts">
import { ref, onMounted } from 'vue'
import api from '../api'
import type { PlatformInfo, InstallReport } from '../types'

const emit = defineEmits<{ showInstallReport: [reports: InstallReport[]] }>()

const platforms = ref<PlatformInfo[]>([])
const detecting = ref(false)
const installing = ref(false)
const exporting = ref<string | null>(null)
const installReports = ref<InstallReport[]>([])

// Install form
const selectedPreset = ref('')
const selectedPlatforms = ref<string[]>([])
const scope = ref<'global' | 'local'>('global')
const backup = ref(true)
const presets = ref<{ id: string; name: string }[]>([])

// Export form
const exportScope = ref<'global' | 'local'>('global')
const showExportDialog = ref(false)
const exportPlatform = ref('')

onMounted(async () => {
  const [pList, presetList] = await Promise.all([
    api.getPlatforms(),
    api.getPresets(),
  ])
  platforms.value = pList
  presets.value = presetList.map(p => ({ id: p.id, name: p.name }))
})

async function detectPlatforms() {
  detecting.value = true
  platforms.value = await api.detectPlatforms()
  detecting.value = false
}

function togglePlatform(name: string) {
  const idx = selectedPlatforms.value.indexOf(name)
  if (idx >= 0) selectedPlatforms.value.splice(idx, 1)
  else selectedPlatforms.value.push(name)
}

async function doInstall() {
  if (!selectedPreset.value || !selectedPlatforms.value.length) return
  installing.value = true
  try {
    installReports.value = await api.installPreset(
      selectedPreset.value,
      selectedPlatforms.value,
      scope.value,
      undefined,
      backup.value,
    )
    emit('showInstallReport', installReports.value)
  } finally {
    installing.value = false
  }
}

async function doExport(platform: string) {
  exportPlatform.value = platform
  showExportDialog.value = true
}

async function confirmExport() {
  exporting.value = exportPlatform.value
  try {
    const result = await api.exportPreset(exportPlatform.value, exportScope.value)
    if (result?.preset) presets.value.push({ id: result.preset.id, name: result.preset.name })
    showExportDialog.value = false
  } finally {
    exporting.value = null
  }
}

function formIcon(form: string): string {
  const icons: Record<string, string> = {
    'commands': 'terminal',
    'agent': 'smart_toy',
    'rules': 'rule',
    'agents-md': 'description',
    'skill': 'code',
  }
  return icons[form] || 'help'
}
</script>

<template>
  <div class="p-margin">
    <div class="flex items-center gap-ax-md mb-margin">
      <h3 class="text-headline-md text-on-surface flex-1">目标平台</h3>
      <AxButton variant="outline" size="lg" icon="radar" :disabled="detecting" @click="detectPlatforms">
        {{ detecting ? '检测中...' : '重新检测' }}
      </AxButton>
    </div>

    <!-- Platform cards -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-ax-md mb-margin">
      <div
        v-for="p in platforms"
        :key="p.name"
        class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow"
      >
        <div class="flex items-center gap-ax-sm mb-ax-sm">
          <span class="material-symbols-outlined text-2xl" :class="p.installed ? 'text-green-600' : 'text-outline'">devices</span>
          <div class="flex-1">
            <h4 class="text-body-lg font-semibold text-on-surface">{{ p.label }}</h4>
            <p class="text-body-sm text-on-surface-variant font-mono">{{ p.name }}</p>
          </div>
          <span
            :class="[
              'px-ax-sm py-ax-xs rounded-full text-body-sm',
              p.installed ? 'bg-green-100 text-green-700' : 'bg-surface-container text-on-surface-variant'
            ]"
          >{{ p.installed ? '已安装' : '未检测到' }}</span>
        </div>

        <!-- Path -->
        <p v-if="p.path" class="text-body-sm text-on-surface-variant mb-ax-sm truncate">
          <span class="material-symbols-outlined text-sm align-text-bottom">folder</span>
          {{ p.path }}
        </p>

        <!-- Supported prompt forms -->
        <div class="mb-ax-sm">
          <p class="text-body-sm text-on-surface-variant mb-ax-xs">Prompt 支持形式:</p>
          <div class="flex flex-wrap gap-ax-xs">
            <AxTooltip
              v-for="f in p.supportedPromptForms"
              :key="f"
              :content="f === p.defaultPromptForm ? '默认形式' : ''"
            >
              <span
                :class="[
                  'inline-flex items-center gap-1 px-ax-sm py-ax-xs rounded text-xs font-mono cursor-default',
                  f === p.defaultPromptForm
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant'
                ]"
              >
                <span class="material-symbols-outlined text-sm">{{ formIcon(f) }}</span>
                {{ f }}
              </span>
            </AxTooltip>
          </div>
        </div>

        <!-- Actions -->
        <div class="flex gap-ax-sm">
          <AxButton
            v-if="p.installed"
            variant="outline"
            size="sm"
            icon="file_export"
            block
            @click="doExport(p.name)"
          >
            导出配置
          </AxButton>
        </div>
      </div>
    </div>

    <!-- Install panel -->
    <div class="bg-surface-container-lowest border border-outline-variant rounded-xl p-ax-md pro-shadow">
      <h4 class="text-headline-sm text-on-surface mb-ax-md flex items-center gap-ax-sm">
        <span class="material-symbols-outlined">install_desktop</span>
        安装预设
      </h4>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-ax-md">
        <div>
          <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">选择预设</label>
          <AxSelect
            v-model="selectedPreset"
            :options="presets"
            placeholder="选择预设..."
            size="lg"
          />
        </div>
        <div>
          <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">安装范围</label>
          <div class="flex gap-ax-xs bg-surface-container-low rounded-xl p-ax-xs">
            <button
              @click="scope = 'global'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', scope === 'global' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >全局</button>
            <button
              @click="scope = 'local'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', scope === 'local' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >项目</button>
          </div>
        </div>
      </div>

      <!-- Platform checkboxes -->
      <div class="mt-ax-md">
        <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">目标平台</label>
        <div class="flex flex-wrap gap-ax-sm">
          <button
            v-for="p in platforms.filter(x => x.installed)"
            :key="p.name"
            @click="togglePlatform(p.name)"
            :class="[
              'inline-flex items-center gap-ax-xs px-ax-md py-ax-sm rounded-lg text-body-sm border transition-colors',
              selectedPlatforms.includes(p.name)
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:border-outline'
            ]"
          >
            <span class="material-symbols-outlined text-sm">devices</span>
            {{ p.label }}
          </button>
        </div>
        <p v-if="!platforms.filter(x => x.installed).length" class="text-body-sm text-on-surface-variant mt-ax-xs">未检测到已安装的平台</p>
      </div>

      <div class="flex items-center gap-ax-sm mt-ax-md">
        <AxSwitch v-model="backup" size="sm" :id="'backup-switch'" />
        <label for="backup-switch" class="text-body-sm text-on-surface cursor-pointer">安装前备份当前平台配置</label>
      </div>

      <div class="mt-ax-md">
        <AxButton
          variant="primary"
          size="lg"
          icon="install_desktop"
          :disabled="!selectedPreset || !selectedPlatforms.length || installing"
          block
          @click="doInstall"
        >
          {{ installing ? '安装中...' : `安装到 ${selectedPlatforms.length} 个平台` }}
        </AxButton>
      </div>
    </div>

    <!-- Export dialog -->
    <AxDialog v-model="showExportDialog" :title="`导出 ${exportPlatform} 配置`" icon="file_export" max-width="max-w-sm">
      <template #default>
        <p class="text-body-md text-on-surface-variant mb-ax-md">
          将 {{ exportPlatform }} 当前配置导出为预设，包含所有已安装的技能、MCP 服务和提示词。
        </p>
        <div>
          <label class="block text-body-sm font-semibold text-on-surface mb-ax-xs">导出范围</label>
          <div class="flex gap-ax-xs bg-surface-container-low rounded-xl p-ax-xs">
            <button
              @click="exportScope = 'global'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', exportScope === 'global' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >全局</button>
            <button
              @click="exportScope = 'local'"
              :class="['px-ax-md py-ax-xs rounded-lg text-body-sm transition-colors', exportScope === 'local' ? 'bg-surface-container-lowest text-on-surface font-semibold pro-shadow' : 'text-on-surface-variant']"
            >项目</button>
          </div>
        </div>
        <AxAlert type="info" class="mt-ax-md">
          导出的备份文件将保存在 <code class="font-mono">~/.like-skills/backups/</code>
        </AxAlert>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" @click="close">取消</AxButton>
        <AxButton variant="primary" icon="file_export" :disabled="!!exporting" @click="confirmExport">
          {{ exporting ? '导出中...' : '导出' }}
        </AxButton>
      </template>
    </AxDialog>
  </div>
</template>
