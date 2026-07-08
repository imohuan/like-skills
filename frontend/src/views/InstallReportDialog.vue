<script setup lang="ts">
import type { InstallReport, InstallResult } from '../types'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    reports: InstallReport[]
  }>(),
  {
    reports: () => [],
  }
)

defineEmits<{ 'update:modelValue': [value: boolean] }>()

const displayReports = computed(() => props.reports)

import { computed } from 'vue'

function statusIcon(status: string): string {
  switch (status) {
    case 'installed': return 'check_circle'
    case 'skipped': return 'skip_next'
    case 'failed': return 'error'
    case 'converted': return 'swap_horiz'
    default: return 'help'
  }
}

function statusColor(status: string): string {
  switch (status) {
    case 'installed': return 'text-green-600'
    case 'skipped': return 'text-amber-600'
    case 'failed': return 'text-error'
    case 'converted': return 'text-blue-600'
    default: return 'text-on-surface-variant'
  }
}

function statusBg(status: string): string {
  switch (status) {
    case 'installed': return 'bg-green-100'
    case 'skipped': return 'bg-amber-100'
    case 'failed': return 'bg-error-container'
    case 'converted': return 'bg-blue-100'
    default: return 'bg-surface-container'
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'installed': return '已安装'
    case 'skipped': return '已跳过'
    case 'failed': return '失败'
    case 'converted': return '已转换'
    default: return status
  }
}

function countByStatus(report: InstallReport, status: string): number {
  return report.results.filter(r => r.status === status).length
}

function platformLabel(name: string): string {
  const labels: Record<string, string> = {
    'claude-code': 'Claude Code',
    'cursor': 'Cursor',
    'codex': 'OpenAI Codex',
    'workbuddy': 'WorkBuddy',
  }
  return labels[name] || name
}
</script>

<template>
  <AxDialog
    :model-value="modelValue"
    title="安装结果报告"
    icon="checklist"
    max-width="max-w-2xl"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <template #default>
      <div class="space-y-ax-md">
        <!-- Summary -->
        <div class="flex items-center gap-ax-sm bg-surface-container-low rounded-xl p-ax-md">
          <span class="material-symbols-outlined text-2xl text-green-600">check_circle</span>
          <div class="flex-1">
            <p class="text-body-lg font-semibold text-on-surface">安装完成</p>
            <p class="text-body-sm text-on-surface-variant">
              {{ displayReports.length }} 个平台
              · {{ displayReports.reduce((s, r) => s + countByStatus(r, 'installed'), 0) }} 成功
              <span v-if="displayReports.some(r => countByStatus(r, 'failed') > 0)" class="text-error"> · {{ displayReports.reduce((s, r) => s + countByStatus(r, 'failed'), 0) }} 失败</span>
            </p>
          </div>
        </div>

        <!-- Per-platform reports -->
        <div
          v-for="report in displayReports"
          :key="report.platform"
          class="bg-surface-container-low rounded-xl p-ax-md"
        >
          <div class="flex items-center gap-ax-sm mb-ax-md">
            <span class="material-symbols-outlined text-on-surface">devices</span>
            <h4 class="text-body-lg font-semibold text-on-surface capitalize">{{ platformLabel(report.platform) }}</h4>
            <div class="flex gap-ax-xs ml-auto">
              <span class="px-ax-xs py-0.5 rounded bg-green-100 text-green-700 text-xs">{{ countByStatus(report, 'installed') }} 成功</span>
              <span v-if="countByStatus(report, 'converted')" class="px-ax-xs py-0.5 rounded bg-blue-100 text-blue-700 text-xs">{{ countByStatus(report, 'converted') }} 转换</span>
              <span v-if="countByStatus(report, 'skipped')" class="px-ax-xs py-0.5 rounded bg-amber-100 text-amber-700 text-xs">{{ countByStatus(report, 'skipped') }} 跳过</span>
              <span v-if="countByStatus(report, 'failed')" class="px-ax-xs py-0.5 rounded bg-error-container text-error text-xs">{{ countByStatus(report, 'failed') }} 失败</span>
            </div>
          </div>

          <div v-if="report.backupPresetId" class="flex items-center gap-ax-xs mb-ax-sm text-body-sm text-on-surface-variant">
            <span class="material-symbols-outlined text-sm">backup</span>
            <span>已备份: <span class="font-mono">{{ report.backupPresetId }}</span></span>
          </div>

          <div class="space-y-ax-xs">
            <div
              v-for="(r, i) in report.results"
              :key="i"
              :class="['flex items-center gap-ax-sm px-ax-sm py-ax-xs rounded-lg', statusBg(r.status)]"
            >
              <span class="material-symbols-outlined" :class="statusColor(r.status)">{{ statusIcon(r.status) }}</span>
              <div class="flex-1 min-w-0">
                <p class="text-body-sm font-semibold text-on-surface">
                  {{ r.item.type }} / {{ r.item.name }}
                  <span class="ml-ax-xs font-normal" :class="statusColor(r.status)">— {{ statusLabel(r.status) }}</span>
                </p>
                <p v-if="r.message" class="text-body-sm text-on-surface-variant truncate">{{ r.message }}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex justify-end gap-ax-sm">
        <AxButton variant="outline" @click="close">关闭</AxButton>
        <AxButton variant="primary" @click="close">完成</AxButton>
      </div>
    </template>
  </AxDialog>
</template>
