/**
 * TargetAdapter 基类 — 目标平台适配器接口
 *
 * 职责：安装 preset 到平台、从平台导出配置、检测安装状态
 */
import type { Preset, PresetItem } from '../../core/presets.js'
import type { IndexEntry } from '../../core/indexer.js'
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// ---- InstallReport ----

export interface InstallResultItem {
  item: { type: string; name: string }
  status: 'installed' | 'skipped' | 'failed' | 'converted'
  message?: string
  rollbackPath?: string
}

export interface InstallReport {
  platform: string
  results: InstallResultItem[]
  backupPresetId?: string
}

/** 平台扫描结果 — 单个资源 */
export interface PlatformResource {
  kind: string        // "skill" | "command" | "agent" | "mcp" | "hook" | "rule"
  name: string
  description: string
  path: string        // 平台目录下的绝对路径
  exists: boolean
  extra?: any         // 附加数据（MCP: 单个 server 配置）
}

// ---- 接口 ----

export interface TargetAdapter {
  /** 适配器标识（claude-code / cursor / codex / workbuddy）*/
  name: string
  /** 显示名称 */
  label: string

  /** 检测平台是否已安装 */
  detect(): Promise<{ installed: boolean; path?: string }>

  /** 获取目标路径（全局/项目） */
  paths(opts: { scope: 'global' | 'local'; projectDir?: string }): {
    skillDir: string
    mcpConfigPath: string
    promptsDir?: string
  }

  /** 该平台支持的 prompt 目标形式 */
  supportedPromptForms(): string[]

  /** 默认的 prompt 目标形式 */
  defaultPromptForm(): string

  /**
   * 安装 preset 到平台
   * @returns InstallReport（含每条安装结果 + 可选的备份 preset id）
   */
  installPreset(preset: Preset, entries: Map<string, IndexEntry>, opts: {
    scope: 'global' | 'local'
    projectDir?: string
    backup: boolean
  }): Promise<InstallReport>

  /**
   * 从平台导出当前配置为 preset
   * @returns 生成的 preset + 备份路径
   */
  exportPreset(opts: {
    scope: 'global' | 'local'
    projectDir?: string
  }): Promise<{ preset: Preset; backupDir: string }>

  /** 扫描平台原生资源（不修改任何文件） */
  scanResources(opts: {
    scope: 'global' | 'local'
    projectDir?: string
  }): Promise<PlatformResource[]>
}

// ---- 基类辅助方法 ----

/**
 * 回滚：删除已写入文件列表
 */
export async function rollback(writtenFiles: string[]): Promise<void> {
  for (const file of writtenFiles.reverse()) {
    try {
      await rm(file, { recursive: true, force: true })
    } catch {
      // 删除失败不中断
    }
  }
}

/**
 * 安装 skill：复制目录到目标 skills 目录
 */
export async function installSkillTo(
  sourceDir: string,
  targetSkillDir: string,
): Promise<string[]> {
  const written: string[] = []

  // 递归复制
  async function copyDir(src: string, dest: string) {
    await mkdir(dest, { recursive: true })
    const { readdir } = await import('node:fs/promises')
    const entries = await readdir(src, { withFileTypes: true })
    for (const entry of entries) {
      const s = join(src, entry.name)
      const d = join(dest, entry.name)
      if (entry.isDirectory()) {
        await copyDir(s, d)
      } else {
        await cp(s, d)
        written.push(d)
      }
    }
  }

  await copyDir(sourceDir, targetSkillDir)
  return written
}

/**
 * 合并 JSON 配置（MCP servers）
 * 按 server name 合并，同名提示冲突
 */
export function mergeMcpConfig(
  existing: Record<string, unknown>,
  newServers: Record<string, unknown>,
): { merged: Record<string, unknown>; conflicts: string[] } {
  const merged = { ...existing }
  const existingServers = (merged.mcpServers || {}) as Record<string, unknown>
  const conflicts: string[] = []

  for (const [name, config] of Object.entries(newServers)) {
    if (existingServers[name]) {
      conflicts.push(name)
      continue
    }
    existingServers[name] = config
  }

  merged.mcpServers = existingServers
  return { merged, conflicts }
}

/**
 * 安全读取 JSON 文件，不存在返回 null
 */
export async function readJsonFile(path: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(path, 'utf-8'))
  } catch {
    return null
  }
}

/**
 * 安全写入 JSON 文件（2 空格缩进）
 */
export async function writeJsonFile(path: string, data: unknown): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, JSON.stringify(data, null, 2) + '\n', 'utf-8')
}


/**
 * 文件快照回滚：对指定文件路径做快照，fn 执行过程中如果抛出异常，
 * 自动将文件恢复到快照状态。文件不存在则删除。
 */
export async function withFileBackup<T>(paths: string[], fn: () => Promise<T>): Promise<T> {
  const snapshots = new Map<string, string | null>()
  for (const path of paths) {
    try {
      snapshots.set(path, await readFile(path, 'utf-8'))
    } catch {
      snapshots.set(path, null)
    }
  }

  try {
    return await fn()
  } catch (err) {
    for (const [path, content] of snapshots) {
      if (content === null) {
        await rm(path, { force: true }).catch(() => undefined)
      } else {
        await mkdir(join(path, '..'), { recursive: true })
        await writeFile(path, content, 'utf-8')
      }
    }
    throw err
  }
}
// ---- 注册表 ----

const targetRegistry = new Map<string, TargetAdapter>()

export function registerTargetAdapter(adapter: TargetAdapter): void {
  targetRegistry.set(adapter.name, adapter)
}

export function getTargetAdapter(name: string): TargetAdapter | undefined {
  return targetRegistry.get(name)
}

export function listTargetAdapters(): TargetAdapter[] {
  return Array.from(targetRegistry.values())
}

/** 公共 frontmatter 解析 — 提取 description */
export function parseFrontmatterDescription(content: string): string {
  if (!content.startsWith('---')) return ''
  const end = content.indexOf('---', 3)
  if (end === -1) return ''
  const fm = content.slice(3, end)
  const lines = fm.split('\n')
  let description = ''
  let inDesc = false
  let descBuffer = ''
  for (const line of lines) {
    if (inDesc) {
      if (line.trim() === '' || (!line.startsWith('  ') && !line.startsWith('\t') && line.includes(':'))) {
        description = descBuffer.trim()
        inDesc = false
        descBuffer = ''
        if (line.trim() === '') continue
      } else {
        descBuffer += (descBuffer ? '\n' : '') + line.trim()
        continue
      }
    }
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) continue
    const key = line.slice(0, colonIdx).trim()
    let value = line.slice(colonIdx + 1).trim()
    if (key === 'description') {
      if (value === '|' || value === '>' || value === '|-') {
        inDesc = true
        descBuffer = ''
      } else {
        description = value.replace(/^["']|["']$/g, '')
      }
    }
  }
  if (inDesc && descBuffer) description = descBuffer.trim()
  return description
}

/** 扫描 skills 目录（通用） */
export async function scanSkillDir(
  skillDir: string,
  pathPrefix: string,
): Promise<PlatformResource[]> {
  const resources: PlatformResource[] = []
  const { readdir, readFile } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')
  if (!existsSync(skillDir)) return resources
  const entries = await readdir(skillDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillMd = join(skillDir, entry.name, 'SKILL.md')
    const exists = existsSync(skillMd)
    let description = ''
    if (exists) {
      try {
        const content = await readFile(skillMd, 'utf-8')
        description = parseFrontmatterDescription(content)
      } catch { /* ignore */ }
    }
    resources.push({
      kind: 'skill',
      name: entry.name,
      description,
      path: join(skillDir, entry.name),
      exists,
    })
  }
  return resources
}

/** 扫描 .md 文件目录（通用） */
export async function scanMdDir(
  dir: string,
  kind: string,
  pathPrefix: string,
): Promise<PlatformResource[]> {
  const resources: PlatformResource[] = []
  const { readdir, readFile } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')
  if (!existsSync(dir)) return resources
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    const filePath = join(dir, entry.name)
    let description = ''
    try {
      const content = await readFile(filePath, 'utf-8')
      description = parseFrontmatterDescription(content)
    } catch { /* ignore */ }
    resources.push({
      kind,
      name: entry.name.replace('.md', ''),
      description,
      path: join(dir, entry.name),
      exists: true,
    })
  }
  return resources
}

/** 扫描 JSON MCP 配置 */
export async function scanMcpJson(
  mcpConfigPath: string,
  pathLabel: string,
): Promise<PlatformResource[]> {
  const resources: PlatformResource[] = []
  try {
    const mcpConfig = await readJsonFile(mcpConfigPath)
    if (mcpConfig?.mcpServers && typeof mcpConfig.mcpServers === 'object') {
      for (const [name, config] of Object.entries(mcpConfig.mcpServers as Record<string, unknown>)) {
        resources.push({
          kind: 'mcp',
          name,
          description: (config as any)?.description || `MCP Server: ${name}`,
          path: mcpConfigPath,
          exists: true,
          extra: config,
        })
      }
    }
  } catch { /* ignore */ }
  return resources
}
/** 扫描目录下的所有文件（非 .md，用于 hooks 等） */
export async function scanFileDir(
  dir: string,
  kind: string,
  pathPrefix: string,
): Promise<PlatformResource[]> {
  const resources: PlatformResource[] = []
  const { readdir } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')
  if (!existsSync(dir)) return resources
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile()) continue
    resources.push({
      kind,
      name: entry.name,
      description: '',
      path: join(dir, entry.name),
      exists: true,
    })
  }
  return resources
}
