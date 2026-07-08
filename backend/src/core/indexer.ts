/**
 * 索引管理 — index.json 读写 + 重建 + contentHash + 去重
 *
 * 唯一键 = type + name（同类型内唯一，跨类型可重名）
 */
import { readFile, writeFile, mkdir, readdir, stat, access, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'
import { repoPath } from './repo.js'

// ---- 类型 ----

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
  metaPath?: string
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

// ---- 工厂 ----

export function createEmptyIndex(): IndexFile {
  return { version: 1, updatedAt: new Date().toISOString(), skills: [], prompts: [], mcp: [] }
}

// ---- 读 ----

export async function readIndex(repoId: string): Promise<IndexFile> {
  const p = join(repoPath(repoId), 'index.json')
  try {
    const content = await readFile(p, 'utf-8')
    const parsed = JSON.parse(content)

    // Ensure all arrays exist
    return {
      version: parsed.version || 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      skills: parsed.skills || [],
      prompts: parsed.prompts || [],
      mcp: parsed.mcp || [],
    }
  } catch {
    return createEmptyIndex()
  }
}

// ---- 写 ----

export async function writeIndex(repoId: string, index: IndexFile): Promise<void> {
  index.updatedAt = new Date().toISOString()
  const dir = repoPath(repoId)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n', 'utf-8')
}

// ---- 增删改 ----

/**
 * 添加条目（按 type+name 去重）
 */
export async function upsertEntry(repoId: string, entry: IndexEntry): Promise<IndexFile> {
  const index = await readIndex(repoId)

  let list: IndexEntry[]
  if (entry.type === 'skill') list = index.skills
  else if (entry.type === 'prompt') list = index.prompts
  else list = index.mcp

  const existingIdx = list.findIndex(e => e.name === entry.name)
  if (existingIdx >= 0) {
    list[existingIdx] = entry
  } else {
    if (entry.enabled === undefined) entry.enabled = true
    list.push(entry)
  }

  await writeIndex(repoId, index)
  return index
}

/**
 * 删除条目（按 type+name）
 */
export async function removeEntry(repoId: string, type: string, name: string): Promise<IndexFile> {
  const index = await readIndex(repoId)

  let entry: IndexEntry | undefined
  if (type === 'skill') {
    entry = index.skills.find(s => s.name === name)
    index.skills = index.skills.filter(s => s.name !== name)
  } else if (type === 'prompt') {
    entry = index.prompts.find(p => p.name === name)
    index.prompts = index.prompts.filter(p => p.name !== name)
  } else {
    entry = index.mcp.find(m => m.name === name)
    index.mcp = index.mcp.filter(m => m.name !== name)
  }

  // delete actual files
  if (entry) {
    const baseDir = repoPath(repoId)
    const entryPath = join(baseDir, entry.path)
    try {
      const s = await stat(entryPath)
      if (s.isDirectory()) {
        await rm(entryPath, { recursive: true, force: true })
      } else {
        await rm(entryPath, { force: true })
      }
      // also remove parent dir if empty (for skills/<name>/SKILL.md)
      const parentDir = join(entryPath, '..')
      try {
        const parentStat = await stat(parentDir)
        if (parentStat.isDirectory()) {
          const remaining = await readdir(parentDir)
          if (remaining.length === 0) {
            await rm(parentDir, { recursive: true, force: true })
          }
        }
      } catch { /* parent doesn't exist */ }
    } catch { /* file already gone */ }
  }

  await writeIndex(repoId, index)
  return index
}

/**
 * 查找条目（按 type+name）
 */
export async function findEntry(repoId: string, type: string, name: string): Promise<IndexEntry | null> {
  const index = await readIndex(repoId)
  let list: IndexEntry[]
  if (type === 'skill') list = index.skills
  else if (type === 'prompt') list = index.prompts
  else list = index.mcp
  return list.find(e => e.name === name) || null
}

// ---- contentHash ----

/** 计算文件内容的 SHA-256 */
export async function computeContentHash(filePath: string): Promise<string> {
  const content = await readFile(filePath, 'utf-8')
  return 'sha256:' + createHash('sha256').update(content).digest('hex')
}

// ---- 重建索引 ----

/**
 * 从纯 vercel 结构（无 index.json）重建索引。
 * 扫描 skills/ 目录，为每个含 SKILL.md 的目录生成 index entry。
 */
export async function rebuildIndex(repoId: string): Promise<IndexFile> {
  const dir = repoPath(repoId)
  const skillsDir = join(dir, 'skills')

  if (!existsSync(skillsDir)) {
    return createEmptyIndex()
  }

  const index = createEmptyIndex()

  // 递归扫描 skills/ 目录
  async function scanSkills(baseDir: string): Promise<void> {
    const entries = await readdir(baseDir, { withFileTypes: true })

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillDir = join(baseDir, entry.name)
      const skillMd = join(skillDir, 'SKILL.md')

      if (existsSync(skillMd)) {
        const content = await readFile(skillMd, 'utf-8')
        const { name, description, tags, group } = parseFrontmatter(content)

        index.skills.push({ enabled: true, 
          name: name || entry.name,
          description: description || '',
          tags,
          group: group || '',
          type: 'skill',
          path: relative(dir, skillMd).replace(/\\/g, '/'),
          version: '0.1.0',
          contentHash: await computeContentHash(skillMd),
        })
      }

      // 递归 depth-2（skills/<category>/<name>/SKILL.md）
      await scanSkills(skillDir)
    }
  }

  await scanSkills(skillsDir)

  // 也扫描 prompts/ 和 mcp/ 目录
  const promptsDir = join(dir, 'prompts')
  if (existsSync(promptsDir)) {
    const promptFiles = await readdir(promptsDir)
    for (const file of promptFiles) {
      if (!file.endsWith('.md')) continue
      const filePath = join(promptsDir, file)
      const content = await readFile(filePath, 'utf-8')
      const { name, description, tags, group } = parseFrontmatter(content)

      index.prompts.push({ enabled: true, 
        name: name || file.replace('.md', ''),
        description: description || '',
        tags,
        group: group || '',
        type: 'prompt',
        path: relative(dir, filePath).replace(/\\/g, '/'),
        version: '0.1.0',
        contentHash: await computeContentHash(filePath),
      })
    }
  }

  const mcpConfigsDir = join(dir, 'mcp', 'configs')
  if (existsSync(mcpConfigsDir)) {
    const configFiles = await readdir(mcpConfigsDir)
    for (const file of configFiles) {
      if (!file.endsWith('.json')) continue
      const filePath = join(mcpConfigsDir, file)
      const content = await readFile(filePath, 'utf-8')
      try {
        const parsed = JSON.parse(content)
        const mcpName = parsed.name || file.replace('.json', '')
        index.mcp.push({ enabled: true, 
          name: mcpName,
          description: parsed.description || '',
          tags: [],
          group: '',
          type: 'mcp-config',
          path: relative(dir, filePath).replace(/\\/g, '/'),
          version: '0.1.0',
          contentHash: await computeContentHash(filePath),
        })
      } catch {
        // 无效 JSON，跳过
      }
    }
  }

  // 扫描 mcp/servers/ 目录（代码型 MCP）
  const mcpServersDir = join(dir, 'mcp', 'servers')
  if (existsSync(mcpServersDir)) {
    const serverDirs = await readdir(mcpServersDir, { withFileTypes: true })
    for (const entry of serverDirs) {
      if (!entry.isDirectory()) continue
      const serverDir = join(mcpServersDir, entry.name)
      const metaFile = join(dir, 'mcp', 'servers', `${entry.name}.meta.json`)

      let meta: { name?: string; description?: string } = {}
      if (existsSync(metaFile)) {
        try {
          meta = JSON.parse(await readFile(metaFile, 'utf-8'))
        } catch { /* ignore */ }
      }

      // 计算整个 server 目录的 hash（简化：用目录名 + 文件列表）
      const serverFiles = await readdir(serverDir)
      const hashInput = JSON.stringify({ name: entry.name, files: serverFiles.sort() })
      const contentHash = 'sha256:' + createHash('sha256').update(hashInput).digest('hex')

      index.mcp.push({ enabled: true, 
        name: meta.name || entry.name,
        description: meta.description || '',
        tags: [],
        group: '',
        type: 'mcp-code',
        path: relative(dir, serverDir).replace(/\\/g, '/'),
        metaPath: metaFile ? relative(dir, metaFile).replace(/\\/g, '/') : undefined,
        version: '0.1.0',
        contentHash,
      })
    }
  }

  // 写回索引
  await writeIndex(repoId, index)
  return index
}

// ---- frontmatter 解析 ----

function parseFrontmatter(content: string): {
  name: string
  description: string
  tags: string[]
  group: string
} {
  const result = { name: '', description: '', tags: [] as string[], group: '' }

  // 检查是否有 YAML frontmatter
  if (!content.startsWith('---')) return result

  const end = content.indexOf('---', 3)
  if (end === -1) return result

  const fm = content.slice(3, end)
  const lines = fm.split('\n')

  let currentKey = ''
  let buffer = ''

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue

    // 多行值 continuation (| 模式)
    if (buffer && !trimmed.includes(':') && line.startsWith('  ')) {
      buffer += '\n' + trimmed
      continue
    }

    // flush
    if (buffer && currentKey) {
      setField(result, currentKey, buffer.trim())
      buffer = ''
      currentKey = ''
    }

    const colonIdx = trimmed.indexOf(':')
    if (colonIdx === -1) continue

    const key = trimmed.slice(0, colonIdx).trim()
    let value = trimmed.slice(colonIdx + 1).trim()

    // 移除引号
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }

    // 多行值 (|)
    if (value === '|') {
      currentKey = key
      buffer = ''
      continue
    }

    setField(result, key, value)
  }

  // flush remaining
  if (buffer && currentKey) {
    setField(result, currentKey, buffer.trim())
  }

  return result
}

function setField(result: { name: string; description: string; tags: string[]; group: string }, key: string, value: string) {
  switch (key) {
    case 'name': result.name = value; break
    case 'description': result.description = value; break
    case 'group': result.group = value; break
    case 'tags':
      result.tags = value
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map(t => t.trim().replace(/['"]/g, ''))
        .filter(Boolean)
      break
  }
}
