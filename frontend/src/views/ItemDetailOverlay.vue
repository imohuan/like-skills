<script setup lang="ts">
import { ref, computed, watch } from "vue"
import api from "../api"

const props = defineProps<{
  item: any
  installingKey: string | null
  suiteItems?: any[]
  isInstalled?: boolean
}>()

const emit = defineEmits<{
  close: []
  install: [item: any]
  "select-item": [item: any]
}>()

function resultKey(r: any) {
  return r.adapter && r.source ? r.adapter + ":" + r.source : r.type + ":" + r.name
}

function itemKey(r: any) {
  return [r.adapter || r.type || "item", r.source || "", r.name || ""].join(":")
}

const isSuite = computed(() => (props.suiteItems?.length ?? 0) > 1)
const itemType = computed(() => props.item?.type || "skill")
const isPrompt = computed(() => itemType.value === "prompt")
const isMcp = computed(() => itemType.value === "mcp" || itemType.value === "mcp-config" || itemType.value === "mcp-code")
const isMarketItem = computed(() => Boolean(props.item?.adapter && props.item?.source))

const currentSuiteIndex = computed(() => {
  if (!isSuite.value || !props.suiteItems) return -1
  return props.suiteItems.findIndex((s: any) => itemKey(s) === itemKey(props.item))
})

const suiteItemCount = computed(() => props.suiteItems?.length ?? 0)

function typeLabel(t: string): string {
  if (t === "skill") return "技能"
  if (t === "mcp" || t === "mcp-config" || t === "mcp-code") return "MCP"
  if (t === "prompt") return "提示词"
  return t
}

const detailLoading = ref(false)
const detailData = ref<any>(null)
const detailError = ref("")
const activeTab = ref("content")

async function loadDetail() {
  if (!props.item) return
  detailLoading.value = true
  detailError.value = ""
  try {
    if (isMarketItem.value) {
      detailData.value = await api.getMarketDetail(props.item.adapter, props.item.source, props.item.name)
    } else if (itemType.value === "skill") {
      const result = await api.getSkillContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    } else if (isPrompt.value) {
      const result = await api.getPromptContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    } else if (isMcp.value) {
      const result = await api.getMcpContent(props.item.name)
      detailData.value = { ...result.entry, detailContent: result.content }
    }
  } catch (e: any) {
    detailData.value = null
    detailError.value = e?.message || "详情加载失败"
  } finally {
    detailLoading.value = false
  }
}

watch(
  () => [props.item, props.suiteItems],
  () => {
    detailData.value = null
    if (isSuite.value) {
      if (activeTab.value !== "skills" && activeTab.value !== "detail") activeTab.value = "skills"
    } else if (isMcp.value) {
      if (activeTab.value !== "overview" && activeTab.value !== "tools") activeTab.value = "overview"
    } else {
      activeTab.value = "content"
    }
    loadDetail()
  },
  { immediate: true },
)

const displayItem = computed(() => ({
  ...props.item,
  ...(detailData.value || {}),
}))

const detailContent = computed(() => detailData.value?.detailContent || "")

const mcpServers = computed(() => {
  if (!isMcp.value || !detailContent.value) return []
  try {
    const parsed = JSON.parse(detailContent.value)
    const servers = parsed.mcpServers || parsed
    if (!servers || typeof servers !== "object") return []
    return Object.entries(servers).map(([name, config]: [string, any]) => ({
      name,
      command: config?.command || "",
      args: Array.isArray(config?.args) ? config.args.join(" ") : "",
      envCount: config?.env && typeof config.env === "object" ? Object.keys(config.env).length : 0,
    }))
  } catch {
    return []
  }
})


function renderMarkdown(md: string): string {
  if (!md) return ""
  // remove frontmatter
  let content = md.replace(/^---[\s\S]*?---\n*/, "").trim()
  // basic markdown rendering
  content = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // headers
    .replace(/^### (.+)$/gm, "<h4 class=\"text-base font-bold mt-5 mb-2 text-[#171717]\">$1</h4>")
    .replace(/^## (.+)$/gm, "<h3 class=\"text-lg font-bold mt-6 mb-3 text-[#171717]\">$1</h3>")
    .replace(/^# (.+)$/gm, "<h2 class=\"text-xl font-bold mt-7 mb-4 text-[#171717]\">$1</h2>")
    // code blocks
    .replace(/```(\w*)\n([\s\S]*?)```/g, "<pre class=\"bg-[#f4f4f3] rounded-lg p-4 my-3 overflow-x-auto text-xs font-mono text-[#171717]\">$2</pre>")
    // inline code
    .replace(/`([^`]+)`/g, "<code class=\"bg-[#f4f4f3] px-1.5 py-0.5 rounded text-xs font-mono text-[#171717]\">$1</code>")
    // bold
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    // italic
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    // unordered lists
    .replace(/^- (.+)$/gm, "<li class=\"ml-4 list-disc text-sm leading-7 text-[#555]\">$1</li>")
    // paragraphs (double newlines)
    .replace(/\n\n/g, "</p><p class=\"text-sm leading-7 text-[#555] my-2\">")
    // single newlines to <br>
    .replace(/\n/g, "<br>")
  return "<p class=\"text-sm leading-7 text-[#555]\">" + content + "</p>"
}

function logoChar(name: string) {
  return (name || "?")[0].toUpperCase()
}

function switchTab(tab: string) {
  activeTab.value = tab
}

function selectSuiteItem(item: any) {
  activeTab.value = "detail"
  emit("select-item", item)
}

const detailTitle = computed(() => {
  if (isSuite.value && activeTab.value === "skills") return "套件技能"
  if (isPrompt.value) return "提示词内容"
  if (isMcp.value && activeTab.value === "tools") return "工具"
  return "详情介绍"
})

const headerTitle = computed(() => {
  if (isSuite.value) return props.item?.source || displayItem.value.name
  return displayItem.value.name
})

const headerDescription = computed(() => {
  if (isSuite.value) return `${suiteItemCount.value} 个技能来自同一个套件`
  return displayItem.value.description
})

</script>

<template>
  <div class="fade-in fixed inset-0 z-50 overflow-y-auto bg-[#f7f7f6]" role="dialog" aria-modal="true">
    <section class="min-h-dvh bg-[#f7f7f6]">
      <header class="slide-up z-10 border-b border-[#e9e9e7] bg-white/95 p-7 backdrop-blur">
        <AxButton class="!absolute right-6 top-6" variant="ghost" size="icon-lg" icon="close" aria-label="关闭详情" @click="emit('close')" />
        <div class="mx-auto flex max-w-[1380px] gap-6 pr-10">
          <div class="grid h-12 w-12 place-items-center rounded-full bg-blue-50">
            <span class="text-lg font-bold text-blue-600">{{ logoChar(item.name) }}</span>
          </div>
          <div class="min-w-0">
            <p class="mb-4 text-sm text-[#8d8d8a] space-x-2">
              <span>{{ isMarketItem ? "市场" : "已安装" }}</span>
              <span class="text-[#c4c4c0]">›</span>
              <span>{{ typeLabel(item.type) }}</span>
              <template v-if="isSuite">
                <span class="text-[#c4c4c0]">›</span>
                <span>{{ item.source }}</span>
                <span class="text-[#c4c4c0]">›</span>
                <span class="text-[#171717]">{{ item.name }}</span>
              </template>
              <template v-else>
                <span class="text-[#c4c4c0]">›</span>
                <span class="text-[#171717]">{{ item.name }}</span>
              </template>
            </p>
            <h2 class="clamp1 text-3xl font-bold tracking-tight text-[#171717]">{{ headerTitle }}</h2>
            <p class="mt-4 text-sm text-[#8d8d8a]">
              {{ item.source }}
              <template v-if="isSuite">
                <span class="mx-2 text-[#c4c4c0]">·</span>
                <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs bg-indigo-50 text-indigo-600">
                  <span class="material-symbols-outlined text-xs">package_2</span>
                  套件 · {{ suiteItemCount }} 项
                </span>
                <span v-if="currentSuiteIndex >= 0" class="ml-1 text-xs text-[#8d8d8a]">（第 {{ currentSuiteIndex + 1 }}/{{ suiteItemCount }} 项）</span>
              </template>
            </p>
          </div>
        </div>
        <p class="mx-auto mt-5 max-w-[1380px] text-sm leading-7 text-[#575752]">{{ headerDescription }}</p>
      </header>
      <div class="slide-up mx-auto grid max-w-[1380px] gap-7 p-7 lg:grid-cols-[1fr_400px]">
        <div>
          <nav v-if="isSuite || isMcp" class="mb-4 flex gap-8 text-sm">
            <button
              v-if="isSuite"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'skills' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('skills')"
            >技能</button>
            <button
              v-if="isSuite"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'detail' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('detail')"
            >详情介绍</button>
            <button
              v-if="isMcp"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'overview' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('overview')"
            >概览</button>
            <button
              v-if="isMcp"
              class="pb-2 font-medium transition-colors"
              :class="activeTab === 'tools' ? 'border-b-2 border-[#171717] text-[#171717]' : 'text-[#8d8d8a] hover:text-[#171717]'"
              @click="switchTab('tools')"
            >工具</button>
          </nav>
          <article class="rounded-2xl border border-[#e9e9e7] bg-white p-6">
            <h3 class="text-2xl font-bold text-[#171717]">{{ detailTitle }}</h3>

            <div v-if="isSuite && activeTab === 'skills' && suiteItems" class="mt-5 grid gap-3 md:grid-cols-2">
              <button
                v-for="sub in suiteItems"
                :key="itemKey(sub)"
                class="flex min-w-0 items-start gap-4 rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4 text-left transition-all hover:border-indigo-300 hover:bg-white hover:shadow-sm"
                @click="selectSuiteItem(sub)"
              >
                <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-50">
                  <span class="text-sm font-bold text-indigo-600">{{ logoChar(sub.name) }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <h4 class="clamp1 text-sm font-bold text-[#171717]">{{ sub.name }}</h4>
                  <p class="clamp2 mt-1 text-xs leading-5 text-[#8d8d8a]">{{ sub.description || "暂无描述" }}</p>
                  <span class="mt-3 inline-flex items-center gap-1 text-[11px] text-indigo-600">
                    查看详情
                    <span class="material-symbols-outlined text-xs">chevron_right</span>
                  </span>
                </div>
              </button>
            </div>

            <div v-else-if="isMcp && activeTab === 'tools'" class="mt-5 space-y-3">
              <div
                v-for="server in mcpServers"
                :key="server.name"
                class="rounded-xl border border-[#e9e9e7] bg-[#fbfbfa] p-4"
              >
                <div class="flex items-center justify-between gap-3">
                  <h4 class="min-w-0 truncate text-sm font-bold text-[#171717]">{{ server.name }}</h4>
                  <span class="shrink-0 rounded bg-blue-50 px-2 py-0.5 text-[11px] text-blue-600">MCP Server</span>
                </div>
                <p v-if="server.command" class="mt-3 truncate font-mono text-xs text-[#555]">{{ server.command }} {{ server.args }}</p>
                <p class="mt-2 text-xs text-[#8d8d8a]">环境变量：{{ server.envCount }} 个</p>
              </div>
              <p v-if="!mcpServers.length" class="text-sm text-[#8d8d8a]">暂无工具信息</p>
            </div>

            <template v-else>
            <h4 v-if="!isPrompt" class="mt-6 border-b border-[#e9e9e7] pb-2 text-lg font-bold text-[#171717]">它是什么？</h4>
            <p v-if="detailLoading" class="mt-4 text-sm text-[#8d8d8a] animate-pulse">加载详情中...</p>
            <p v-else-if="detailError" class="mt-4 text-sm leading-7 text-red-500">{{ detailError }}</p>
            <div v-else-if="detailContent" class="mt-4 prose prose-sm max-w-none text-[#555] leading-7" v-html="renderMarkdown(detailContent)"></div>
            <p v-else class="mt-4 text-sm leading-7 text-[#555]">{{ displayItem.description }}</p>
            </template>
          </article>
        </div>
        <aside>
          <AxButton
            v-if="isMarketItem"
            variant="primary"
            size="lg"
            block
            class="mb-5 !rounded-xl"
            :icon="installingKey === resultKey(props.item) ? undefined : 'download'"
            :loading="installingKey === resultKey(props.item)"
            :disabled="installingKey === resultKey(props.item)"
            @click="emit('install', props.item)"
          >
            安装此{{ typeLabel(item.type) }}
          </AxButton>

          <div class="rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <h3 class="mb-4 text-lg font-bold text-[#171717]">信息</h3>
            <dl class="space-y-3 text-sm">
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">类型</dt><dd class="text-[#171717]">{{ typeLabel(item.type) }}</dd></div>
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">来源</dt><dd class="text-[#171717]">{{ item.adapter }}</dd></div>
              <div v-if="item.source" class="flex justify-between"><dt class="text-[#8d8d8a]">套件</dt><dd class="text-[#171717]">{{ item.source }}</dd></div>
              <div v-if="item.version" class="flex justify-between"><dt class="text-[#8d8d8a]">版本</dt><dd class="font-mono text-[#171717]">v{{ item.version }}</dd></div>
              <div v-if="item.installs != null" class="flex justify-between"><dt class="text-[#8d8d8a]">安装量</dt><dd class="text-[#171717]">{{ item.installs }}</dd></div>
              <div v-if="isSuite" class="flex justify-between"><dt class="text-[#8d8d8a]">套件项数</dt><dd class="text-[#171717]">{{ suiteItemCount }}</dd></div>
            </dl>
          </div>
        </aside>
      </div>
    </section>
  </div>
</template>

<style scoped>
.clamp1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clamp2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.fade-in { animation: fadeIn 0.18s ease-out both; }
.slide-up { animation: slideUp 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes slideUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
</style>
