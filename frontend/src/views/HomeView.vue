<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue"
import api from "../api"
import type { IndexEntry } from "../types"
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

const adapterOptions = [
  { value: "", label: "全部来源" },
  { value: "vercel-skills", label: "Vercel Skills" },
  { value: "npm", label: "npm" },
  { value: "workbuddy", label: "WorkBuddy" },
]

const categories = ["全部", "办公效率", "内容创作", "开发编程", "数据分析", "设计多媒体", "AI Agent", "知识管理", "商业运营", "IT 运维与安全"]

const tabItems = [
  { key: "skills" as const, label: "技能", icon: "code" },
  { key: "prompts" as const, label: "提示词", icon: "chat" },
  { key: "mcp" as const, label: "MCP", icon: "cable" },
]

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

function typeLabel(t: string): string {
  if (t === "skill") return "技能"
  if (t === "mcp") return "MCP"
  if (t === "prompt") return "提示词"
  return t
}

const installing = ref<string | null>(null)

async function doInstall(r: any) {
  const key = resultKey(r)
  installing.value = key
  try {
    await api.installFromMarket(r.adapter, r.source)
    searchResults.value = searchResults.value.filter((item: any) => resultKey(item) !== key)
  } catch {
  }
  installing.value = null
}

async function toggleLocalEnabled(item: IndexEntry) {
  if (activeTab.value === "skills") {
    await api.removeSkill(item.name)
    skills.value = skills.value.filter(s => s.name !== item.name)
  } else if (activeTab.value === "mcp") {
    await api.removeMcp(item.name)
    mcpList.value = mcpList.value.filter(m => m.name !== item.name)
  } else {
    await api.removePrompt(item.name)
    prompts.value = prompts.value.filter(p => p.name !== item.name)
  }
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
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-[#f7f7f6]">
    <header class="sticky top-0 z-30 border-b border-[#e9e9e7] bg-white/95 backdrop-blur">
      <div class="mx-auto flex h-16 max-w-[1560px] items-center justify-between gap-4 px-6">
        <div class="flex items-center gap-6 min-w-0">
          <div class="flex items-center gap-2 text-lg font-bold tracking-tight text-[#171717] shrink-0">
            <span class="text-primary">⚡</span>
            Like Skills
          </div>
          <nav class="flex items-center gap-1 text-sm font-medium text-[#8d8d8a]">
            <button
              v-for="tab in tabItems"
              :key="tab.key"
              class="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 transition-colors"
              :class="activeTab === tab.key && !showInstalled ? 'bg-[#3c3c3a] text-white shadow-sm' : 'hover:bg-[#efefed] hover:text-[#171717]'"
              @click="activeTab = tab.key; showInstalled = false"
            >
              <span class="material-symbols-outlined text-base">{{ tab.icon }}</span>
              {{ tab.label }}
            </button>
          </nav>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <AxButton
            :variant="showInstalled ? 'primary' : 'outline'"
            size="lg"
            icon="checklist"
            @click="showInstalled = !showInstalled"
          >
            已安装
            <span class="rounded-full bg-[#efefed] px-1.5 text-xs text-[#8d8d8a]">{{ localItems.length }}</span>
          </AxButton>
          <AxButton variant="outline" size="lg" icon="add" aria-label="添加">{{ activeTab === "skills" ? "添加技能" : activeTab === "mcp" ? "添加 MCP" : "添加提示词" }}</AxButton>
          <AxButton variant="ghost" size="icon-lg" icon="settings" aria-label="打开设置" @click="showSettings = true" />
        </div>
      </div>
    </header>

    <main class="flex-1 mx-auto w-full max-w-[1560px] px-6 py-8">
      <section class="mb-8">
        <div class="flex items-end gap-3 mb-4">
          <div class="flex-1 max-w-xl">
            <label class="sr-only" for="main-search">搜索技能</label>
            <AxInput id="main-search" v-model="query" placeholder="搜索技能、MCP、提示词..." size="lg" rounded="xs" @keydown.enter="doSearch">
              <template #prefix>
                <span class="material-symbols-outlined text-[#8d8d8a] text-lg">search</span>
              </template>
            </AxInput>
          </div>
          <div class="w-40">
            <AxSelect v-model="adapter" :options="adapterOptions" placeholder="全部来源" size="lg" />
          </div>
          <AxButton variant="primary" size="lg" icon="search" :disabled="!query.trim() || searching" @click="doSearch">搜索</AxButton>
        </div>

        <div class="flex items-center gap-4">
          <div class="flex gap-1.5 overflow-x-auto pb-1 text-sm text-[#8d8d8a] flex-1 thin-scroll">
            <button v-for="cat in categories" :key="cat" class="shrink-0 rounded-lg px-3 py-1.5 transition-colors" :class="activeCat === cat ? 'bg-[#efefed] text-[#171717] font-medium' : 'hover:bg-[#f4f4f3] hover:text-[#171717]'" @click="activeCat = cat">{{ cat }}</button>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <span class="text-sm text-[#8d8d8a]">排序</span>
            <AxSelect v-model="sortBy" :options="sortOptions.map(s => ({ value: s, label: s }))" placeholder="综合评分" size="lg" trigger-max-width="130px" />
          </div>
        </div>
      </section>

      <section v-if="searchResults.length > 0 && !showInstalled" class="mb-10">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">搜索结果 <span class="ml-2 text-sm font-normal text-[#8d8d8a]">{{ searchResults.length }} 个</span></h2>
        </div>
        <div class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article v-for="(r, idx) in searchResults" :key="resultKey(r)" class="group relative flex flex-col rounded-2xl border border-[#e9e9e7] bg-white p-5 shadow-sm transition-all hover:border-[#d7d7d3] hover:shadow-md hover:-translate-y-0.5" :style="{ animationDelay: (Math.min(idx, 12) * 18) + 'ms' }">
            <button class="absolute inset-0 rounded-2xl" :aria-label="'查看 ' + r.name + ' 详情'" @click="detail = r" />
            <div class="flex items-start gap-3">
              <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(idx)[0]">
                <span class="text-sm font-bold" :class="logoClasses(idx)[1]">{{ logoChar(r.name) }}</span>
              </div>
              <div class="min-w-0 flex-1">
                <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ r.name }}</h3>
                <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ r.description }}</p>
              </div>
              <AxButton
                class="relative z-10"
                variant="ghost"
                size="icon-lg"
                :icon="installing === resultKey(r) ? 'progress_activity' : 'download'"
                :disabled="installing === resultKey(r)"
                aria-label="安装"
                @click.stop="doInstall(r)"
              />
            </div>
            <div class="mt-auto flex items-center gap-3 pt-3 text-[11px] text-[#8d8d8a]">
              <span class="inline-flex items-center gap-1"><span class="material-symbols-outlined text-xs">download</span>{{ r.installs ?? "--" }}</span>
              <span class="px-1.5 py-0.5 rounded text-[11px] bg-[#f4f4f3]">{{ r.adapter }}</span>
              <span v-if="r.version" class="ml-auto font-mono">v{{ r.version }}</span>
            </div>
          </article>
        </div>
      </section>

      <section v-if="searching" class="mb-10">
        <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 8" :key="n" class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" />
            <div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" />
            <div class="mb-2 h-3 rounded bg-[#efefed]" />
            <div class="h-3 w-4/5 rounded bg-[#efefed]" />
          </div>
        </div>
      </section>

      <section v-if="showInstalled">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">已安装的{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" : "提示词" }} <span class="ml-2 text-sm font-normal text-[#8d8d8a]">{{ localItems.length }} 个</span></h2>
        </div>
        <div v-if="loading" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 8" :key="n" class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5"><div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" /><div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" /><div class="mb-2 h-3 rounded bg-[#efefed]" /><div class="h-3 w-4/5 rounded bg-[#efefed]" /></div>
        </div>
        <div v-else-if="localItems.length" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article v-for="(item, idx) in localItems" :key="item.name" class="group relative flex flex-col rounded-2xl border border-[#e9e9e7] bg-white p-5 shadow-sm transition-all hover:border-[#d7d7d3] hover:shadow-md hover:-translate-y-0.5 cursor-pointer" :style="{ animationDelay: (Math.min(idx, 12) * 18) + 'ms' }">
            <button class="absolute inset-0 rounded-2xl" :aria-label="'查看 ' + item.name + ' 详情'" @click="detail = item" />
            <div class="flex items-start gap-3">
              <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(idx)[0]"><span class="text-sm font-bold" :class="logoClasses(idx)[1]">{{ logoChar(item.name) }}</span></div>
              <div class="min-w-0 flex-1">
                <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ item.name }}</h3>
                <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ item.description }}</p>
              </div>
              <AxSwitch :model-value="true" size="sm" @update:model-value="toggleLocalEnabled(item)" />
            </div>
            <div class="mt-auto flex items-center gap-3 pt-3 text-[11px] text-[#8d8d8a]">
              <span v-if="item.group" class="px-1.5 py-0.5 rounded bg-[#f4f4f3] font-mono text-xs">{{ item.group }}</span>
              <span class="font-mono">v{{ item.version }}</span>
              <span v-if="item.origin" class="ml-auto px-1.5 py-0.5 rounded bg-[#f4f4f3] text-xs">{{ item.origin.adapter }}</span>
            </div>
          </article>
        </div>
        <div v-else class="text-center py-16 text-[#8d8d8a]">
          <span class="material-symbols-outlined text-5xl mb-3 block opacity-40">inventory_2</span>
          <p class="text-lg text-[#171717] mb-1">暂无已安装的{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" : "提示词" }}</p>
          <p class="text-sm">去市场搜索安装，或点击"添加技能"手动创建</p>
        </div>
      </section>

      <section v-if="!showInstalled && !searchResults.length && !searching">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-xl font-bold tracking-tight text-[#171717]">{{ query ? '未找到匹配 "' + query + '" 的内容' : "推荐" + (activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" : "提示词") }}</h2>
        </div>
        <div v-if="loading" class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div v-for="n in 12" :key="n" class="h-[126px] animate-pulse rounded-2xl border border-[#e9e9e7] bg-white p-5"><div class="mb-3 h-8 w-8 rounded-full bg-[#efefed]" /><div class="mb-3 h-4 w-1/2 rounded bg-[#efefed]" /><div class="mb-2 h-3 rounded bg-[#efefed]" /><div class="h-3 w-4/5 rounded bg-[#efefed]" /></div>
        </div>
        <div v-else-if="localItems.length === 0 && !loading" class="text-center py-16 text-[#8d8d8a]">
          <span class="material-symbols-outlined text-5xl mb-3 block opacity-40">{{ activeTab === "skills" ? "code" : activeTab === "mcp" ? "cable" : "chat" }}</span>
          <p class="text-lg text-[#171717] mb-1">暂无{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? "MCP" : "提示词" }}</p>
          <p class="text-sm">点击右上角"添加{{ activeTab === "skills" ? "技能" : activeTab === "mcp" ? " MCP" : "提示词" }}"开始创建</p>
        </div>
        <div v-else class="fade-in grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <article v-for="(item, idx) in localItems.slice(0, 12)" :key="item.name" class="group relative flex flex-col rounded-2xl border border-[#e9e9e7] bg-white p-5 shadow-sm transition-all hover:border-[#d7d7d3] hover:shadow-md hover:-translate-y-0.5 cursor-pointer" :style="{ animationDelay: (Math.min(idx, 12) * 18) + 'ms' }">
            <button class="absolute inset-0 rounded-2xl" :aria-label="'查看 ' + item.name + ' 详情'" @click="detail = item" />
            <div class="flex items-start gap-3">
              <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="logoClasses(idx)[0]"><span class="text-sm font-bold" :class="logoClasses(idx)[1]">{{ logoChar(item.name) }}</span></div>
              <div class="min-w-0 flex-1">
                <h3 class="clamp1 text-sm font-bold text-[#171717]">{{ item.name }}</h3>
                <p class="clamp2 mt-2 text-xs leading-5 text-[#8d8d8a]">{{ item.description }}</p>
              </div>
            </div>
            <div class="mt-auto flex items-center gap-3 pt-3 text-[11px] text-[#8d8d8a]">
              <span v-if="item.group" class="px-1.5 py-0.5 rounded bg-[#f4f4f3] font-mono text-xs">{{ item.group }}</span>
              <span class="font-mono">v{{ item.version }}</span>
            </div>
          </article>
        </div>
      </section>
    </main>

    <AxDialog v-model="showSettings" no-header max-width="max-w-[80vw]" body-class="!p-0 !space-y-0">
      <template #default="{ close }">
        <SettingsPanel />
      </template>
    </AxDialog>

    <div v-if="detail" class="fade-in fixed inset-0 z-50 overflow-y-auto bg-[#f7f7f6]" role="dialog" aria-modal="true">
      <section class="min-h-dvh bg-[#f7f7f6]">
        <header class="slide-up sticky top-0 z-10 border-b border-[#e9e9e7] bg-white/95 p-7 backdrop-blur">
          <AxButton class="absolute right-6 top-6" variant="ghost" size="icon-lg" icon="close" aria-label="关闭详情" @click="detail = null" />
          <div class="mx-auto flex max-w-[1380px] gap-4 pr-10">
            <div class="grid h-12 w-12 place-items-center rounded-full bg-blue-50"><span class="text-lg font-bold text-blue-600">{{ logoChar(detail.name) }}</span></div>
            <div class="min-w-0">
              <p class="mb-1 text-sm text-[#8d8d8a]">市场 › {{ typeLabel(detail.type) }} › <span class="text-[#171717]">{{ detail.name }}</span></p>
              <h2 class="clamp1 text-3xl font-bold tracking-tight text-[#171717]">{{ detail.name }}</h2>
              <p class="mt-1 text-sm text-[#8d8d8a]">{{ detail.source }}</p>
            </div>
          </div>
          <p class="mx-auto mt-5 max-w-[1380px] text-sm leading-7 text-[#575752]">{{ detail.description }}</p>
        </header>
        <div class="slide-up mx-auto grid max-w-[1380px] gap-7 p-7 lg:grid-cols-[1fr_400px]">
          <div>
            <nav class="mb-4 flex gap-6 text-sm"><button class="border-b-2 border-[#171717] pb-2 font-medium text-[#171717]">Overview</button><button class="pb-2 text-[#8d8d8a] hover:text-[#171717]">Tools</button></nav>
            <article class="rounded-2xl border border-[#e9e9e7] bg-white p-6">
              <h3 class="text-2xl font-bold text-[#171717]">Overview</h3>
              <h4 class="mt-6 border-b border-[#e9e9e7] pb-2 text-lg font-bold text-[#171717]">它是什么？</h4>
              <p class="mt-4 text-sm leading-7 text-[#555]">{{ detail.description }}</p>
            </article>
          </div>
          <aside>
            <AxButton variant="primary" size="lg" block class="mb-5 !rounded-xl" :disabled="installing === resultKey(detail)" @click="doInstall(detail)">{{ installing === resultKey(detail) ? "安装中..." : "安装此技能" }}</AxButton>
            <div class="rounded-2xl border border-[#e9e9e7] bg-white p-5">
              <h3 class="mb-4 text-lg font-bold text-[#171717]">信息</h3>
              <dl class="space-y-3 text-sm">
                <div class="flex justify-between"><dt class="text-[#8d8d8a]">类型</dt><dd class="text-[#171717]">{{ typeLabel(detail.type) }}</dd></div>
                <div class="flex justify-between"><dt class="text-[#8d8d8a]">来源</dt><dd class="text-[#171717]">{{ detail.adapter }}</dd></div>
                <div v-if="detail.version" class="flex justify-between"><dt class="text-[#8d8d8a]">版本</dt><dd class="font-mono text-[#171717]">v{{ detail.version }}</dd></div>
                <div v-if="detail.installs != null" class="flex justify-between"><dt class="text-[#8d8d8a]">安装量</dt><dd class="text-[#171717]">{{ detail.installs }}</dd></div>
              </dl>
            </div>
          </aside>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.clamp1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clamp2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.thin-scroll::-webkit-scrollbar { height: 6px; }
.thin-scroll::-webkit-scrollbar-thumb { background: #cfcfcb; border-radius: 999px; }
.fade-in { animation: fadeIn 0.18s ease-out both; }
.slide-up { animation: slideUp 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes slideUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
</style>