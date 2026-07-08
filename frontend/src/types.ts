// ============================================================
// 前端类型定义 — 与 utils/src/types.ts 对应
// ============================================================

export interface IndexEntry {
  name: string
  description: string
  tags: string[]
  group: string
  type: 'skill' | 'prompt' | 'mcp-config' | 'mcp-code'
  path: string
  version: string
  contentHash: string
  origin?: SkillOrigin
  metaPath?: string  // mcp-code 专用
  enabled?: boolean
}

export interface SkillOrigin {
  adapter: string
  url: string
  originalPath: string
  upstreamHash?: string
  syncedAt: string
  updatable: boolean
}

export interface IndexFile {
  version: number
  updatedAt: string
  skills: IndexEntry[]
  prompts: IndexEntry[]
  mcp: IndexEntry[]
}

export interface SourceEntry {
  id: string
  name: string
  type: string
  adapter: string
  url: string
  installCmd?: string
  tags: string[]
  addedAt: string
}

export interface PresetItem {
  type: string
  name: string
  version: string
  contentHash: string
  targetForm?: string  // prompt 目标形式
}

export interface Preset {
  id: string
  name: string
  description: string
  tags: string[]
  repoId: string
  items: PresetItem[]
  source: 'manual' | 'export'
  platform: string
  scope: string
  createdAt: string
  updatedAt: string
  backupDir?: string  // export 类型 preset 的备份目录
}

export interface InstallResult {
  item: { type: string; name: string }
  status: 'installed' | 'skipped' | 'failed' | 'converted'
  message?: string
  rollbackPath?: string
}

export interface InstallReport {
  platform: string
  results: InstallResult[]
  backupPresetId?: string
}

export interface PlatformInfo {
  name: string
  label: string
  installed: boolean
  path: string
  supportedPromptForms: string[]
  defaultPromptForm: string
}

export interface RepoInfo {
  id: string
  name: string
  url: string
  localPath: string
  active: boolean
  isClean: boolean
  commitCount: number
  branch: string
  hasRemote: boolean
  ahead: number
  behind: number
}

export interface SearchResult {
  name: string
  description: string
  type: string
  source: string
  adapter: string
  tags?: string[]
  installs?: number
  version?: string
}
