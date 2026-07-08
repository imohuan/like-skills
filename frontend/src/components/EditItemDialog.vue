<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import api from '../api'
import type { IndexEntry } from '../types'
import { toast } from 'vue-sonner'

type ItemType = 'skill' | 'prompt' | 'mcp'
type Mode = 'create' | 'edit' | 'view'

const props = withDefaults(defineProps<{
  modelValue: boolean
  type: ItemType
  mode?: Mode
  initialName?: string
}>(), {
  modelValue: false,
  type: 'skill',
  mode: 'edit',
  initialName: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [entry: IndexEntry]
  deleted: []
}>()

// Form fields
const name = ref('')
const description = ref('')
const tagsStr = ref('')
const group = ref('')
const content = ref('')
const saving = ref(false)

const isReadonly = computed(() => props.mode === 'view')
const titleMap: Record<ItemType & string, Record<Mode, string>> = {
  skill: { create: '新建技能', edit: '编辑技能', view: '查看技能' },
  prompt: { create: '新建提示词', edit: '编辑提示词', view: '查看提示词' },
  mcp: { create: '添加 MCP 配置', edit: '编辑 MCP 配置', view: '查看 MCP 配置' },
}

const dialogTitle = computed(() => titleMap[props.type]?.[props.mode] || '编辑')

watch(() => props.modelValue, async (val) => {
  if (!val) return

  if (props.mode === 'create') {
    name.value = ''
    description.value = ''
    tagsStr.value = ''
    group.value = ''
    content.value = ''
  } else if (props.initialName) {
    try {
      let result
      if (props.type === 'skill') result = await api.getSkillContent(props.initialName)
      else if (props.type === 'prompt') result = await api.getPromptContent(props.initialName)
      else result = await api.getMcpContent(props.initialName)

      // parse frontmatter
      const raw = result.content || ''
      const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/)
      if (fmMatch) {
        const fmLines = fmMatch[1].split('\n')
        let currentKey = ''
        let buffer = ''
        const fmData: Record<string, string> = {}
        for (const line of fmLines) {
          const trimmed = line.trim()
          if (!trimmed) continue
          if (buffer && !trimmed.includes(':') && line.startsWith('  ')) { buffer += '\n' + trimmed; continue }
          if (buffer && currentKey) { fmData[currentKey] = buffer.trim(); buffer = ''; currentKey = '' }
          const idx = trimmed.indexOf(':')
          if (idx === -1) continue
          currentKey = trimmed.slice(0, idx).trim()
          buffer = trimmed.slice(idx + 1).trim()
          if (buffer.startsWith("'") && buffer.endsWith("'")) buffer = buffer.slice(1, -1)
          else if (buffer.startsWith('"') && buffer.endsWith('"')) buffer = buffer.slice(1, -1)
          else if (buffer === '|') continue
        }
        if (buffer && currentKey) fmData[currentKey] = buffer.trim()

        name.value = fmData.name || result.entry.name || props.initialName
        description.value = fmData.description || result.entry.description || ''
        tagsStr.value = (fmData.tags || '').replace(/^\[|\]$/g, '').split(',').map((t: string) => t.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean).join(', ')
        group.value = fmData.group || result.entry.group || ''
        content.value = raw.replace(/^---[\s\S]*?---/, '').trimStart()
      } else {
        name.value = result.entry.name || props.initialName
        description.value = result.entry.description || ''
        tagsStr.value = (result.entry.tags || []).join(', ')
        group.value = result.entry.group || ''
        content.value = raw
      }
    } catch (e) {
      console.error('Failed to load content:', e)
      toast.error('加载内容失败')
    }
  }
})

async function handleSave() {
  if (!name.value.trim()) { toast.error('名称不能为空'); return }

  saving.value = true
  try {
    let entry: IndexEntry
    const data = {
      name: name.value.trim(),
      description: description.value.trim(),
      tags: tagsStr.value,
      group: group.value.trim(),
      content: content.value,
    }

    if (props.mode === 'create') {
      if (props.type === 'skill') entry = (await api.createSkill(data)).entry
      else if (props.type === 'prompt') entry = (await api.createPrompt(data)).entry
      else entry = (await api.createMcp({ name: data.name, description: data.description, content: data.content || '{}' })).entry
    } else {
      if (props.type === 'skill') await api.saveSkillContent(props.initialName!, data)
      else if (props.type === 'prompt') await api.savePromptContent(props.initialName!, data)
      else await api.saveMcpContent(props.initialName!, { content: data.content })
      entry = { ...data as any, type: props.type, path: '', version: '', contentHash: '' }
    }

    toast.success(props.mode === 'create' ? '创建成功' : '保存成功')
    emit('saved', entry)
    emit('update:modelValue', false)
  } catch (e) {
    console.error('Save failed:', e)
    toast.error('保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AxDialog
    :model-value="modelValue"
    maxWidth="max-w-3xl"
    no-header
    body-class="!p-0 !space-y-0"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <template #default="{ close }">
      <div class="flex max-h-[78vh] flex-col bg-white">
        <div class="flex h-14 shrink-0 items-center justify-between border-b border-[#e9e9e7] px-6">
          <div class="flex min-w-0 items-center gap-2">
            <span class="material-symbols-outlined text-lg text-[#171717]">
              {{ type === 'skill' ? 'code' : type === 'prompt' ? 'chat' : 'cable' }}
            </span>
            <h3 class="truncate text-base font-bold text-[#171717]">{{ dialogTitle }}</h3>
          </div>
          <AxButton variant="ghost" size="icon-lg" icon="close" aria-label="关闭" @click="close()" />
        </div>

        <div class="flex-1 overflow-y-auto p-6">
          <div class="space-y-5">
            <div class="grid grid-cols-2 gap-4">
              <AxInput
                v-model="name"
                placeholder="输入名称..."
                size="lg"
                :disabled="isReadonly"
              />
              <AxInput
                v-model="description"
                placeholder="简要描述..."
                size="lg"
                :disabled="isReadonly"
              />
            </div>
            <div class="grid grid-cols-2 gap-4">
              <AxInput
                v-model="tagsStr"
                placeholder="用逗号分隔，如: frontend, design"
                size="lg"
                :disabled="isReadonly"
              />
              <AxInput
                v-if="type !== 'mcp'"
                v-model="group"
                placeholder="分组名..."
                size="lg"
                :disabled="isReadonly"
              />
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium text-[#171717]">
                {{ type === 'mcp' ? 'JSON 配置' : '内容 (Markdown)' }}
              </label>
              <AxInput
                v-model="content"
                multiline
                :rows="16"
                resize="vertical"
                size="lg"
                placeholder="输入内容..."
                :disabled="isReadonly"
                class="font-mono"
              />
            </div>
          </div>
        </div>

        <div class="flex h-14 shrink-0 items-center justify-end gap-2 border-t border-[#e9e9e7] bg-[#f8f8f7] px-6">
          <AxButton variant="outline" size="lg" icon="close" @click="close()">
            {{ isReadonly ? '关闭' : '取消' }}
          </AxButton>
          <AxButton
            v-if="!isReadonly"
            variant="primary"
            size="lg"
            icon="save"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? '保存中...' : '保存' }}
          </AxButton>
        </div>
      </div>
    </template>
  </AxDialog>
</template>
