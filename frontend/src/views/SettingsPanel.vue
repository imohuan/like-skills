<script setup lang="ts">
import { ref, onMounted } from "vue"
import api from "../api"
import type { RepoInfo, SourceEntry, PlatformInfo } from "../types"
import PlatformScanDialog from "./PlatformScanDialog.vue"

const emit = defineEmits<{ close: []; imported: [] }>()



const settingsTab = ref<"general" | "sources" | "platforms" | "about">("general")
const settingTabs = [
  { key: "general" as const, label: "通用 / 仓库", icon: "folder" },
  { key: "sources" as const, label: "外部源", icon: "cloud" },
  { key: "platforms" as const, label: "平台功能", icon: "devices" },
  { key: "about" as const, label: "关于", icon: "info" },
]

// ---- 仓库 ----
const repos = ref<RepoInfo[]>([])
const loadingRepos = ref(false)
const showAddRepo = ref(false)
const newRepo = ref({ name: "", url: "" })
const addingRepo = ref(false)

// ---- 外部源 ----
const sources = ref<SourceEntry[]>([])
const loadingSources = ref(false)
const showAddSource = ref(false)
const newSource = ref({ name: "", url: "", adapter: "vercel-skills", tags: "" })
const adapterOptions = [
  { value: "vercel-skills", label: "Vercel Skills" },
  { value: "npm", label: "npm" },
  { value: "workbuddy", label: "WorkBuddy" },
  { value: "custom", label: "自定义" },
]

// ---- 平台 ----
const platforms = ref<PlatformInfo[]>([])
const detecting = ref(false)
const installing = ref(false)
const selectedPreset = ref("")
const selectedPlatforms = ref<string[]>([])
const scope = ref<"global" | "local">("global")
const backup = ref(true)
const presets = ref<{ id: string; name: string }[]>([])

// ---- 通用 ----
const defaultScope = ref<"global" | "local">("global")
const autoBackup = ref(true)

onMounted(async () => {
  loadingRepos.value = true
  loadingSources.value = true
  const [r, s, p, pr] = await Promise.all([
    api.listRepos(),
    api.getSources(),
    api.getPlatforms(),
    api.getPresets(),
  ])
  repos.value = r
  sources.value = s
  platforms.value = p
  presets.value = pr.map(p => ({ id: p.id, name: p.name }))
  loadingRepos.value = false
  loadingSources.value = false
})

// ---- 仓库方法 ----
async function switchRepo(id: string) {
  const r = await api.switchRepo(id)
  repos.value = repos.value.map(re => ({ ...re, active: re.id === r.id }))
}

async function addRepo() {
  if (!newRepo.value.name || !newRepo.value.url) return
  addingRepo.value = true
  try {
    const repo = await api.addRepo({ id: "repo-" + Date.now(), name: newRepo.value.name, url: newRepo.value.url })
    repos.value.push(repo)
    newRepo.value = { name: "", url: "" }
    showAddRepo.value = false
  } finally { addingRepo.value = false }
}

async function removeRepo(id: string) {
  await api.removeRepo(id)
  repos.value = repos.value.filter(r => r.id !== id)
}

async function openRepoFolder(id: string) {
  await api.openRepoFolder(id)
}

// ---- 外部源方法 ----
async function removeSource(id: string) {
  await api.removeSource(id)
  sources.value = sources.value.filter(s => s.id !== id)
}

async function addSource() {
  if (!newSource.value.name || !newSource.value.url) return
  const source: SourceEntry = {
    id: "src-" + Date.now(),
    name: newSource.value.name,
    type: "skill",
    adapter: newSource.value.adapter,
    url: newSource.value.url,
    tags: newSource.value.tags.split(",").map(t => t.trim()).filter(Boolean),
    addedAt: new Date().toISOString(),
  }
  const saved = await api.addSource(source)
  sources.value.push(saved)
  newSource.value = { name: "", url: "", adapter: "vercel-skills", tags: "" }
  showAddSource.value = false
}

// ---- 平台方法 ----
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


// ---- 发布 ----
const publishing = ref<string | null>(null)
const showPublishDialog = ref(false)
const publishMessage = ref("")
const publishRepoId = ref("")

const scanPlatform = ref<string | null>(null)
const scanPlatformLabel = ref("")

async function publishRepo(repoId: string) {
  if (!publishMessage.value.trim()) return
  publishing.value = repoId
  try {
    const result = await api.publish(publishMessage.value)
    showPublishDialog.value = false
    publishMessage.value = ""
    // 刷新仓库状态
    const updated = await api.listRepos()
    repos.value = updated
  } catch { }
  publishing.value = null
}

async function doInstall() {
  if (!selectedPreset.value || !selectedPlatforms.value.length) return
  installing.value = true
  try {
    await api.installPreset(selectedPreset.value, selectedPlatforms.value, scope.value, undefined, backup.value)
  } finally { installing.value = false }
}
</script>

<template>
  <div class="flex flex-col h-[85vh] md:h-[90vh]" style="max-height: 90vh;">
    <!-- Header -->
    <div class="flex items-center justify-between px-4 md:px-6 py-3 md:py-4 border-b border-[#e9e9e7] shrink-0">
      <h2 class="text-xl font-bold text-[#171717]">设置中心</h2>
      <AxButton variant="ghost" size="icon-lg" icon="close" aria-label="关闭" @click="emit('close')" />
    </div>

    <!-- Body: left tabs + right content -->
    <div class="flex flex-1 min-h-0">
      <!-- Left tabs -->
      <nav class="flex flex-col gap-1 w-36 md:w-44 shrink-0 border-r border-[#e9e9e7] p-2 md:p-3 overflow-y-auto">
        <AxButton v-for="tab in settingTabs" :key="tab.key" :variant="settingsTab === tab.key ? 'primary' : 'ghost'"
          size="lg" :icon="tab.icon" block class="!justify-start" @click="settingsTab = tab.key">
          {{ tab.label }}
        </AxButton>
      </nav>

      <!-- Right content -->
      <div class="flex-1 overflow-y-auto p-4 md:p-5 thin-scroll">
        <!-- ===== 通用 / 仓库 ===== -->
        <section v-if="settingsTab === 'general'" class="space-y-5">
          <!-- 仓库管理 -->
          <div class="rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-lg font-bold text-[#171717]">仓库管理</h3>
              <AxButton variant="primary" size="lg" icon="add" @click="showAddRepo = true">添加仓库</AxButton>
            </div>
            <div v-if="loadingRepos" class="text-center py-6 text-[#8d8d8a]"><span
                class="material-symbols-outlined animate-spin">progress_activity</span></div>
            <div v-else class="space-y-2">
              <div v-for="r in repos" :key="r.id"
                class="flex items-start gap-3 rounded-xl border border-[#e9e9e7] bg-white p-4">
                <span class="material-symbols-outlined text-2xl mt-0.5"
                  :class="r.active ? 'text-primary' : 'text-[#8d8d8a]'">folder</span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 mb-1">
                    <p class="font-semibold text-[#171717]">{{ r.name }}</p>
                    <span v-if="r.active"
                      class="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 shrink-0">当前</span>
                  </div>
                  <p v-if="r.url" class="text-xs text-[#8d8d8a] truncate mb-1 max-w-full block" :title="r.url">Git: {{
                    r.url }}</p>
                  <button type="button"
                    class="text-xs text-[#8d8d8a] hover:text-[#171717] text-left block truncate max-w-full"
                    :title="r.localPath" @click="openRepoFolder(r.id)">本地: {{ r.localPath }}</button>
                  <div class="flex items-center gap-3 mt-2 text-[11px] text-[#8d8d8a]">
                    <span class="inline-flex items-center gap-1"><span
                        class="material-symbols-outlined text-xs">call_split</span>{{ r.branch }}</span>
                    <span>{{ r.commitCount }} commits</span>
                    <span v-if="r.hasRemote" :class="r.ahead > 0 ? 'text-amber-600' : 'text-emerald-600'">{{ r.ahead > 0
                      ? r.ahead + ' 未推送' : '已同步' }}</span>
                    <span :class="r.isClean ? 'text-emerald-600' : 'text-amber-600'">{{ r.isClean ? '干净' : '有改动'
                    }}</span>
                    <AxButton v-if="!r.isClean" variant="outline" size="sm" icon="publish"
                      :disabled="publishing === r.id" @click="showPublishDialog = true; publishRepoId = r.id">
                      <span v-if="publishing === r.id"
                        class="material-symbols-outlined animate-spin text-sm mr-1">progress_activity</span>
                      {{ publishing === r.id ? '发布中...' : '发布' }}
                    </AxButton>
                  </div>
                </div>
                <div class="flex gap-1 shrink-0 self-start">
                  <AxButton v-if="!r.active" variant="outline" size="lg" @click="switchRepo(r.id)">切换</AxButton>
                  <AxButton v-if="repos.length > 1" variant="ghost" size="icon-lg" icon="delete"
                    @click="removeRepo(r.id)" />
                </div>
              </div>
            </div>
          </div>

          <!-- 通用设置 -->
          <div class="rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
            <h3 class="mb-4 text-lg font-bold text-[#171717]">通用设置</h3>
            <div class="space-y-4">
              <div class="flex items-center justify-between">
                <div>
                  <p class="font-medium text-[#171717]">默认安装范围</p>
                  <p class="text-sm text-[#8d8d8a]">安装 Preset 时的默认 scope</p>
                </div>
                <div class="flex gap-1">
                  <AxButton :variant="defaultScope === 'global' ? 'primary' : 'outline'" size="lg"
                    @click="defaultScope = 'global'">全局</AxButton>
                  <AxButton :variant="defaultScope === 'local' ? 'primary' : 'outline'" size="lg"
                    @click="defaultScope = 'local'">项目</AxButton>
                </div>
              </div>
              <div class="flex items-center justify-between">
                <div>
                  <p class="font-medium text-[#171717]">安装前自动备份</p>
                  <p class="text-sm text-[#8d8d8a]">安装 Preset 时自动备份当前配置</p>
                </div>
                <AxSwitch v-model="autoBackup" size="sm" />
              </div>
            </div>
          </div>

          <!-- 添加仓库 Dialog -->
          <AxDialog v-model="showAddRepo" title="添加仓库" icon="folder" max-width="max-w-sm">
            <template #default="{ close, setFocusableRef }">
              <div class="space-y-4">
                <div>
                  <label class="block text-sm font-semibold text-[#171717] mb-1">仓库名称</label>
                  <AxInput v-model="newRepo.name" placeholder="如 主技能仓库" size="lg" :ref="setFocusableRef" />
                </div>
                <div>
                  <label class="block text-sm font-semibold text-[#171717] mb-1">Git URL</label>
                  <AxInput v-model="newRepo.url" placeholder="如 https://github.com/user/my-skills" size="lg" />
                </div>
              </div>

            </template>
            <template #footer="{ close }">
              <AxButton variant="outline" size="lg" @click="close">取消</AxButton>
              <AxButton variant="primary" size="lg" :disabled="!newRepo.name || !newRepo.url || addingRepo"
                @click="addRepo()">{{ addingRepo ? "添加中..." : "添加" }}</AxButton>
            </template>
          </AxDialog>
        </section>

        <!-- ===== 外部源 ===== -->
        <section v-if="settingsTab === 'sources'" class="space-y-5">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-lg font-bold text-[#171717]">外部源管理</h3>
              <p class="text-sm text-[#8d8d8a]">市场搜索用的来源配置</p>
            </div>
            <AxButton variant="primary" size="lg" icon="add" @click="showAddSource = true">添加源</AxButton>
          </div>
          <div v-if="loadingSources" class="text-center py-6 text-[#8d8d8a]"><span
              class="material-symbols-outlined animate-spin">progress_activity</span></div>
          <div v-else class="space-y-2">
            <div v-for="src in sources" :key="src.id"
              class="flex items-start gap-3 rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
              <span class="material-symbols-outlined text-2xl mt-0.5 text-[#8d8d8a]">cloud</span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <h4 class="font-bold text-[#171717]">{{ src.name }}</h4><span
                    class="rounded bg-[#efefed] px-2 py-0.5 font-mono text-[11px] text-[#575752]">{{ src.adapter
                    }}</span>
                </div>
                <p class="text-xs text-[#8d8d8a] truncate max-w-full block">{{ src.url }}</p>
                <div class="mt-1 flex gap-1"><span v-for="tag in src.tags" :key="tag"
                    class="rounded-full bg-white px-2 py-0.5 text-[11px] text-[#8d8d8a]">{{ tag }}</span></div>
                <p class="mt-2 text-[11px] text-[#8d8d8a]">添加于 {{ new Date(src.addedAt).toLocaleDateString("zh-CN") }}
                </p>
              </div>
              <AxButton variant="ghost" size="icon-lg" icon="delete" @click="removeSource(src.id)" />
            </div>
            <div v-if="!sources.length" class="text-center py-8 text-[#8d8d8a]">
              <p>暂无外部源</p>
            </div>
          </div>

          <!-- 添加源 Dialog -->
          <AxDialog v-model="showAddSource" title="添加外部源" icon="cloud_download" max-width="max-w-lg">
            <template #default="{ close, setFocusableRef }">
              <div class="space-y-4">
                <div><label class="block text-sm font-semibold text-[#171717] mb-1">名称</label>
                  <AxInput v-model="newSource.name" placeholder="如 Vercel Agent Skills" size="lg"
                    :ref="setFocusableRef" />
                </div>
                <div><label class="block text-sm font-semibold text-[#171717] mb-1">URL</label>
                  <AxInput v-model="newSource.url" placeholder="如 https://github.com/vercel-labs/agent-skills"
                    size="lg" />
                </div>
                <div><label class="block text-sm font-semibold text-[#171717] mb-1">适配器</label>
                  <AxSelect v-model="newSource.adapter" :options="adapterOptions" size="lg" />
                </div>
                <div><label class="block text-sm font-semibold text-[#171717] mb-1">标签（逗号分隔）</label>
                  <AxInput v-model="newSource.tags" placeholder="如 official, frontend" size="lg" />
                </div>
              </div>
            </template>
            <template #footer="{ close }">
              <AxButton variant="outline" size="lg" @click="close">取消</AxButton>
              <AxButton variant="primary" size="lg" :disabled="!newSource.name || !newSource.url" @click="addSource()">
                添加</AxButton>
            </template>
          </AxDialog>
        </section>

        <!-- ===== 平台功能 ===== -->
        <section v-if="settingsTab === 'platforms'" class="space-y-5">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-lg font-bold text-[#171717]">平台功能</h3>
              <p class="text-sm text-[#8d8d8a]">检测、导出、安装预设到目标平台</p>
            </div>
            <div class="flex items-center gap-3">
              <AxButton variant="outline" size="lg" icon="radar" :disabled="detecting" @click="detectPlatforms">{{
                detecting ?
                  "检测中..." : "重新检测" }}</AxButton>
              <AxButton variant="outline" size="lg" icon="travel_explore"
                @click="scanPlatform = '__all__'; scanPlatformLabel = '全部平台'">扫描全部</AxButton>
            </div>
          </div>

          <!-- 平台卡片 -->
          <div class="grid gap-3 grid-cols-1 md:grid-cols-2">
            <div v-for="p in platforms" :key="p.name" class="rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
              <div class="flex items-start gap-3">
                <span class="material-symbols-outlined text-2xl mt-0.5"
                  :class="p.installed ? 'text-emerald-600' : 'text-[#8d8d8a]'">devices</span>
                <div class="min-w-0 flex-1">
                  <h4 class="font-bold text-[#171717]">{{ p.label }}</h4>
                  <p class="font-mono text-xs text-[#8d8d8a]">{{ p.name }}</p>
                  <p class="mt-1 truncate text-xs text-[#8d8d8a]">{{ p.path || "未检测到本地路径" }}</p>
                </div>
                <span class="rounded-full px-2 py-1 text-xs"
                  :class="p.installed ? 'bg-emerald-50 text-emerald-700' : 'bg-[#efefed] text-[#8d8d8a]'">{{ p.installed
                    ? "已安装"
                    : "未检测到" }}</span>
              </div>
              <div class="mt-3 flex flex-wrap gap-1"><span v-for="f in p.supportedPromptForms" :key="f"
                  class="rounded-md bg-white px-2 py-1 font-mono text-[11px] text-[#8d8d8a]">{{ f }}</span></div>
              <div class="mt-3 flex items-center justify-end">
                <AxButton variant="ghost" size="sm" icon="radar"
                  @click="scanPlatform = p.name; scanPlatformLabel = p.label">
                  扫描资源
                </AxButton>
              </div>
            </div>
          </div>

          <!-- 安装预设 -->
          <div class="rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
            <h3 class="mb-4 text-lg font-bold text-[#171717]">安装预设</h3>
            <div class="grid gap-3 grid-cols-1 md:grid-cols-2">
              <div><label class="block text-sm font-medium text-[#171717] mb-1">选择预设</label>
                <AxSelect v-model="selectedPreset" :options="presets" placeholder="选择预设..." size="lg" />
              </div>
              <div>
                <label class="block text-sm font-medium text-[#171717] mb-1">安装范围</label>
                <div class="flex gap-1">
                  <AxButton :variant="scope === 'global' ? 'primary' : 'outline'" size="lg" @click="scope = 'global'">全局
                  </AxButton>
                  <AxButton :variant="scope === 'local' ? 'primary' : 'outline'" size="lg" @click="scope = 'local'">项目
                  </AxButton>
                </div>
              </div>
            </div>
            <div class="mt-4">
              <label class="block text-sm font-medium text-[#171717] mb-2">目标平台</label>
              <div class="flex flex-wrap gap-2">
                <AxButton v-for="p in platforms.filter(x => x.installed)" :key="p.name"
                  :variant="selectedPlatforms.includes(p.name) ? 'primary' : 'outline'" size="lg"
                  @click="togglePlatform(p.name)">
                  {{ p.label }}
                </AxButton>
              </div>
            </div>
            <div class="flex items-center gap-2 mt-4">
              <AxSwitch v-model="backup" size="sm" />
              <span class="text-sm text-[#171717]">安装前备份当前配置</span>
            </div>
            <AxButton variant="primary" size="lg" block class="mt-4"
              :disabled="!selectedPreset || !selectedPlatforms.length || installing" @click="doInstall">{{ installing ?
                "安装中..."
                : "安装到 " + selectedPlatforms.length + " 个平台" }}</AxButton>
          </div>
        </section>

        <!-- ===== 关于 ===== -->
        <section v-if="settingsTab === 'about'" class="rounded-2xl border border-[#e9e9e7] bg-[#f8f8f7] p-4">
          <h3 class="mb-4 text-lg font-bold text-[#171717]">关于</h3>
          <dl class="space-y-3 text-sm">
            <div class="flex justify-between">
              <dt class="text-[#8d8d8a]">版本</dt>
              <dd class="font-mono text-[#171717]">0.1.0</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-[#8d8d8a]">数据目录</dt>
              <dd class="font-mono text-[#171717]">~/.like-skills/</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-[#8d8d8a]">备份目录</dt>
              <dd class="font-mono text-[#171717]">~/.like-skills/backups/</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-[#8d8d8a]">仓库目录</dt>
              <dd class="font-mono text-[#171717]">~/.like-skills/repos/&lt;id&gt;/</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  </div>


  <!-- 发布 Dialog -->
  <AxDialog v-model="showPublishDialog" title="发布到 GitHub" icon="publish" max-width="max-w-sm">
    <template #default="{ close, setFocusableRef }">
      <div class="space-y-3">
        <div>
          <label class="block text-sm font-semibold text-[#171717] mb-1">提交信息</label>
          <AxInput v-model="publishMessage" placeholder="描述此次发布的改动..." size="lg" :ref="setFocusableRef" />
        </div>
      </div>
    </template>
    <template #footer="{ close }">
      <AxButton variant="outline" size="lg" @click="close">取消</AxButton>
      <AxButton variant="primary" size="lg" icon="publish" :disabled="!publishMessage.trim() || !!publishing"
        @click="publishRepo(publishRepoId)">
        <span v-if="publishing" class="material-symbols-outlined animate-spin text-sm mr-1">progress_activity</span>
        {{ publishing ? '发布中...' : '确认发布' }}
      </AxButton>
    </template>
  </AxDialog>

  <AxDialog :model-value="scanPlatform !== null" no-header max-width="max-w-7xl" body-class="!p-0"
    @update:model-value="(v: boolean) => { if (!v) scanPlatform = null }">
    <template #default>
      <PlatformScanDialog v-if="scanPlatform" :platform="scanPlatform" :platform-label="scanPlatformLabel"
        @close="scanPlatform = null" @imported="emit('imported')" />
    </template>
  </AxDialog>
</template>

<style scoped>
.thin-scroll::-webkit-scrollbar {
  width: 6px;
}

.thin-scroll::-webkit-scrollbar-thumb {
  background: #cfcfcb;
  border-radius: 999px;
}

.thin-scroll::-webkit-scrollbar-track {
  background: transparent;
}
</style>
