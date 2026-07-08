/**
 * 预设管理 — presets.json 读写 + 备份快照管理
 *
 * presets.json 存索引（随仓库走），备份内容在 ~/.like-skills/backups/<id>/
 */
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BACKUPS_DIR } from '../config.js'
import { repoPath } from './repo.js'
import { readIndex, findEntry } from './indexer.js'
import type { IndexEntry } from './indexer.js'

// ---- 类型 ----

export interface PresetItem {
  type: string
  name: string
  version: string
  contentHash: string
  targetForm?: string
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
  backupDir?: string
}

export interface PresetsFile {
  version: number
  presets: Preset[]
}

// ---- 读写 ----

export async function readPresets(repoId: string): Promise<PresetsFile> {
  const p = join(repoPath(repoId), 'presets.json')
  try {
    const content = await readFile(p, 'utf-8')
    return JSON.parse(content) as PresetsFile
  } catch {
    return { version: 1, presets: [] }
  }
}

export async function writePresets(repoId: string, data: PresetsFile): Promise<void> {
  await writeFile(
    join(repoPath(repoId), 'presets.json'),
    JSON.stringify(data, null, 2) + '\n',
    'utf-8',
  )
}

// ---- CRUD ----

export async function getPresets(repoId: string): Promise<Preset[]> {
  const data = await readPresets(repoId)
  return data.presets
}

export async function getPreset(repoId: string, id: string): Promise<Preset | null> {
  const data = await readPresets(repoId)
  return data.presets.find(p => p.id === id) || null
}

export async function createPreset(repoId: string, preset: Preset): Promise<Preset> {
  const data = await readPresets(repoId)
  data.presets.push(preset)
  await writePresets(repoId, data)
  return preset
}

export async function updatePreset(repoId: string, id: string, updates: Partial<Preset>): Promise<Preset | null> {
  const data = await readPresets(repoId)
  const idx = data.presets.findIndex(p => p.id === id)
  if (idx === -1) return null

  data.presets[idx] = { ...data.presets[idx], ...updates, updatedAt: new Date().toISOString() }
  await writePresets(repoId, data)
  return data.presets[idx]
}

export async function deletePreset(repoId: string, id: string): Promise<boolean> {
  const data = await readPresets(repoId)
  const idx = data.presets.findIndex(p => p.id === id)
  if (idx === -1) return false

  const preset = data.presets[idx]

  // 同时删除备份快照
  if (preset.backupDir) {
    try { await rm(preset.backupDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }

  data.presets.splice(idx, 1)
  await writePresets(repoId, data)
  return true
}

// ---- 引用完整性检测 ----

export interface IntegrityCheck {
  item: PresetItem
  status: 'ok' | 'modified' | 'missing'
  message?: string
}

/**
 * 检测 preset items 的引用完整性
 */
export async function checkIntegrity(repoId: string, preset: Preset): Promise<IntegrityCheck[]> {
  const results: IntegrityCheck[] = []

  for (const item of preset.items) {
    const entry = await findEntry(repoId, item.type, item.name)

    if (!entry) {
      results.push({ item, status: 'missing', message: `引用的 ${item.type} "${item.name}" 已不存在` })
      continue
    }

    if (entry.contentHash !== item.contentHash) {
      results.push({
        item,
        status: 'modified',
        message: '内容自 Preset 创建后已被修改，ContentHash 不匹配',
      })
      continue
    }

    results.push({ item, status: 'ok' })
  }

  return results
}


/**
 * 扫描 skills 目录生成 preset items 列表
 * 用于 exportPreset 时收集需要备份的 skill 条目
 */
export async function scanSkillBackupItems(skillDir: string): Promise<PresetItem[]> {
  const items: PresetItem[] = []
  const { existsSync: ex } = await import('node:fs')
  if (!ex(skillDir)) return items

  const { readdir } = await import('node:fs/promises')
  const { createHash } = await import('node:crypto')
  const entries = await readdir(skillDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillMd = join(skillDir, entry.name, 'SKILL.md')
    if (!ex(skillMd)) continue
    const content = await readFile(skillMd, 'utf-8')
    items.push({
      type: 'skill',
      name: entry.name,
      version: '0.1.0',
      contentHash: 'sha256:' + createHash('sha256').update(content).digest('hex'),
    })
  }
  return items
}
// ---- 备份快照 ----

/**
 * 创建备份快照：将文件复制到 ~/.like-skills/backups/<preset-id>/
 * @param repoId 仓库 id
 * @param presetId 预设 id
 * @param files 要备份的文件列表 { destPath: sourceContent }
 */
export async function createBackupSnapshot(
  presetId: string,
  sourceFiles: Map<string, string>,
): Promise<string> {
  const backupDir = join(BACKUPS_DIR, presetId)
  await mkdir(backupDir, { recursive: true })

  for (const [relativePath, sourcePath] of sourceFiles) {
    const dest = join(backupDir, relativePath)
    await mkdir(join(dest, '..'), { recursive: true })
    await cp(sourcePath, dest, { recursive: true })
  }

  return backupDir
}

/**
 * 从备份快照恢复文件
 * @returns 恢复的文件路径列表
 */
export async function restoreFromSnapshot(
  presetId: string,
  targetDir: string,
): Promise<string[]> {
  const backupDir = join(BACKUPS_DIR, presetId)
  if (!existsSync(backupDir)) {
    throw new Error(`Backup not found: ${backupDir}`)
  }

  const restored: string[] = []

  // 递归复制备份内容到目标目录
  await cp(backupDir, targetDir, {
    recursive: true,
    force: true,
  })

  // 收集恢复的文件列表
  async function collectFiles(dir: string, base: string) {
    const { readdir } = await import('node:fs/promises')
    const entries = await readdir(dir, { withFileTypes: true })
    for (const e of entries) {
      const full = join(dir, e.name)
      const rel = join(base, e.name)
      if (e.isDirectory()) {
        await collectFiles(full, rel)
      } else {
        restored.push(rel)
      }
    }
  }

  await collectFiles(backupDir, '')
  return restored
}

/**
 * 备份当前平台配置（导出预设场景）
 * @returns backupDir 路径
 */
export async function backupPlatformConfig(
  presetId: string,
  platformSkillDir: string,
  mcpConfigPath: string,
  promptsDir?: string,
): Promise<string> {
  const files = new Map<string, string>()

  // Skills
  if (existsSync(platformSkillDir)) {
    files.set('skills', platformSkillDir)
  }

  // MCP config
  if (existsSync(mcpConfigPath)) {
    files.set('mcp', mcpConfigPath)
  }

  // Prompts
  if (promptsDir && existsSync(promptsDir)) {
    files.set('prompts', promptsDir)
  }

  return createBackupSnapshot(presetId, files)
}

/**
 * 清理指定 preset 的备份快照
 */
export async function removeBackupSnapshot(presetId: string): Promise<void> {
  const backupDir = join(BACKUPS_DIR, presetId)
  if (existsSync(backupDir)) {
    await rm(backupDir, { recursive: true, force: true })
  }
}
