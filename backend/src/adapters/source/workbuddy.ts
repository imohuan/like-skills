/**
 * WorkBuddyAdapter — 搜索和导入 WorkBuddy skills
 *
 * 从 ~/.workbuddy/skills/ 导入本地 skill 或从市场搜索
 */
import type { SourceAdapter, SearchResult, InstallResult } from './base.js'
import { registerAdapter } from './base.js'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'

class WorkBuddyAdapter implements SourceAdapter {
  name = 'workbuddy'
  contentType = 'skill' as const

  async search(query: string, opts?: { limit?: number }): Promise<SearchResult[]> {
    // 从本地 ~/.workbuddy/skills/ 搜索
    const skillsDir = join(homedir(), '.workbuddy', 'skills')
    if (!existsSync(skillsDir)) return []

    const limit = opts?.limit || 10
    const results: SearchResult[] = []

    try {
      const entries = await readdir(skillsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const skillMd = join(skillsDir, entry.name, 'SKILL.md')
        if (!existsSync(skillMd)) continue

        const content = await readFile(skillMd, 'utf-8')
        const { name, description } = extractFrontmatter(content)

        const nameMatch = name || entry.name
        if (query && !nameMatch.toLowerCase().includes(query.toLowerCase()) &&
            !description.toLowerCase().includes(query.toLowerCase())) {
          continue
        }

        results.push({
          name: nameMatch,
          description: description || '',
          type: 'skill',
          source: `workbuddy:${nameMatch}`,
          tags: [],
          adapter: 'workbuddy',
        })

        if (results.length >= limit) break
      }
    } catch {
      // ignore
    }

    return results
  }

  async list(opts?: { limit?: number }): Promise<SearchResult[]> {
    return this.search('', opts)
  }

  async install(id: string, opts: { mode: 'local' | 'remote' | 'auto' }): Promise<InstallResult> {
    const skillsDir = join(homedir(), '.workbuddy', 'skills')
    const skillDir = join(skillsDir, id)
    const skillMd = join(skillDir, 'SKILL.md')

    if (!existsSync(skillMd)) {
      throw new Error(`Skill "${id}" not found in ~/.workbuddy/skills/`)
    }

    if (opts.mode === 'remote') {
      return {
        type: 'remote',
        source: {
          id: `workbuddy-${id}`,
          name: id,
          type: 'skill',
          adapter: 'workbuddy',
          url: `~/.workbuddy/skills/${id}`,
          tags: [],
          addedAt: new Date().toISOString(),
        },
      }
    }

    // local: 复制文件
    const content = await readFile(skillMd, 'utf-8')
    const { name, description } = extractFrontmatter(content)
    const { createHash } = await import('node:crypto')
    const contentHash = 'sha256:' + createHash('sha256').update(content).digest('hex')

    // 收集目录下所有文件
    const files = await collectFiles(skillDir, `skills/${name || id}`)

    return {
      type: 'local',
      entry: {
        name: name || id,
        description: description || '',
        tags: [],
        group: '',
        type: 'skill',
        path: `skills/${name || id}/SKILL.md`,
        version: '0.1.0',
        contentHash,
      },
      files,
    }
  }
}

// ---- helpers ----

function extractFrontmatter(content: string): { name: string; description: string } {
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

    // 多行值 continuation（缩进行，不含冒号）
    if (currentKey && !trimmed.includes(':') && line.match(/^\s\s/)) {
      buffer += ' ' + trimmed
      continue
    }

    // flush previous buffer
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
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }

    // 开始多行值追踪
    currentKey = key
    buffer = value
  }

  // flush remaining buffer
  if (buffer && currentKey) {
    if (currentKey === 'name') result.name = buffer.trim()
    if (currentKey === 'description') result.description = buffer.trim()
  }

  return result
}

async function collectFiles(dir: string, prefix: string): Promise<{ path: string; content?: string }[]> {
  const result: { path: string; content?: string }[] = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    const rel = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      result.push(...await collectFiles(full, rel))
    } else {
      const content = await readFile(full, 'utf-8')
      result.push({ path: rel, content })
    }
  }
  return result
}

const adapter = new WorkBuddyAdapter()
registerAdapter(adapter)
export default adapter
