<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue"
import api from "../api"
import { useNotify } from "../components/ui/hooks/useNotify"
import type { IndexEntry } from "../types"
import EditItemDialog from "../components/EditItemDialog.vue"
import HomeHeader from "./HomeHeader.vue"
import ItemDetailOverlay from "./ItemDetailOverlay.vue"
import SettingsPanel from "./SettingsPanel.vue"

const activeTab = ref<"skills" | "mcp" | "prompts">("skills")
const showInstalled = ref(false)

const query = ref("")
const adapter = ref("")
const searching = ref(false)
const searchResults = ref<any[]>([])

const skills = ref<IndexEntry[]>([])
const mcpList = ref<IndexEntry[]>([])
const prompts = ref<IndexEntry[]>([])
const loading = ref(false)

const activeCat = ref("全部")
const sortBy = ref("综合评分")
const sortOptions = ["综合评分", "最新发布", "最多安装", "最多收藏"]

const detail = ref<any>(null)
const showSettings = ref(false)
const showCreateDialog = ref(false)
const pendingDeleteItem = ref<IndexEntry | null>(null)
const deletingItem = ref(false)
const showDeleteConfirm = computed({
  get: () => pendingDeleteItem.value !== null,
  set: (value: boolean) => {
    if (!value && !deletingItem.value) pendingDeleteItem.value = null
  },
})
const { triggerNotify } = useNotify()

const adapterOptions = [
  { value: "", label: "全部来源" },
  { value: "vercel-skills", label: "Vercel Skills" },
  { value: "npm", label: "npm" },
  { value: "workbuddy", label: "WorkBuddy" },
]

const categories = ["全部", "办公效率", "内容创作", "开发编程", "数据分析", "设计多媒体", "AI Agent", "知识管理", "商业运营", "IT 运维与安全"]

// ---- 搜索结果按 source 分组 ----
interface SuiteGroup {
  source: string
  adapter: string
  items: any[]
}


const groupedResults = computed<SuiteGroup[]>(() => {
  const map = new Map<string, any[]>()
  for (const r of searchResults.value) {
    const key = r.adapter + "::" + r.source
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(r)
  }
  return [...map.entries()]
    .map(([key, items]) => {
      const [adapter, source] = key.split("::")
      return { source, adapter, items }
    })
    .sort((a, b) => {
      const aInstalled = a.items.some((i: any) => isInstalled(i))
      const bInstalled = b.items.some((i: any) => isInstalled(i))
      if (aInstalled && !bInstalled) return -1
      if (!aInstalled && bInstalled) return 1
      return 0
    })
})

function handleKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return
  if (detail.value) detail.value = null
  else if (showSettings.value) showSettings.value = false
}

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown)
  loading.value = true
  const [s, m, p] = await Promise.all([
    api.getSkills(),
    api.getMcp(),
    api.getPrompts(),
  ])
  skills.value = s
  mcpList.value = m
  prompts.value = p
  // ensure all items have enabled field
  for (const list of [skills.value, mcpList.value, prompts.value]) {
    for (const item of list) {
      if (item.enabled === undefined) item.enabled = true
    }
  }
  loading.value = false
})

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown)
})

const localItems = computed(() => {
  const list = activeTab.value === "skills" ? skills.value
    : activeTab.value === "mcp" ? mcpList.value
      : prompts.value
  if (!query.value) return list
  const q = query.value.toLowerCase()
  return list.filter(item =>
    item.name.toLowerCase().includes(q) ||
    item.description.toLowerCase().includes(q) ||
    item.tags.some(t => t.toLowerCase().includes(q))
  )
})

async function doSearch() {
  if (!query.value.trim()) return
  searching.value = true
  try {
    searchResults.value = await api.searchMarket(query.value, adapter.value || undefined)
  } catch {
    searchResults.value = []
  }
  searching.value = false
}

function resultKey(r: any) {
  return r.adapter + ":" + r.source
}

const installing = ref<string | null>(null)
const installedKeys = ref<Set<string>>(new Set())


async function refreshLocalLists() {
  const [s, m, p] = await Promise.all([
    api.getSkills(),
    api.getMcp(),
    api.getPrompts(),
  ])
  skills.value = s
  mcpList.value = m
  prompts.value = p
}

async function doInstall(r: any) {
  const key = resultKey(r)
  installing.value = key
  try {
    await api.installFromMarket(r.adapter, r.source)
    installedKeys.value = new Set([...installedKeys.value, key])
    // refresh local lists
    const [s, m, p] = await Promise.all([
      api.getSkills(),
      api.getMcp(),
      api.getPrompts(),
    ])
    skills.value = s
    mcpList.value = m
    prompts.value = p
    for (const list of [skills.value, mcpList.value, prompts.value]) {
      for (const item of list) {
        if (item.enabled === undefined) item.enabled = true
      }
    }
    triggerNotify("\"" + r.name + "\" 安装成功", "success", "安装完成")
  } catch (e: any) {
    triggerNotify("\"" + r.name + "\" 安装失败：" + (e?.message || "未知错误"), "error", "安装失败")
  }
  installing.value = null
}

function isInstalled(r: any): boolean {
  // 本地已安装的技能（无 adapter/source）默认就是已安装的
  if (!r.adapter && !r.source) return true
  return installedKeys.value.has(resultKey(r))
}

async function toggleLocalEnabled(item: IndexEntry) {
  const newEnabled = !item.enabled
  item.enabled = newEnabled
  try {
    if (item.type === "skill" || item.type === "mcp-config" || item.type === "mcp-code") {
      if (item.type === "skill") await api.toggleSkillEnabled(item.name, newEnabled)
      else await api.toggleMcpEnabled(item.name, newEnabled)
    } else {
      await api.togglePromptEnabled(item.name, newEnabled)
    }
  } catch {
    item.enabled = !newEnabled
  }
}


async function openItemFolder(item: IndexEntry) {
  try {
    const repoResult = await api.getRepo()
    if (repoResult?.localPath) {
      const itemPath = item.path || ""
      // 取文件/目录所在的父目录
      const parts = itemPath.replace(/\\/g, "/").split("/")
      const parentDir = parts.length > 1 ? parts.slice(0, -1).join("/") : ""
      const fullPath = parentDir ? repoResult.localPath.replace(/[\\/]$/, "") + "/" + parentDir : repoResult.localPath
      await api.openFolder(fullPath)
    }
  } catch (e: any) {
    triggerNotify("打开文件夹失败: " + (e?.message || "未知错误"), "error")
  }
}

function requestDeleteLocalItem(item: IndexEntry) {
  pendingDeleteItem.value = item
}

async function deleteLocalItem() {
  const item = pendingDeleteItem.value
  if (!item) return
  deletingItem.value = true
  try {
    if (item.type === "skill" || item.type === "mcp-config" || item.type === "mcp-code") {
      if (item.type === "skill") await api.removeSkill(item.name)
      else await api.removeMcp(item.name)
    } else {
      await api.removePrompt(item.name)
    }
    // remove from local list
    if (activeTab.value === "skills") skills.value = skills.value.filter(s => s.name !== item.name)
    else if (activeTab.value === "mcp") mcpList.value = mcpList.value.filter(m => m.name !== item.name)
    else prompts.value = prompts.value.filter(p => p.name !== item.name)
    triggerNotify("\"" + item.name + "\" 已删除", "success", "删除成功")
    pendingDeleteItem.value = null
  } catch {
    triggerNotify("删除 \"" + item.name + "\" 失败", "error", "删除失败")
  } finally {
    deletingItem.value = false
  }
}

const createType = computed(() => {
  if (activeTab.value === "skills") return "skill"
  if (activeTab.value === "mcp") return "mcp"
  return "prompt"
})

function switchTab(tab: "skills" | "mcp" | "prompts") {
  activeTab.value = tab
  showInstalled.value = false
}

function addCreatedItem(entry: IndexEntry) {
  if (entry.enabled === undefined) entry.enabled = true
  if (activeTab.value === "skills") skills.value = [entry, ...skills.value]
  else if (activeTab.value === "mcp") mcpList.value = [entry, ...mcpList.value]
  else prompts.value = [entry, ...prompts.value]
}

function logoChar(name: string) {
  return (name || "?")[0].toUpperCase()
}

const logoColors = [
  ["bg-blue-50", "text-blue-600"],
  ["bg-cyan-50", "text-cyan-700"],
  ["bg-orange-50", "text-orange-700"],
  ["bg-sky-50", "text-sky-700"],
  ["bg-indigo-50", "text-indigo-700"],
  ["bg-yellow-50", "text-yellow-700"],
  ["bg-amber-50", "text-amber-700"],
  ["bg-violet-50", "text-violet-700"],
  ["bg-pink-50", "text-pink-700"],
  ["bg-purple-50", "text-purple-700"],
  ["bg-teal-50", "text-teal-700"],
  ["bg-green-50", "text-green-700"],
]

function logoClasses(index: number) {
  return logoColors[index % logoColors.length]
}


function typeLabelShort(t: string): string {
  if (t === "skill") return "技能"
  if (t === "mcp") return "MCP"
  if (t === "prompt") return "提示词"
  return t
}

const detailSuiteItems = computed(() => {
  if (!detail.value) return undefined
  const group = groupedResults.value.find(g =>
    g.items.some((i: any) => resultKey(i) === resultKey(detail.value))
  )
  return group?.items.length && group.items.length > 1 ? group.items : undefined
})
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-[#f7f7f6]">
    <HomeHeader :active-tab="activeTab" :show-installed="showInstalled" :installed-count="localItems.length"
      @update:active-tab="switchTab" @toggle-installed="showInstalled = !showInstalled" @add="showCreateDialog = true"
      @open-settings="showSettings = true" />

    <main class="flex-1 mx-auto w-full max-w-[1560px] px-6 py-8">
      <section class="mb-8">
        <div class="flex items-center gap-3 mb-4">
          <div class="flex-1 max-w-xl">
            <label class="sr-only" for="main-search">搜索技能</label>
            <AxInput id="main-search" v-model="query" placeholder="搜索技能、MCP、提示词..." size="lg" rounded="xs"
              class="[&_input]:bg-white [&_input]:border [&_input]:border-[#e9e9e7] [&_input]:hover:bg-[#efefed] [&_input]:focus:ring-2 [&_input]:focus:ring-primary/10 [&_input]:focus:border-transparent [&_input]:transition-colors [&_input]:shadow-sm"
              @keydown.enter="doSearch">
              <template #prefix>
                <span class="material-symbols-outlined text-[#8d8d8a] text-lg">search</span>
              </template>
            </AxInput>
          </div>
          <div class="w-40">
            <AxSelect v-model="adapter" :options="adapterOptions" placeholder="全部来源" size="lg" />
          </div>
          <AxButton variant="primary" size="lg" icon="search" :disabled="!query.trim() || searching" @click="doSearch">
            搜索
          </AxButton>
        </div>

        <div class="flex items-center gap-4">
          <div class="flex gap-1.5 overflow-x-auto pb-1 text-sm text-[#8d8d8a] flex-1 thin-scroll">
            <button v-for="cat in categories" :key="cat" class="shrink-0 rounded-lg px-3 py-1.5 transition-colors"
              :class="activeCat === cat ? 'bg-[#efefed] text-[#171717] font-medium' : 'hover:bg-[#f4f4f3] hover:text-[#171717]'"
              @click="activeCat = cat">{{ cat }}</button>
          </div>
          <div class="flex shrink-0 items-center gap-2 ml-4">
            <span class="text-sm text-[#8d8d8a]">排序</span>
            <AxSelect v-model="sortBy" :options="sortOptions.map(s => ({ value: s, label: s }))" placeholder="综合评分"
              size="lg" trigger-max-width="130px" />
          </div>
        </div>
      </section>

      <section v-if="searchResults.length > 0 && !showInstalled" class="mb-10">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">搜索结果 <span
              class="ml-2 text-sm font-normal text-[#8d8d8a]">{{ searchResults.length }} 项技能</span></h2>
          <span class="text-sm text-[#8d8d8a]">{{ groupedResults.length }} 个套件/独立项</span>
        </div>
        <div class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <template v-for="(suite, sIdx) in groupedResults" :key="suite.adapter + ':' + suite.source">
            <!-- ===== 套件卡片（多个 item） ===== -->
            <article v-if="suite.items.length > 1"
              class="group relative flex flex-col rounded-2xl border shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer"
              :class="suite.items.some((i: any) => isInstalled(i)) ? 'border-green-200/60 bg-white/50 opacity-70' : 'border-indigo-200/60 bg-white hover:border-indigo-300'"
              :style="{ animationDelay: (Math.min(sIdx, 12) * 18) + 'ms' }" @click="detail = suite.items[0]">
              <div class="p-5 pb-3">
                <div class="flex items-start gap-3">
                  <div
                    class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-50 to-blue-100">
                    <span class="material-symbols-outlined text-indigo-500 text-xl">package_2</span>
                  </div>
                  <div class="min-w-0 flex-1">
                    <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ suite.source }}</h3>
                    <p class="mt-0.5 text-xs text-[#8d8d8a]">{{ suite.items.length }} 个技能 · {{ suite.adapter }}</p>
                  </div>
                  <span class="material-symbols-outlined text-[#c4c4c0] text-lg shrink-0">chevron_right</span>
                </div>
              </div>
              <div class="mt-auto flex items-center gap-2 px-5 pb-4 pt-2 text-[11px] text-[#8d8d8a]">
                <span class="inline-flex items-center gap-1"><span
                    class="material-symbols-outlined text-xs">download</span>{{suite.items.reduce((s: number, i: any) => s + (i.installs ?? 0), 0) }}</span>
                <span class="px-1.5 py-0.5 rounded text-[11px] bg-indigo-50 text-indigo-600">{{ suite.adapter }}</span>
                <span class="text-xs">共 {{ suite.items.length }} 项</span>
                <span v-if="suite.items.some((i: any) => isInstalled(i))"
                  class="ml-auto px-1.5 py-0.5 rounded text-[10px] bg-green-50 text-green-600 font-medium flex items-center gap-0.5">
                  <span class="material-symbols-outlined text-[11px]">check_circle</span>已安装
                </span>
              </div>
            </article>

            <!-- ===== 单个 item 卡片 ===== -->
            <article v-else :key="resultKey(suite.items[0])"
              class="group relative flex flex-col rounded-2xl border p-5 shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5"
              :class="isInstalled(suite.items[0]) ? 'border-green-200/60 bg-white/50 opacity-70' : 'border-[#e9e9e7] bg-white hover:border-[#d7d7d3]'"
              :style="{ animationDelay: (Math.min(sIdx, 12) * 18) + 'ms' }">
              <button class="absolute inset-0 rounded-2xl" :aria-label="'查看 ' + suite.items[0].name + ' 详情'"
                @click="detail = suite.items[0]" />
              <div class="flex items-start gap-3">
                <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(sIdx)[0]">
                  <span class="text-sm font-bold" :class="logoClasses(sIdx)[1]">{{ logoChar(suite.items[0].name)
                    }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ suite.items[0].name }}</h3>
                  <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ suite.items[0].description }}</p>
                </div>
                <AxButton v-if="!isInstalled(suite.items[0])" class="relative z-10" variant="ghost" size="icon-lg"
                  :icon="installing === resultKey(suite.items[0]) ? undefined : 'download'"
                  :loading="installing === resultKey(suite.items[0])"
                  :disabled="installing === resultKey(suite.items[0])" aria-label="安装"
                  @click.stop="doInstall(suite.items[0])" />

              </div>
              <div class="mt-auto flex items-center gap-2 pt-3 text-[11px] text-[#8d8d8a]">
                <span class="inline-flex items-center gap-1"><span
                    class="material-symbols-outlined text-xs">download</span>{{ suite.items[0].installs ?? "--"
                  }}</span>
                <span class="px-1.5 py-0.5 rounded text-[11px] bg-[#f4f4f3]">{{ suite.items[0].adapter }}</span>
                <span v-if="suite.items[0].version" class="font-mono">v{{ suite.items[0].version }}</span>
                <span v-if="isInstalled(suite.items[0])"
                  class="ml-auto px-1.5 py-0.5 rounded text-[10px] bg-green-50 text-green-600 font-medium flex items-center gap-0.5">
                  <span class="material-symbols-outlined text-[11px]">check_circle</span>已安装
                </span>
              </div>
            </article>
          </template>
        </div>
      </section>

      <section v-if="searching" class="mb-10">
        <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 8" :key="n" class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" />
            <div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" />
            <div class="mb-2 h-3 rounded bg-[#efefed]" />
          </div>
        </div>
      </section>

      <section v-if="showInstalled">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">已安装的{{ activeTab === "skills" ? "技能" : activeTab
            ===
            "mcp" ? "MCP" : "提示词" }} <span class="ml-2 text-sm font-normal text-[#8d8d8a]">{{ localItems.length }}
              个</span>
          </h2>
        </div>
        <div v-if="loading" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 8" :key="n" class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" />
            <div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" />
            <div class="mb-2 h-3 rounded bg-[#efefed]" />
          </div>
        </div>
        <div v-else-if="localItems.length" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article v-for="(item, idx) in localItems" :key="item.name"
            class="group relative flex flex-col rounded-2xl border p-5 shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer"
            :class="item.enabled === false ? 'border-[#e9e9e7] bg-white/40 opacity-50' : 'border-[#e9e9e7] bg-white hover:border-[#d7d7d3]'"
            :style="{ animationDelay: (Math.min(idx, 12) * 18) + 'ms' }">
            <button v-if="item.enabled !== false" class="absolute inset-0 z-10 rounded-2xl"
              :aria-label="'查看 ' + item.name + ' 详情'" @click="detail = item" />
            <div class="flex items-start gap-3">
              <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(idx)[0]"><span
                  class="text-sm font-bold" :class="logoClasses(idx)[1]">{{ logoChar(item.name) }}</span></div>
              <div class="min-w-0 flex-1">
                <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ item.name }}</h3>
                <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ item.description }}</p>
              </div>
              <AxSwitch :model-value="item.enabled !== false" size="sm" class="relative z-20"
                @update:model-value="toggleLocalEnabled(item)" />
            </div>
            <div class="mt-auto flex items-center gap-2 pt-3 text-[11px] text-[#8d8d8a]">
              <span v-if="item.group" class="px-1.5 py-0.5 rounded bg-[#f4f4f3] font-mono text-xs">{{ item.group
                }}</span>
              <span class="font-mono">v{{ item.version }}</span>
              <span v-if="item.origin" class="px-1.5 py-0.5 rounded bg-[#f4f4f3] text-xs">{{ item.origin.adapter
                }}</span>
              <span v-if="item.enabled === false"
                class="ml-auto px-1.5 py-0.5 rounded text-[10px] bg-red-50 text-red-500 font-medium">已停用</span>
              <span v-else
                class="ml-auto px-1.5 py-0.5 rounded text-[10px] bg-green-50 text-green-600 font-medium">已启用</span>
              <button
                class="relative z-20 shrink-0 ml-1 p-0.5 rounded hover:bg-red-50 text-[#c4c4c0] hover:text-red-500 transition-colors"
                :aria-label="'删除 ' + item.name" @click.stop="requestDeleteLocalItem(item)">
                <span class="material-symbols-outlined text-[14px]">delete</span>
              </button>
            </div>
          </article>
        </div>
        <div v-else class="text-center py-16 text-[#8d8d8a]">
          <span class="material-symbols-outlined text-5xl mb-3 block opacity-40">inventory_2</span>
          <p class="text-lg text-[#171717] mb-1">暂无已安装的{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" :
            "提示词"
            }}</p>
          <p class="text-sm">去市场搜索安装，或点击"添加技能"手动创建</p>
        </div>
      </section>

      <section v-if="!showInstalled && !searchResults.length && !searching">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">{{ query ? '未找到匹配 "' + query + '" 的内容' : "推荐" +
            (activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" : "提示词") }}</h2>
        </div>
        <div v-if="loading" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 12" :key="n"
            class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" />
            <div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" />
            <div class="mb-2 h-3 rounded bg-[#efefed]" />
          </div>
        </div>
        <div v-else-if="localItems.length === 0 && !loading" class="text-center py-16 text-[#8d8d8a]">
          <span class="material-symbols-outlined text-5xl mb-3 block opacity-40">{{ activeTab === "skills" ? "code" :
            activeTab === "mcp" ? "cable" : "chat" }}</span>
          <p class="text-lg text-[#171717] mb-1">暂无{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" :
            "提示词" }}
          </p>
          <p class="text-sm">点击右上角"添加{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? " MCP" : "提示词" }}"开始创建</p>
        </div>
        <div v-else class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article v-for="(item, idx) in localItems.slice(0, 12)" :key="item.name"
            class="group relative flex flex-col rounded-2xl border border-[#e9e9e7] bg-white p-5 shadow-sm transition-all hover:border-[#d7d7d3] hover:shadow-md hover:-translate-y-0.5 cursor-pointer"
            :style="{ animationDelay: (Math.min(idx, 12) * 18) + 'ms' }">
            <button class="absolute inset-0 z-10 rounded-2xl" :aria-label="'查看 ' + item.name + ' 详情'"
              @click="detail = item" />
            <div class="flex items-start gap-3">
              <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(idx)[0]"><span
                  class="text-sm font-bold" :class="logoClasses(idx)[1]">{{ logoChar(item.name) }}</span></div>
              <div class="min-w-0 flex-1">
                <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ item.name }}</h3>
                <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ item.description }}</p>
              </div>
            </div>
            <div class="mt-auto flex items-center gap-3 pt-3 text-[11px] text-[#8d8d8a]">
              <span v-if="item.group" class="px-1.5 py-0.5 rounded bg-[#f4f4f3] font-mono text-xs">{{ item.group
                }}</span>
              <span class="font-mono">v{{ item.version }}</span>
            </div>
          </article>
        </div>
      </section>
    </main>

    <AxDialog v-model="showSettings" no-header max-width="max-w-[80vw]" body-class="!p-0 !space-y-0 ">
      <template #default="{ close }">
        <SettingsPanel @close="close" @imported="refreshLocalLists" />
      </template>
    </AxDialog>

    <EditItemDialog v-model="showCreateDialog" :type="createType" mode="create" @saved="addCreatedItem" />

    <AxDialog v-model="showDeleteConfirm" title="确认删除" icon="delete" max-width="max-w-sm" :close-on-overlay="!deletingItem">
      <template #default>
        <div v-if="pendingDeleteItem" class="space-y-2 text-sm leading-6">
          <p class="font-medium text-[#171717]">
            确认删除 "{{ pendingDeleteItem.name }}"？
          </p>
          <p class="text-[#8d8d8a]">
            此操作不可恢复，文件将被永久删除。
          </p>
        </div>
      </template>
      <template #footer="{ close }">
        <AxButton variant="outline" size="lg" :disabled="deletingItem" @click="close">取消</AxButton>
        <AxButton variant="danger" size="lg" icon="delete" :loading="deletingItem" @click="deleteLocalItem">
          {{ deletingItem ? '删除中...' : '确认删除' }}
        </AxButton>
      </template>
    </AxDialog>

    <ItemDetailOverlay v-if="detail" :item="detail" :installing-key="installing" :is-installed="isInstalled(detail)"
      :suite-items="detailSuiteItems" @close="detail = null" @install="doInstall" @select-item="detail = $event" />
  </div>
</template>

<style scoped>
.clamp1 {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clamp2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.thin-scroll::-webkit-scrollbar {
  height: 6px;
}

.thin-scroll::-webkit-scrollbar-thumb {
  background: #cfcfcb;
  border-radius: 999px;
}

.fade-in {
  animation: fadeIn 0.18s ease-out both;
}

.slide-up {
  animation: slideUp 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes slideUp {
  from {
    opacity: 0;
    transform: translateY(14px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}
</style>
