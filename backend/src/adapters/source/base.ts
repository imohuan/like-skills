/**
 * SourceAdapter 接口 + 适配器注册表
 *
 * 来源适配器负责"进来"：从外部平台搜索、浏览、安装内容到本地仓库。
 */
import type { IndexEntry } from '../../core/indexer.js'

// ---- 类型 ----

export interface SearchResult {
  name: string
  description: string
  type: string
  source: string
  tags?: string[]
  installs?: number
  adapter: string
  detailContent?: string
}

export interface FileSpec {
  path: string     // 目标仓库内相对路径
  content?: string // 文件内容（可选，不提供则从源复制）
}

export interface InstallLocalResult {
  type: 'local'
  entry: IndexEntry
  files: FileSpec[]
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

export interface InstallRemoteResult {
  type: 'remote'
  source: SourceEntry
}

export type InstallResult = InstallLocalResult | InstallRemoteResult

// ---- 接口 ----

export interface SourceAdapter {
  /** 适配器标识 */
  name: string
  /** 内容类型 */
  contentType: 'skill' | 'mcp' | 'prompt'

  /** 搜索 */
  search(query: string, opts?: { limit?: number }): Promise<SearchResult[]>

  /** 浏览列表 */
  list(opts?: { limit?: number; cursor?: string }): Promise<SearchResult[]>

  /** 详情（可选，不同来源能力不同） */
  getDetail?(source: string, name: string): Promise<SearchResult>

  /**
   * 安装到仓库
   * @param id 源内标识（如 GitHub repo 路径）
   * @param opts.mode 'local' 写 index.json，'remote' 写 sources.json，'auto' 自动判断
   */
  install(id: string, opts: { mode: 'local' | 'remote' | 'auto' }): Promise<InstallResult>
}

// ---- 注册表 ----

const registry = new Map<string, SourceAdapter>()

export function registerAdapter(adapter: SourceAdapter): void {
  registry.set(adapter.name, adapter)
}

export function getAdapter(name: string): SourceAdapter | undefined {
  return registry.get(name)
}

export function listAdapters(): SourceAdapter[] {
  return Array.from(registry.values())
}

export function listAdaptersByType(contentType: string): SourceAdapter[] {
  return Array.from(registry.values()).filter(a => a.contentType === contentType)
}
