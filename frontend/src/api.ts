// ============================================================
// API 层 — 通过 fetch() 调用后端 Fastify 接口
// 开发时 Vite 代理 /api → localhost:3121
// ============================================================

import type { SearchResult, IndexEntry, IndexFile, SourceEntry, Preset, InstallReport, PlatformInfo, RepoInfo } from './types'

// ---- helpers ----

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`GET ${path} ${res.status}`)
  return res.json()
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: 'POST' }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  const res = await fetch(path, {
    ...init,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error((err as any).error || `POST ${path} ${res.status}`)
  }
  return res.json()
}

async function del<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: 'DELETE' })
  if (!res.ok) throw new Error(`DELETE ${path} ${res.status}`)
  return res.json()
}

async function patch<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: 'PATCH' }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const res = await fetch(path, init)
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error((err as any).error || `PATCH ${path} ${res.status}`)
  }
  return res.json()
}

// ---- public API ----

export const api = {
  // Repo
  async getRepo(): Promise<RepoInfo> {
    const { repo } = await get<{ repo: RepoInfo }>('/api/repos/active')
    return repo
  },
  async listRepos(): Promise<RepoInfo[]> {
    const { repos } = await get<{ repos: RepoInfo[] }>('/api/repos')
    return repos
  },
  async switchRepo(id: string): Promise<RepoInfo> {
    const { repo } = await post<{ repo: RepoInfo }>(`/api/repos/${id}/switch`)
    return repo
  },
  async addRepo(data: { id: string; name: string; url: string }): Promise<RepoInfo> {
    const { repo } = await post<{ repo: RepoInfo }>('/api/repos', data)
    return repo
  },
  async removeRepo(id: string): Promise<void> {
    await del(`/api/repos/${id}`)
  },
  async openRepoFolder(id: string): Promise<{ success: boolean; path: string }> {
    return post(`/api/repos/${id}/open-folder`)
  },
  async getRepoOwnership(id: string): Promise<{ repoId: string; readonly: boolean; own: boolean | null }> {
    return get(`/api/repos/${id}/ownership`)
  },


  // Index
  async getIndex(): Promise<IndexFile> {
    return get<IndexFile>('/api/index')
  },
  async getSkills(): Promise<IndexEntry[]> {
    return get<IndexEntry[]>('/api/skills')
  },
  async getPrompts(): Promise<IndexEntry[]> {
    return get<IndexEntry[]>('/api/prompts')
  },
  async getMcp(): Promise<IndexEntry[]> {
    return get<IndexEntry[]>('/api/mcp')
  },
  async getSkillContent(name: string): Promise<{ content: string; entry: IndexEntry }> {
    return get(`/api/skills/${name}/content`)
  },
  async getPromptContent(name: string): Promise<{ content: string; entry: IndexEntry }> {
    return get(`/api/prompts/${name}/content`)
  },
  async getMcpContent(name: string): Promise<{ content: string; entry: IndexEntry }> {
    return get(`/api/mcp/${name}/content`)
  },
  // 技能文件夹文件列表
  async getSkillFiles(name: string): Promise<{ files: Array<{ name: string; path: string; size: number; ext: string; kind: 'file' | 'folder'; children?: any[] }>; folderPath: string }> {
    return get(`/api/skills/${name}/files`)
  },
  // 技能文件夹下某个文件内容
  async getSkillFileContent(name: string, file: string): Promise<{ content: string; fileName: string; size: number; path: string }> {
    return get(`/api/skills/${name}/file-content?file=${encodeURIComponent(file)}`)
  },
  async saveSkillContent(name: string, data: { content?: string; name?: string; description?: string; tags?: string; group?: string }): Promise<{ success: boolean }> {
    return post(`/api/skills/${name}/content`, data)
  },
  async savePromptContent(name: string, data: { content?: string; name?: string; description?: string; tags?: string; group?: string }): Promise<{ success: boolean }> {
    return post(`/api/prompts/${name}/content`, data)
  },
  async saveMcpContent(name: string, data: { content?: string }): Promise<{ success: boolean }> {
    return post(`/api/mcp/${name}/content`, data)
  },
  async createSkill(data: { name: string; description?: string; tags?: string; group?: string; content?: string }): Promise<{ entry: IndexEntry }> {
    return post('/api/skills/create', data)
  },
  async createPrompt(data: { name: string; description?: string; tags?: string; group?: string; content?: string }): Promise<{ entry: IndexEntry }> {
    return post('/api/prompts/create', data)
  },
  async createMcp(data: { name: string; description?: string; content?: string }): Promise<{ entry: IndexEntry }> {
    return post('/api/mcp/create', data)
  },
  async addSkill(entry: IndexEntry): Promise<IndexEntry> {
    return post<IndexEntry>('/api/skills', entry)
  },
  async removeSkill(name: string): Promise<void> {
    await del(`/api/skills/${name}`)
  },
  async removePrompt(name: string): Promise<void> {
    await del(`/api/prompts/${name}`)
  },
  async removeMcp(name: string): Promise<void> {
    await del(`/api/mcp/${name}`)
  },
  async toggleSkillEnabled(name: string, enabled: boolean): Promise<void> {
    await patch(`/api/skills/${name}`, { enabled })
  },
  async togglePromptEnabled(name: string, enabled: boolean): Promise<void> {
    await patch(`/api/prompts/${name}`, { enabled })
  },
  async toggleMcpEnabled(name: string, enabled: boolean): Promise<void> {
    await patch(`/api/mcp/${name}`, { enabled })
  },

  // Sources
  async getSources(): Promise<SourceEntry[]> {
    return get<SourceEntry[]>('/api/sources')
  },
  async addSource(source: SourceEntry): Promise<SourceEntry> {
    return post<SourceEntry>('/api/sources', source)
  },
  async removeSource(id: string): Promise<void> {
    await del(`/api/sources/${id}`)
  },

  // Presets
  async getPresets(): Promise<Preset[]> {
    return get<Preset[]>('/api/presets')
  },
  async createPreset(preset: Preset): Promise<Preset> {
    return post<Preset>('/api/presets', preset)
  },
  async deletePreset(id: string): Promise<void> {
    await del(`/api/presets/${id}`)
  },

  // Platforms
  async getPlatforms(): Promise<PlatformInfo[]> {
    return get<PlatformInfo[]>('/api/platforms')
  },
  async detectPlatforms(): Promise<PlatformInfo[]> {
    return post<PlatformInfo[]>('/api/platforms/detect')
  },

  // 扫描平台资源
  async scanPlatform(platform: string, scope: string = 'global', projectDir?: string): Promise<{ platform: string; scope: string; resources: Array<{ kind: string; name: string; description: string; path: string; exists: boolean }> }> {
    return post('/api/platforms/scan', { platform, scope, projectDir })
  },

  // 全平台扫描 + 版本合并
  async scanAllPlatforms(scope: string = 'global'): Promise<any> {
    return post('/api/platforms/scan-all', { scope })
  },

  // Install / Export
  async installPreset(presetId: string, platforms: string[], scope: 'global' | 'local', projectDir?: string, backup?: boolean): Promise<InstallReport[]> {
    return post<InstallReport[]>('/api/install', { presetId, platforms, scope, projectDir, backup })
  },
  async exportPreset(platform: string, scope: 'global' | 'local'): Promise<{ preset: Preset; backupDir: string }> {
    return post('/api/export', { platform, scope })
  },

  // Publish
  async publish(message: string): Promise<{ success: boolean; message: string }> {
    return post('/api/publish', { message })
  },

  // Search / Market
  async searchMarket(query: string, adapter?: string): Promise<SearchResult[]> {
    const params = new URLSearchParams({ q: query })
    if (adapter) params.set('adapter', adapter)
    return get<SearchResult[]>(`/api/market/search?${params}`)
  },
  async installFromMarket(adapter: string, id: string): Promise<IndexEntry> {
    return post<IndexEntry>('/api/market/install', { adapter, id })
  },
  async getMarketDetail(adapter: string, source: string, name: string): Promise<any> {
    const params = new URLSearchParams({ adapter, source, name })
    return get(`/api/market/detail?${params}`)
  },

  // Import (drag & drop)
  async importItem(type: string, name: string, files: string[]): Promise<IndexEntry> {
    return post<IndexEntry>('/api/import', { type, name, files })
  },

  // 打开指定路径文件夹
  async openFolder(path: string): Promise<{ success: boolean; path: string }> {
    return post('/api/open-folder', { path })
  },

    // 获取扫描文件内容
  async getFileContent(path: string, kind: string): Promise<{ content: string; path: string; kind: string; parsed?: any }> {
    return post('/api/platforms/file-content', { path, kind })
  },

  // 检测 MCP server 的工具列表
  async getMcpTools(path: string, name: string): Promise<{ name: string; command: string; args: string; toolCount: number; tools: Array<{ name: string; description: string; inputSchema: any }> }> {
    return post('/api/platforms/mcp-tools', { path, name })
  },

  // 执行 MCP 工具
  async callMcpTool(path: string, name: string, toolName: string, args: Record<string, unknown>): Promise<{ toolName: string; result: any }> {
    return post('/api/platforms/mcp-call', { path, name, toolName, args })
  },

  // 从扫描结果导入资源到项目
  async importResources(items: Array<{ platform: string; kind: string; name: string; path: string }>): Promise<{ imported: number; skipped: number; results: any[] }> {
    return post('/api/platforms/import', { items })
  },

  // Git status
  async getGitStatus(): Promise<{ isClean: boolean; commitCount: number; branch: string; hasRemote: boolean; ahead: number; behind: number }> {
    return get('/api/git/status')
  },

  // Settings
  async getSettings(): Promise<{ defaultScope: string; autoBackup: boolean }> {
    return get('/api/settings')
  },
  async updateSettings(settings: { defaultScope?: string; autoBackup?: boolean }): Promise<void> {
    await post('/api/settings', settings)
  },
}

export default api
