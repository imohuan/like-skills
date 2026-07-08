/**
 * VercelSkillsAdapter — 通过 skills.sh API 搜索和安装 skill
 *
 * API: GET https://skills.sh/api/search?q={query}&limit={limit}
 * 安装: git clone --depth=1 + 复制 skill 目录
 */
import type { SourceAdapter, SearchResult, InstallResult } from './base.js'
import { registerAdapter } from './base.js'
import { mkdtemp, rm, cp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import type { IndexEntry } from '../../core/indexer.js'

const execAsync = promisify(exec)

const API_BASE = 'https://skills.sh/api'

// ---- frontmatter 解析 ----

function parseFrontmatter(content: string): { name: string; description: string } {
  const result = { name: '', description: '' }
  if (!content.startsWith('---')) return result
  const end = content.indexOf('---', 3)
  if (end === -1) return result
  const fm = content.slice(3, end)
  const lines = fm.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    const colonIdx = trimmed.indexOf(':')
    if (colonIdx === -1) continue
    const key = trimmed.slice(0, colonIdx).trim()
    let value = trimmed.slice(colonIdx + 1).trim()
    if ((value === '>' || value === '|') && key === 'description') {
      const block: string[] = []
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].startsWith(' ') && lines[j].trim().includes(':')) break
        if (lines[j].trim()) block.push(lines[j].trim())
        i = j
      }
      result.description = block.join(value === '>' ? ' ' : '\n')
      continue
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (key === 'name') result.name = value
    if (key === 'description') result.description = value
  }
  return result
}

// ---- 实现 ----

class VercelSkillsAdapter implements SourceAdapter {
  name = 'vercel-skills'
  contentType = 'skill' as const

  async search(query: string, opts?: { limit?: number }): Promise<SearchResult[]> {
    const limit = opts?.limit || 10
    const res = await fetch(`${API_BASE}/search?q=${encodeURIComponent(query)}&limit=${limit}`)
    if (!res.ok) throw new Error(`skills.sh API error: ${res.status}`)

    const data = await res.json() as { skills?: Array<{ id: string; skillId: string; name: string; installs: number; source: string }> }
    return (data.skills || []).map(s => ({
      name: s.name,
      description: "来自 " + s.source,
      type: 'skill',
      source: s.source,
      installs: s.installs,
      tags: [],
      adapter: 'vercel-skills',
    }))
  }

  async getDetail(source: string, name: string): Promise<SearchResult & { detailContent?: string }> {
    const rawUrl = "https://raw.githubusercontent.com/" + source + "/main/skills/" + name + "/SKILL.md"
    try {
      const res = await fetch(rawUrl)
      if (!res.ok) throw new Error("HTTP " + res.status)
      const content = await res.text()
      const fm = parseFrontmatter(content)
      return {
        name: fm.name || name,
        description: fm.description || "来自 " + source,
        type: "skill",
        source,
        tags: [],
        adapter: "vercel-skills",
        detailContent: content,
      }
    } catch (error) {
      return {
        name,
        description: error instanceof Error ? `详情加载失败：${error.message}` : "来自 " + source,
        type: "skill",
        source,
        tags: [],
        adapter: "vercel-skills",
        detailContent: "",
      }
    }
  }

  async list(opts?: { limit?: number }): Promise<SearchResult[]> {
    return this.search('', { limit: opts?.limit || 20 })
  }

  async install(id: string, opts: { mode: 'local' | 'remote' | 'auto' }): Promise<InstallResult> {
    const mode = opts.mode

    if (mode === 'remote') {
      return {
        type: 'remote',
        source: {
          id: `vercel-${Date.now()}`,
          name: id,
          type: 'skill',
          adapter: 'vercel-skills',
          url: `https://github.com/${id}`,
          installCmd: `npx skills add ${id}`,
          tags: [],
          addedAt: new Date().toISOString(),
        },
      }
    }

    // local mode: clone + extract
    const tempDir = await mkdtemp(join(tmpdir(), 'like-skills-vercel-'))
    try {
      await execAsync(`git clone --depth=1 "https://github.com/${id}" "${tempDir}"`, {
        timeout: 120000,
        env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' },
      })

      // 扫描 skills/ 目录
      return await this._scanSkills(tempDir, id)
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  private async _scanSkills(tempDir: string, source: string): Promise<InstallResult> {
    const { readdir, stat } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')
    const { join: pathJoin } = await import('node:path')

    const skillsDir = pathJoin(tempDir, 'skills')
    if (!existsSync(skillsDir)) {
      throw new Error(`No skills/ directory found in ${source}`)
    }

    // 简单扫描（单层）
    const entries = await readdir(skillsDir, { withFileTypes: true })
    const files: { path: string; content?: string }[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillDir = pathJoin(skillsDir, entry.name)
      const skillMd = pathJoin(skillDir, 'SKILL.md')

      if (existsSync(skillMd)) {
        const content = await readFile(skillMd, 'utf-8')
        const { name, description } = parseFrontmatter(content)
        const contentHash = 'sha256:' + createHash('sha256').update(content).digest('hex')

        const entry_data: IndexEntry = {
          name: name || entry.name,
          description: description || '',
          tags: [],
          group: '',
          type: 'skill',
          path: `skills/${name || entry.name}/SKILL.md`,
          version: '0.1.0',
          contentHash,
          origin: {
            adapter: 'vercel-skills',
            url: `https://github.com/${source}`,
            originalPath: `skills/${entry.name}/SKILL.md`,
            syncedAt: new Date().toISOString(),
            updatable: true,
          },
        }

        // 收集文件
        const files = await this._collectFiles(skillDir, `skills/${name || entry.name}`)

        return {
          type: 'local',
          entry: entry_data,
          files,
        }
      }
    }

    throw new Error(`No valid skills found in ${source}`)
  }

  private async _collectFiles(dir: string, prefix: string): Promise<{ path: string; content?: string }[]> {
    const { readdir, readFile, stat } = await import('node:fs/promises')
    const { join: pathJoin } = await import('node:path')
    const result: { path: string; content?: string }[] = []

    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = pathJoin(dir, entry.name)
      const rel = `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        result.push(...await this._collectFiles(full, rel))
      } else {
        const content = await readFile(full, 'utf-8')
        result.push({ path: rel, content })
      }
    }

    return result
  }
}

const adapter = new VercelSkillsAdapter()
registerAdapter(adapter)
export default adapter
