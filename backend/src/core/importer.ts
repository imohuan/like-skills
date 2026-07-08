/**
 * 内容导入器 — 拖拽导入类型识别
 *
 * 识别规则（§8.2）：
 * 1. 目录含 SKILL.md → skill
 * 2. 单个 .md 含 frontmatter 且无 SKILL.md → prompt
 * 3. .json 含 mcpServers → mcp-config
 * 4. 目录含 package.json + MCP 特征 → mcp-code
 * 5. zip → 解压后递归识别
 */
import { readFile, mkdir, cp, stat, readdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, basename, extname, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { repoPath } from './repo.js'
import { findEntry, computeContentHash } from './indexer.js'
import type { IndexEntry } from './indexer.js'

const execAsync = promisify(exec)

// ---- 识别结果 ----

export interface ImportItem {
  type: 'skill' | 'prompt' | 'mcp-config' | 'mcp-code'
  name: string
  description: string
  sourceDir: string
  conflicts: boolean  // type+name 冲突
}

export interface ImportResult {
  entry: IndexEntry
  conflicts: boolean
  conflictEntry?: IndexEntry  // 冲突的现有条目
}

// ---- 主入口 ----

/**
 * 识别单个来源（文件或目录）
 * @returns ImportItem | null（无法识别时返回 null）
 */
export async function identify(sourcePath: string): Promise<ImportItem | null> {
  const s = await stat(sourcePath)

  // zip 文件：解压后递归识别
  if (!s.isDirectory() && sourcePath.endsWith('.zip')) {
    return identifyZip(sourcePath)
  }

  if (s.isDirectory()) {
    return identifyDirectory(sourcePath)
  }

  return identifyFile(sourcePath)
}

/**
 * 执行导入到仓库
 * @returns 导入结果（含冲突信息）
 */
export async function importItem(
  repoId: string,
  importItem: ImportItem,
): Promise<ImportResult> {
  const conflict = await findEntry(repoId, importItem.type, importItem.name)
  const conflicts = conflict !== null

  const dir = repoPath(repoId)

  let entry: IndexEntry

  switch (importItem.type) {
    case 'skill': {
      const destDir = join(dir, 'skills', importItem.name)
      await cp(importItem.sourceDir, destDir, { recursive: true, force: true })
      const skillMd = join(destDir, 'SKILL.md')
      entry = {
        name: importItem.name,
        description: importItem.description,
        tags: [],
        group: '',
        type: 'skill',
        path: `skills/${importItem.name}/SKILL.md`,
        version: '0.1.0',
        contentHash: await computeContentHash(skillMd),
      }
      break
    }
    case 'prompt': {
      await mkdir(join(dir, 'prompts'), { recursive: true })
      const destPath = join(dir, 'prompts', `${importItem.name}.md`)
      await cp(importItem.sourceDir, destPath)
      entry = {
        name: importItem.name,
        description: importItem.description,
        tags: [],
        group: '',
        type: 'prompt',
        path: `prompts/${importItem.name}.md`,
        version: '0.1.0',
        contentHash: await computeContentHash(destPath),
      }
      break
    }
    case 'mcp-config': {
      await mkdir(join(dir, 'mcp', 'configs'), { recursive: true })
      const destPath = join(dir, 'mcp', 'configs', `${importItem.name}.json`)
      await cp(importItem.sourceDir, destPath)
      entry = {
        name: importItem.name,
        description: importItem.description,
        tags: [],
        group: '',
        type: 'mcp-config',
        path: `mcp/configs/${importItem.name}.json`,
        version: '0.1.0',
        contentHash: await computeContentHash(destPath),
      }
      break
    }
    case 'mcp-code': {
      const destDir = join(dir, 'mcp', 'servers', importItem.name)
      await cp(importItem.sourceDir, destDir, { recursive: true, force: true })
      // Create .meta.json if not exists
      const metaPath = join(dir, 'mcp', 'servers', `${importItem.name}.meta.json`)
      if (!existsSync(metaPath)) {
        await import('node:fs/promises').then(fs =>
          fs.writeFile(metaPath, JSON.stringify({ name: importItem.name, description: importItem.description }, null, 2))
        )
      }
      const hashInput = `mcp-code:${importItem.name}:${Date.now()}`
      const { createHash } = await import('node:crypto')
      entry = {
        name: importItem.name,
        description: importItem.description,
        tags: [],
        group: '',
        type: 'mcp-code',
        path: `mcp/servers/${importItem.name}`,
        metaPath: `mcp/servers/${importItem.name}.meta.json`,
        version: '0.1.0',
        contentHash: 'sha256:' + createHash('sha256').update(hashInput).digest('hex'),
      }
      break
    }
    default:
      throw new Error(`Unknown import type: ${importItem.type}`)
  }

  return { entry, conflicts, conflictEntry: conflict || undefined }
}

// ---- 内部识别函数 ----

/** 识别目录 */
async function identifyDirectory(dir: string): Promise<ImportItem | null> {
  // 1. 含 SKILL.md → skill
  const skillMd = join(dir, 'SKILL.md')
  if (existsSync(skillMd)) {
    const content = await readFile(skillMd, 'utf-8')
    const { name, description } = parseFrontmatter(content)
    return {
      type: 'skill',
      name: name || basename(dir),
      description: description || '',
      sourceDir: dir,
      conflicts: false,
    }
  }

  // 4. 含 package.json + MCP 特征 → mcp-code
  const pkgJson = join(dir, 'package.json')
  if (existsSync(pkgJson)) {
    try {
      const pkg = JSON.parse(await readFile(pkgJson, 'utf-8'))
      const hasMcp = (
        (pkg.bin && JSON.stringify(pkg.bin).includes('mcp')) ||
        (pkg.name && pkg.name.includes('mcp')) ||
        (pkg.description && pkg.description.includes('mcp')) ||
        (pkg.keywords && pkg.keywords.some((k: string) => k.includes('mcp')))
      )
      if (hasMcp) {
        return {
          type: 'mcp-code',
          name: pkg.name || basename(dir),
          description: pkg.description || '',
          sourceDir: dir,
          conflicts: false,
        }
      }
    } catch { /* ignore */ }
  }

  return null
}

/** 识别单文件 */
async function identifyFile(filePath: string): Promise<ImportItem | null> {
  const ext = extname(filePath)

  // 2. .md 含 frontmatter → prompt
  if (ext === '.md') {
    try {
      const content = await readFile(filePath, 'utf-8')
      if (content.startsWith('---')) {
        const { name, description } = parseFrontmatter(content)
        return {
          type: 'prompt',
          name: name || basename(filePath, '.md'),
          description: description || '',
          sourceDir: filePath,
          conflicts: false,
        }
      }
    } catch { /* ignore */ }
  }

  // 3. .json 含 mcpServers → mcp-config
  if (ext === '.json') {
    try {
      const content = await readFile(filePath, 'utf-8')
      const parsed = JSON.parse(content)
      if (parsed.mcpServers) {
        const firstServer = Object.keys(parsed.mcpServers)[0]
        const name = firstServer || basename(filePath, '.json')
        return {
          type: 'mcp-config',
          name,
          description: parsed.description || `${name} MCP 配置`,
          sourceDir: filePath,
          conflicts: false,
        }
      }
    } catch { /* ignore */ }
  }

  return null
}

/** 解压 zip 并递归识别 */
async function identifyZip(zipPath: string): Promise<ImportItem | null> {
  const tempDir = join(tmpdir(), `like-skills-import-${Date.now()}`)
  try {
    await mkdir(tempDir, { recursive: true })

    // 解压（跨平台）
    if (process.platform === 'win32') {
      await execAsync(`powershell -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${tempDir}' -Force"`)
    } else {
      await execAsync(`unzip -o "${zipPath}" -d "${tempDir}"`)
    }

    // 递归识别：先看直接内容，再扫描子目录
    const entries = await readdir(tempDir, { withFileTypes: true })

    for (const entry of entries) {
      const full = join(tempDir, entry.name)
      const result = await identify(full)
      if (result) {
        // 更新 sourceDir 为解压后的路径
        result.sourceDir = full
        return result
      }
    }
  } finally {
    // 不立即删除 tempDir，由调用方在导入完成后清理
  }

  return null
}

// ---- frontmatter 解析（同 indexer.ts）----

function parseFrontmatter(content: string): { name: string; description: string } {
  const result = { name: '', description: '' }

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

    if (buffer && !trimmed.includes(':') && line.startsWith('  ')) {
      buffer += '\n' + trimmed
      continue
    }

    if (buffer && currentKey) {
      if (currentKey === 'name') result.name = buffer.trim()
      if (currentKey === 'description') result.description = buffer.trim()
      buffer = ''
      currentKey = ''
    }

    const colonIdx = trimmed.indexOf(':')
    if (colonIdx === -1) continue

    const key = trimmed.slice(0, colonIdx).trim()
    let value = trimmed.slice(colonIdx + 1).trim()

    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }

    if (value === '|') {
      currentKey = key
      buffer = ''
      continue
    }

    if (key === 'name') result.name = value
    if (key === 'description') result.description = value
  }

  if (buffer && currentKey) {
    if (currentKey === 'name') result.name = buffer.trim()
    if (currentKey === 'description') result.description = buffer.trim()
  }

  return result
}
