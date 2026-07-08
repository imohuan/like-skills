<script setup lang="ts">
const props = defineProps<{
  item: any
  installingKey: string | null
}>()

const emit = defineEmits<{
  close: []
  install: [item: any]
}>()

function resultKey(r: any) {
  return r.adapter + ":" + r.source
}

function typeLabel(t: string): string {
  if (t === "skill") return "技能"
  if (t === "mcp") return "MCP"
  if (t === "prompt") return "提示词"
  return t
}

function logoChar(name: string) {
  return (name || "?")[0].toUpperCase()
}
</script>

<template>
  <div class="fade-in fixed inset-0 z-50 overflow-y-auto bg-[#f7f7f6]" role="dialog" aria-modal="true">
    <section class="min-h-dvh bg-[#f7f7f6]">
      <header class="slide-up sticky top-0 z-10 border-b border-[#e9e9e7] bg-white/95 p-7 backdrop-blur">
        <AxButton class="!absolute right-6 top-6" variant="ghost" size="icon-lg" icon="close" aria-label="关闭详情" @click="emit('close')" />
        <div class="mx-auto flex max-w-[1380px] gap-4 pr-10">
          <div class="grid h-12 w-12 place-items-center rounded-full bg-blue-50">
            <span class="text-lg font-bold text-blue-600">{{ logoChar(item.name) }}</span>
          </div>
          <div class="min-w-0">
            <p class="mb-1 text-sm text-[#8d8d8a]">市场 › {{ typeLabel(item.type) }} › <span class="text-[#171717]">{{ item.name }}</span></p>
            <h2 class="clamp1 text-3xl font-bold tracking-tight text-[#171717]">{{ item.name }}</h2>
            <p class="mt-1 text-sm text-[#8d8d8a]">{{ item.source }}</p>
          </div>
        </div>
        <p class="mx-auto mt-5 max-w-[1380px] text-sm leading-7 text-[#575752]">{{ item.description }}</p>
      </header>
      <div class="slide-up mx-auto grid max-w-[1380px] gap-7 p-7 lg:grid-cols-[1fr_400px]">
        <div>
          <nav class="mb-4 flex gap-6 text-sm">
            <button class="border-b-2 border-[#171717] pb-2 font-medium text-[#171717]">Overview</button>
            <button class="pb-2 text-[#8d8d8a] hover:text-[#171717]">Tools</button>
          </nav>
          <article class="rounded-2xl border border-[#e9e9e7] bg-white p-6">
            <h3 class="text-2xl font-bold text-[#171717]">Overview</h3>
            <h4 class="mt-6 border-b border-[#e9e9e7] pb-2 text-lg font-bold text-[#171717]">它是什么？</h4>
            <p class="mt-4 text-sm leading-7 text-[#555]">{{ item.description }}</p>
          </article>
        </div>
        <aside>
          <AxButton
            variant="primary"
            size="lg"
            block
            class="mb-5 !rounded-xl"
            :disabled="installingKey === resultKey(item)"
            @click="emit('install', item)"
          >
            {{ installingKey === resultKey(item) ? "安装中..." : "安装此技能" }}
          </AxButton>
          <div class="rounded-2xl border border-[#e9e9e7] bg-white p-5">
            <h3 class="mb-4 text-lg font-bold text-[#171717]">信息</h3>
            <dl class="space-y-3 text-sm">
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">类型</dt><dd class="text-[#171717]">{{ typeLabel(item.type) }}</dd></div>
              <div class="flex justify-between"><dt class="text-[#8d8d8a]">来源</dt><dd class="text-[#171717]">{{ item.adapter }}</dd></div>
              <div v-if="item.version" class="flex justify-between"><dt class="text-[#8d8d8a]">版本</dt><dd class="font-mono text-[#171717]">v{{ item.version }}</dd></div>
              <div v-if="item.installs != null" class="flex justify-between"><dt class="text-[#8d8d8a]">安装量</dt><dd class="text-[#171717]">{{ item.installs }}</dd></div>
            </dl>
          </div>
        </aside>
      </div>
    </section>
  </div>
</template>

<style scoped>
.clamp1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fade-in { animation: fadeIn 0.18s ease-out both; }
.slide-up { animation: slideUp 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes slideUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
</style>
