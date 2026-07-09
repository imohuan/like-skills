/**
 * API 路由注册 — RESTful 接口
 *
 * Phase 2 用骨架实现（返回 mock 数据）；Phase 3/4 接入核心服务。
 */
import type { FastifyInstance } from 'fastify'
import {
  readConfig, addRepo, removeRepo, setActiveRepo, getRepos, getActiveRepo,
  getSettings, updateSettings, getToken,
} from '../store/config.js'
import { identify, importItem as importRepoItem } from '../core/importer.js'
import { readIndex, upsertEntry, removeEntry, rebuildIndex, findEntry } from '../core/indexer.js'
import { getPresets as readRepoPresets, createPreset, deletePreset, getPreset } from '../core/presets.js'
import { publish as publishRepo } from '../core/publisher.js'
import { ensureRepo, getRepoStatus, isOwnRepo, repoPath, prepareRepoConnection } from '../core/repo.js'
import { getTargetAdapter, listTargetAdapters } from '../adapters/target/base.js'
import '../adapters/target/claude-code.js'
import '../adapters/target/cursor.js'
import '../adapters/target/codex.js'
import '../adapters/target/workbuddy.js'
import { getAdapter, listAdapters } from '../adapters/source/base.js'
import '../adapters/source/vercel-skills.js'
import '../adapters/source/npm.js'
import '../adapters/source/workbuddy.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'


async function activeRepoId(): Promise<string | null> {
  const repo = await getActiveRepo()
  return repo?.id || null
}

async function repoInfo(repo: Awaited<ReturnType<typeof getRepos>>[number]) {
  const status = await getRepoStatus(repo.id)
  return {
    ...repo,
    localPath: repoPath(repo.id),
    isClean: status.isClean,
    commitCount: status.commitCount,
    branch: status.branch,
    hasRemote: status.hasRemote,
    ahead: status.ahead,
    behind: status.behind,
  }
}

function openFolder(path: string): void {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const child = spawn(command, [path], { detached: true, stdio: 'ignore' })
  child.unref()
}

// ---- repo 路由 ----

function repoRoutes(app: FastifyInstance) {
  app.get('/api/repos', async () => {
    const repos = await Promise.all((await getRepos()).map(repoInfo))
    return { repos }
  })

  // 全平台扫描 + 同名 skill 版本合并
  app.post<{ Body: { scope?: string } }>('/api/platforms/scan-all', async (req, reply) => {
    const { scope = 'global' } = req.body
    const adapters = listTargetAdapters()
    const allResources: Array<{ platform: string; platformLabel: string; resource: any }> = []

    for (const adapter of adapters) {
      try {
        const detected = await adapter.detect()
        if (!detected.installed) continue
        const resources = await adapter.scanResources({ scope: scope as 'global' | 'local' })
        for (const r of resources) {
          allResources.push({ platform: adapter.name, platformLabel: adapter.label, resource: r })
        }
      } catch { /* skip failed platforms */ }
    }

    // 按 (kind, name) 分组
    const kindMap = new Map<string, Map<string, any[]>>()
    for (const item of allResources) {
      const kind = item.resource.kind || 'unknown'
      const name = item.resource.name
      if (!kindMap.has(kind)) kindMap.set(kind, new Map())
      const nameMap = kindMap.get(kind)!
      if (!nameMap.has(name)) nameMap.set(name, [])
      nameMap.get(name)!.push(item)
    }

    // 对 skill/agent/command 做同名版本合并（对比文件内容）
    const mergeableKinds = new Set(['skill', 'agent', 'command'])
    const { readFile } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')

    const mergedByKind: Record<string, any[]> = {}

    for (const [kind, nameMap] of kindMap) {
      const kindResults: any[] = []

      for (const [name, items] of nameMap) {
        if (items.length === 1) {
          kindResults.push(items[0])
          continue
        }

        // 多平台同名 — 需要对比内容
        if (mergeableKinds.has(kind)) {
          const versions: Array<{ platform: string; platformLabel: string; resource: any; contentHash: string }> = []
          for (const item of items) {
            const paths = getTargetAdapter(item.platform)?.paths({ scope: scope as 'global' | 'local' })
            if (!paths) { versions.push({ ...item, contentHash: 'unknown' }); continue }

            let filePath = ''
            if (kind === 'skill') filePath = join(paths.skillDir, name, 'SKILL.md')
            else if (kind === 'agent') filePath = join(paths.skillDir, '..', 'agents', name + '.md')
            else if (kind === 'command') filePath = join(paths.promptsDir || join(paths.skillDir, '..', 'commands'), name + '.md')

            if (!filePath || !existsSync(filePath)) { versions.push({ ...item, contentHash: 'missing' }); continue }
            try {
              const content = await readFile(filePath, 'utf-8')
              const { createHash } = await import('node:crypto')
              const hash = createHash('sha256').update(content).digest('hex')
              versions.push({ ...item, contentHash: hash })
            } catch { versions.push({ ...item, contentHash: 'error' }) }
          }

          // contentHash 去重
          const seenHashes = new Set<string>()
          const uniqueVersions = versions.filter(v => {
            if (v.contentHash === 'missing' || v.contentHash === 'error' || v.contentHash === 'unknown') return true
            if (seenHashes.has(v.contentHash)) return false
            seenHashes.add(v.contentHash)
            return true
          })

          const primary = uniqueVersions[0]
          kindResults.push({
            ...primary,
            resource: {
              ...primary.resource,
              versions: uniqueVersions.map(v => ({
                platform: v.platform,
                platformLabel: v.platformLabel,
                contentHash: v.contentHash,
                description: v.resource.description,
                path: v.resource.path,
              })),
              versionCount: uniqueVersions.length,
              hasMultipleVersions: uniqueVersions.length > 1,
            },
          })
        } else {
          // 不对比内容的 kind（mcp、rule、hook），直接去重保留第一个
          kindResults.push(items[0])
        }
      }

      mergedByKind[kind] = kindResults
    }

    // 统计多版本数量
    let multiVersionCount = 0
    for (const items of Object.values(mergedByKind)) {
      for (const item of items) {
        if (item.resource?.hasMultipleVersions) multiVersionCount++
      }
    }

    const total = Object.values(mergedByKind).reduce((s, items) => s + items.length, 0)
    return {
      scope,
      mergedByKind,
      multiVersionCount,
      total,
    }
  })

  app.get('/api/repos/active', async () => {
    const repo = await getActiveRepo()
    if (!repo) return { error: 'No active repo' }
    return { repo: await repoInfo(repo) }
  })

  app.post<{ Body: { id: string; name: string; url: string } }>('/api/repos', async (req) => {
    const { id, name, url } = req.body
    const repo = { id: id || `repo-${Date.now()}`, name, url, active: false, addedAt: new Date().toISOString() }
    await addRepo(repo)
    await prepareRepoConnection(repo.id, repo.url)
    await rebuildIndex(repo.id)
    return { repo: await repoInfo(repo) }
  })

  app.delete<{ Params: { id: string } }>('/api/repos/:id', async (req) => {
    await removeRepo(req.params.id)
    return { success: true }
  })

  app.post<{ Params: { id: string } }>('/api/repos/:id/switch', async (req) => {
    const repo = await setActiveRepo(req.params.id)
    if (!repo) return { error: 'Repo not found' }
    await prepareRepoConnection(repo.id, repo.url)
    await rebuildIndex(repo.id)
    return { repo: await repoInfo(repo) }
  })

  app.post<{ Params: { id: string } }>('/api/repos/:id/open-folder', async (req, reply) => {
    const repo = (await getRepos()).find(r => r.id === req.params.id)
    if (!repo) return reply.status(404).send({ error: 'Repo not found' })
    openFolder(repoPath(repo.id))
    return { success: true, path: repoPath(repo.id) }
  })

  app.get<{ Params: { id: string } }>('/api/repos/:id/ownership', async (req) => {
    const repo = (await getRepos()).find(r => r.id === req.params.id)
    if (!repo) return { error: 'Repo not found' }
    const own = await isOwnRepo(repo.url, await getToken('github'))
    return { repoId: repo.id, readonly: own === false, own }
  })


}


// ---- content helpers ----

async function readEntryContent(repoId: string, entry: any): Promise<string> {
  const p = join(repoPath(repoId), entry.path)
  try {
    return await readFile(p, 'utf-8')
  } catch {
    return ''
  }
}

async function writeEntryContent(repoId: string, relativePath: string, content: string): Promise<void> {
  const p = join(repoPath(repoId), relativePath)
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, content, 'utf-8')
}

function makeMarkdownContent(name: string, description: string, tags: string[], group: string, body: string): string {
  return '---\nname: ' + name + '\ndescription: ' + description + '\ntags: [' + tags.map(t => "'" + t + "'").join(', ') + ']\ngroup: ' + group + '\n---\n\n' + body + '\n'
}

function computeContentHash(content: string): string {
  return 'sha256:' + createHash('sha256').update(content).digest('hex')
}

function parseTags(raw: string): string[] {
  return raw.split(',').map(t => t.trim()).filter(Boolean)
}

// ---- index 路由 (mock) ----

function indexRoutes(app: FastifyInstance) {
  const mockSkills = [
    { name: 'frontend-design', description: '前端设计规范', tags: ['frontend'], group: 'design-kit', type: 'skill', path: 'skills/frontend-design/SKILL.md', version: '1.2.0', contentHash: 'sha256:abc' },
    { name: 'tdd-workflow', description: 'TDD 工作流', tags: ['testing'], group: '', type: 'skill', path: 'skills/tdd-workflow/SKILL.md', version: '1.0.0', contentHash: 'sha256:def' },
  ]
  const mockPrompts = [
    { name: 'code-review', description: '代码审查', tags: ['review'], group: 'dev-kit', type: 'prompt', path: 'prompts/code-review.md', version: '1.0.0', contentHash: 'sha256:aaa' },
  ]
  const mockMcp = [
    { name: 'github-server', description: 'GitHub MCP', tags: ['github'], group: 'dev-kit', type: 'mcp-config', path: 'mcp/configs/github-server.json', version: '1.0.0', contentHash: 'sha256:bbb' },
  ]

  app.get('/api/index', async () => {
    const repoId = await activeRepoId()
    return repoId ? readIndex(repoId) : { version: 1, updatedAt: new Date().toISOString(), skills: [], prompts: [], mcp: [] }
  })

  app.get('/api/skills', async () => {
    const repoId = await activeRepoId()
    return repoId ? (await readIndex(repoId)).skills : []
  })
  app.get('/api/prompts', async () => {
    const repoId = await activeRepoId()
    return repoId ? (await readIndex(repoId)).prompts : []
  })
  app.get('/api/mcp', async () => {
    const repoId = await activeRepoId()
    return repoId ? (await readIndex(repoId)).mcp : []
  })

  app.post('/api/skills', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { error: 'No active repo' }
    await upsertEntry(repoId, req.body as any)
    return req.body
  })
  app.delete<{ Params: { name: string } }>('/api/skills/:name', async (req) => {
    const repoId = await activeRepoId()
    if (repoId) await removeEntry(repoId, 'skill', req.params.name)
    return { success: true, removed: req.params.name }
  })
  app.patch<{ Params: { name: string }, Body: { enabled: boolean } }>('/api/skills/:name', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { error: 'No active repo' }
    const entry = await findEntry(repoId, 'skill', req.params.name)
    if (!entry) return { error: 'Not found' }
    entry.enabled = req.body.enabled
    await upsertEntry(repoId, entry)
    return { success: true }
  })
  app.delete<{ Params: { name: string } }>('/api/prompts/:name', async (req) => {
    const repoId = await activeRepoId()
    if (repoId) await removeEntry(repoId, 'prompt', req.params.name)
    return { success: true, removed: req.params.name }
  })
  app.patch<{ Params: { name: string }, Body: { enabled: boolean } }>('/api/prompts/:name', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { error: 'No active repo' }
    const entry = await findEntry(repoId, 'prompt', req.params.name)
    if (!entry) return { error: 'Not found' }
    entry.enabled = req.body.enabled
    await upsertEntry(repoId, entry)
    return { success: true }
  })
  app.delete<{ Params: { name: string } }>('/api/mcp/:name', async (req) => {
    const repoId = await activeRepoId()
    if (repoId) await removeEntry(repoId, 'mcp', req.params.name)
    return { success: true, removed: req.params.name }
  })
  app.patch<{ Params: { name: string }, Body: { enabled: boolean } }>('/api/mcp/:name', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { error: 'No active repo' }
    const entry = await findEntry(repoId, 'mcp', req.params.name)
    if (!entry) return { error: 'Not found' }
    entry.enabled = req.body.enabled
    await upsertEntry(repoId, entry)
    return { success: true }
  })
  // 读取内容
  app.get<{ Params: { name: string } }>('/api/skills/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'skill', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const content = await readEntryContent(repoId, entry)
    return { content, entry }
  })
  app.get<{ Params: { name: string } }>('/api/prompts/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'prompt', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const content = await readEntryContent(repoId, entry)
    return { content, entry }
  })
  app.get<{ Params: { name: string } }>('/api/mcp/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'mcp', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const content = await readEntryContent(repoId, entry)
    return { content, entry }
  })

  // 写入内容（编辑）
  app.post<{ Params: { name: string }, Body: { content?: string; name?: string; description?: string; tags?: string; group?: string } }>('/api/skills/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'skill', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const body = req.body.content ?? ''
    const newName = req.body.name || entry.name
    const newDescription = req.body.description ?? entry.description
    const newTags = req.body.tags ? parseTags(req.body.tags) : entry.tags
    const newGroup = req.body.group ?? entry.group
    const newContent = makeMarkdownContent(newName, newDescription, newTags, newGroup, body)
    await writeEntryContent(repoId, entry.path, newContent)
    await upsertEntry(repoId, {
      ...entry,
      name: newName,
      description: newDescription,
      tags: newTags,
      group: newGroup,
      contentHash: computeContentHash(newContent),
    })
    return { success: true }
  })
  app.post<{ Params: { name: string }, Body: { content?: string; name?: string; description?: string; tags?: string; group?: string } }>('/api/prompts/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'prompt', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const body = req.body.content ?? ''
    const newName = req.body.name || entry.name
    const newDescription = req.body.description ?? entry.description
    const newTags = req.body.tags ? parseTags(req.body.tags) : entry.tags
    const newGroup = req.body.group ?? entry.group
    const newContent = makeMarkdownContent(newName, newDescription, newTags, newGroup, body)
    await writeEntryContent(repoId, entry.path, newContent)
    await upsertEntry(repoId, {
      ...entry,
      name: newName,
      description: newDescription,
      tags: newTags,
      group: newGroup,
      contentHash: computeContentHash(newContent),
    })
    return { success: true }
  })
  app.post<{ Params: { name: string }, Body: { content?: string } }>('/api/mcp/:name/content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'mcp', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const content = req.body.content ?? ''
    await writeEntryContent(repoId, entry.path, content)
    await upsertEntry(repoId, {
      ...entry,
      contentHash: computeContentHash(content),
    })
    return { success: true }
  })

    // 技能文件夹文件列表（递归，支持嵌套子目录）
  app.get<{ Params: { name: string } }>('/api/skills/:name/files', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'skill', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const { readdir, stat } = await import('node:fs/promises')
    const { join, relative, basename } = await import('node:path')

    // entry.path is like 'skills/name/SKILL.md', the folder is dirname
    const rootPath = join(repoPath(repoId), entry.path, '..')

    interface FileNode {
      name: string
      path: string
      size: number
      ext: string
      kind: 'file' | 'folder'
      children?: FileNode[]
    }

    async function scanDir(dirPath: string): Promise<FileNode[]> {
      const result: FileNode[] = []
      try {
        const entries = await readdir(dirPath)
        // sort: folders first, then files, alphabetical
        const sorted = entries.sort((a, b) => {
          // hidden files last
          const aHidden = a.startsWith('.')
          const bHidden = b.startsWith('.')
          if (aHidden !== bHidden) return aHidden ? 1 : -1
          return a.localeCompare(b)
        })
        for (const name of sorted) {
          const fp = join(dirPath, name)
          try {
            const st = await stat(fp)
            const relPath = relative(repoPath(repoId), fp).replace(/\\/g, '/')
            if (st.isDirectory()) {
              const children = await scanDir(fp)
              result.push({
                name,
                path: relPath,
                size: 0,
                ext: '',
                kind: 'folder',
                children,
              })
            } else if (st.isFile()) {
              result.push({
                name,
                path: relPath,
                size: st.size,
                ext: name.split('.').pop() || '',
                kind: 'file',
              })
            }
          } catch {}
        }
      } catch {}
      // re-sort: folders first, then files
      result.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
        return a.name.localeCompare(b.name)
      })
      return result
    }

    const files = await scanDir(rootPath)
    return { files, folderPath: rootPath }
  })

  // 技能文件夹下某个文件的内容
  app.get<{ Params: { name: string }, Querystring: { file: string } }>('/api/skills/:name/file-content', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const entry = await findEntry(repoId, 'skill', req.params.name)
    if (!entry) return reply.status(404).send({ error: 'Not found' })
    const fileName = req.query.file
    if (!fileName) return reply.status(400).send({ error: 'file query param required' })
    const { join, relative } = await import('node:path')
    const { readFile, stat } = await import('node:fs/promises')
    const folderPath = join(repoPath(repoId), entry.path, '..')
    
    // 支持两种传法：纯文件名 or 相对路径
    let filePath = join(folderPath, fileName)
    // 如果 fileName 已经是相对于 repo 的完整路径（如 skills/brainstorming/scripts/helper.js），直接用
    if (fileName.includes('/')) {
      filePath = join(repoPath(repoId), fileName)
    }
    
    try {
      const content = await readFile(filePath, 'utf-8')
      const st = await stat(filePath)
      return { content, fileName, size: st.size, path: filePath }
    } catch (e: any) {
      return reply.status(404).send({ error: e?.message || 'File not found' })
    }
  })

  // 新建
  app.post<{ Body: { name: string; description?: string; tags?: string; group?: string; content?: string } }>('/api/skills/create', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const { name, description = '', tags = '', group = '', content = '' } = req.body
    if (!name) return reply.status(400).send({ error: 'name is required' })
    const relativePath = 'skills/' + name + '/SKILL.md'
    const newContent = makeMarkdownContent(name, description, parseTags(tags), group, content)
    await writeEntryContent(repoId, relativePath, newContent)
    const entry = {
      name, description, tags: parseTags(tags), group, type: 'skill' as const, path: relativePath, version: '0.1.0', contentHash: computeContentHash(newContent),
    }
    await upsertEntry(repoId, entry)
    return { entry }
  })
  app.post<{ Body: { name: string; description?: string; tags?: string; group?: string; content?: string } }>('/api/prompts/create', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const { name, description = '', tags = '', group = '', content = '' } = req.body
    if (!name) return reply.status(400).send({ error: 'name is required' })
    const relativePath = 'prompts/' + name + '.md'
    const newContent = makeMarkdownContent(name, description, parseTags(tags), group, content)
    await writeEntryContent(repoId, relativePath, newContent)
    const entry = {
      name, description, tags: parseTags(tags), group, type: 'prompt' as const, path: relativePath, version: '0.1.0', contentHash: computeContentHash(newContent),
    }
    await upsertEntry(repoId, entry)
    return { entry }
  })
  app.post<{ Body: { name: string; description?: string; content?: string } }>('/api/mcp/create', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const { name, description = '', content = '{}' } = req.body
    if (!name) return reply.status(400).send({ error: 'name is required' })
    const relativePath = 'mcp/configs/' + name + '.json'
    let parsed: any
    try {
      parsed = JSON.parse(content)
    } catch (e) {
      return reply.status(400).send({ error: 'Invalid JSON: ' + (e as Error).message })
    }
    if (description) parsed.description = description
    const finalContent = JSON.stringify(parsed, null, 2) + '\\n'
    await writeEntryContent(repoId, relativePath, finalContent)
    const entry = {
      name, description: description || parsed.description || '', tags: [] as string[], group: '', type: 'mcp-config' as const, path: relativePath, version: '0.1.0', contentHash: computeContentHash(finalContent),
    }
    await upsertEntry(repoId, entry)
    return { entry }
  })
}
// ---- import 路由 ----

function importRoutes(app: FastifyInstance) {
  app.post<{ Body: { sourcePath?: string } }>('/api/import', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    if (!req.body.sourcePath) return reply.status(400).send({ error: 'sourcePath is required' })

    const identified = await identify(req.body.sourcePath)
    if (!identified) return reply.status(400).send({ error: '无法识别导入内容类型' })

    const result = await importRepoItem(repoId, identified)
    await upsertEntry(repoId, result.entry)
    return result
  })
}
// ---- sources 路由 ----

function sourcesRoutes(app: FastifyInstance) {
  const mockSources = [
    { id: 'vercel-agent-skills', name: 'Vercel Agent Skills', type: 'skill', adapter: 'vercel-skills', url: 'https://github.com/vercel-labs/agent-skills', installCmd: 'npx skills add vercel-labs/agent-skills', tags: ['official'], addedAt: '2026-07-07T10:00:00+08:00' },
  ]

  app.get('/api/sources', async () => mockSources)
  app.post('/api/sources', async (req) => {
    console.log('[like-skills] POST /api/sources', req.body)
    return req.body
  })
  app.delete<{ Params: { id: string } }>('/api/sources/:id', async (req) => {
    return { success: true, removed: req.params.id }
  })
}

// ---- presets 路由 ----

function presetsRoutes(app: FastifyInstance) {
  const mockPresets = [{
    id: 'frontend-kit', name: '前端开发套件', description: '前端项目常用技能+MCP+提示词', tags: ['frontend'], repoId: 'main',
    items: [
      { type: 'skill', name: 'frontend-design', version: '1.2.0', contentHash: 'sha256:abc' },
      { type: 'mcp', name: 'github-server', version: '1.0.0', contentHash: 'sha256:bbb' },
      { type: 'prompt', name: 'code-review', version: '1.0.0', contentHash: 'sha256:aaa', targetForm: 'commands' },
    ],
    source: 'manual', platform: '', scope: '', createdAt: '2026-07-07T17:00:00+08:00', updatedAt: '2026-07-07T17:00:00+08:00',
  }]

  app.get('/api/presets', async () => {
    const repoId = await activeRepoId()
    return repoId ? readRepoPresets(repoId) : []
  })
  app.post('/api/presets', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { error: 'No active repo' }
    return createPreset(repoId, req.body as any)
  })
  app.delete<{ Params: { id: string } }>('/api/presets/:id', async (req) => {
    const repoId = await activeRepoId()
    if (repoId) await deletePreset(repoId, req.params.id)
    return { success: true, removed: req.params.id }
  })
}

// ---- platforms 路由 ----

function platformsRoutes(app: FastifyInstance) {
  const mockPlatforms = [
    { name: 'claude-code', label: 'Claude Code', installed: true, path: '~/.claude', supportedPromptForms: ['commands', 'agent', 'skill'], defaultPromptForm: 'commands' },
    { name: 'cursor', label: 'Cursor', installed: true, path: '~/.cursor', supportedPromptForms: ['rules'], defaultPromptForm: 'rules' },
    { name: 'codex', label: 'Codex', installed: false, path: '', supportedPromptForms: ['agents-md'], defaultPromptForm: 'agents-md' },
    { name: 'workbuddy', label: 'WorkBuddy', installed: true, path: '~/.workbuddy', supportedPromptForms: ['skill'], defaultPromptForm: 'skill' },
  ]

  app.get('/api/platforms', async () => {
    const detected = await Promise.all(listTargetAdapters().map(async adapter => {
      const info = await adapter.detect()
      return {
        name: adapter.name,
        label: adapter.label,
        installed: info.installed,
        path: info.path || '',
        supportedPromptForms: adapter.supportedPromptForms(),
        defaultPromptForm: adapter.defaultPromptForm(),
      }
    }))
    return detected
  })

  app.post('/api/platforms/detect', async () => {
    const detected = await Promise.all(listTargetAdapters().map(async adapter => {
      const info = await adapter.detect()
      return {
        name: adapter.name,
        label: adapter.label,
        installed: info.installed,
        path: info.path || '',
        supportedPromptForms: adapter.supportedPromptForms(),
        defaultPromptForm: adapter.defaultPromptForm(),
      }
    }))
    return detected
  })

  // 平台资源扫描
  app.post<{ Body: { platform: string; scope?: string; projectDir?: string } }>('/api/platforms/scan', async (req, reply) => {
    const { platform, scope = 'global', projectDir } = req.body
    const adapter = getTargetAdapter(platform)
    if (!adapter) return reply.status(404).send({ error: `Platform "${platform}" not found` })
    try {
      const resources = await adapter.scanResources({ scope: scope as 'global' | 'local', projectDir })
      return { platform, scope, resources }
    } catch (e: any) {
      return reply.status(500).send({ error: e?.message || 'Scan failed' })
    }
  })

  // install / export
  app.post<{ Body: { presetId: string; platforms: string[]; scope: 'global' | 'local'; projectDir?: string; backup?: boolean } }>('/api/install', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return []

    const preset = await getPreset(repoId, req.body.presetId)
    if (!preset) return []

    const index = await readIndex(repoId)
    const entries = new Map<string, any>()
    for (const entry of [...index.skills, ...index.prompts, ...index.mcp]) {
      entries.set(`${entry.type}:${entry.name}`, entry)
      if (entry.type === 'mcp-config' || entry.type === 'mcp-code') entries.set(`mcp:${entry.name}`, entry)
    }

    const reports = []
    for (const platform of req.body.platforms) {
      const adapter = getTargetAdapter(platform)
      if (!adapter) {
        reports.push({ platform, results: [{ item: { type: 'platform', name: platform }, status: 'failed', message: '平台适配器不存在' }] })
        continue
      }
      reports.push(await adapter.installPreset(preset, entries, {
        scope: req.body.scope,
        projectDir: req.body.projectDir,
        backup: req.body.backup ?? true,
      }))
    }
    return reports
  })

  app.post<{ Body: { platform: string; scope: 'global' | 'local'; projectDir?: string } }>('/api/export', async (req) => {
    const repoId = await activeRepoId()
    const adapter = getTargetAdapter(req.body.platform)
    if (!repoId || !adapter) return { error: 'No active repo or platform adapter' }
    const result = await adapter.exportPreset({ scope: req.body.scope, projectDir: req.body.projectDir })
    result.preset.repoId = repoId
    await createPreset(repoId, result.preset)
    return result
  })

  // 从扫描结果导入资源到当前项目
  app.post<{ Body: { items: Array<{ platform: string; kind: string; name: string; path: string; extra?: any }> } }>('/api/platforms/import', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })
    const { items } = req.body
    if (!items?.length) return reply.status(400).send({ error: 'No items to import' })

    const { readFile } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')
    const results: any[] = []
    let imported = 0, skipped = 0

    for (const item of items) {
      try {
        if (!existsSync(item.path)) { skipped++; results.push({ ...item, status: 'skipped', reason: 'file not found' }); continue }
        const fileName = item.path.split(/[\\/]/).pop() || item.name

        if (item.kind === 'skill') {
          // 复制 skill 目录到 repo
          const { statSync: stSync } = await import('node:fs')
          let srcDir = item.path
          // path 可能是 SKILL.md 文件路径或目录路径
          try {
            if (stSync(item.path).isDirectory()) {
              srcDir = item.path
            } else {
              srcDir = dirname(item.path)
            }
          } catch { srcDir = item.path }
          const targetDir = join(repoPath(repoId), 'skills', item.name)
          await mkdir(targetDir, { recursive: true })
          // 复制 skill 目录下所有文件
          const { readdir: rd, copyFile } = await import('node:fs/promises')
          if (existsSync(srcDir) && stSync(srcDir).isDirectory()) {
            const files = await rd(srcDir)
            for (const f of files) {
              const src = join(srcDir, f)
              if (stSync(src).isFile()) {
                await copyFile(src, join(targetDir, f))
              }
            }
          } else {
            // 单个文件
            const content2 = await readFile(item.path, 'utf-8')
            const fileName = item.path.split(/[\\/]/).pop() || 'SKILL.md'
            await writeFile(join(targetDir, fileName), content2, 'utf-8')
          }
          // 读 SKILL.md 取 content hash
          let skillContent = ''
          try { skillContent = await readFile(join(targetDir, 'SKILL.md'), 'utf-8') } catch { try { skillContent = await readFile(join(targetDir, 'skill.md'), 'utf-8') } catch {} }
          await upsertEntry(repoId, {
            name: item.name, description: '', tags: [], group: '', type: 'skill' as const,
            path: 'skills/' + item.name + '/SKILL.md', version: '0.1.0', contentHash: computeContentHash(skillContent),
          })
        } else if (item.kind === 'command' || item.kind === 'agent') {
          const content = await readFile(item.path, 'utf-8')
          const targetDir = join(repoPath(repoId), item.kind === 'agent' ? 'agents' : 'prompts')
          await mkdir(targetDir, { recursive: true })
          const targetPath = join(targetDir, item.name + '.md')
          await writeFile(targetPath, content, 'utf-8')
          await upsertEntry(repoId, {
            name: item.name, description: '', tags: [], group: '', type: 'prompt' as const,
            path: (item.kind === 'agent' ? 'agents/' : 'prompts/') + item.name + '.md', version: '0.1.0', contentHash: computeContentHash(content),
          })
        } else if (item.kind === 'mcp') {
          const targetDir = join(repoPath(repoId), 'mcp', 'configs')
          await mkdir(targetDir, { recursive: true })
          const targetPath = join(targetDir, item.name + '.json')
          // 如果有 extra 数据（单个 MCP server 配置），直接用它；否则读文件提取
          let mcpContent: string
          if (item.extra && typeof item.extra === 'object') {
            mcpContent = JSON.stringify(item.extra, null, 2) + '\n'
          } else {
            const raw = await readFile(item.path, 'utf-8')
            // 尝试从完整配置文件中提取单个 server
            try {
              const parsed = JSON.parse(raw)
              if (parsed.mcpServers?.[item.name]) {
                mcpContent = JSON.stringify(parsed.mcpServers[item.name], null, 2) + '\n'
              } else {
                mcpContent = raw
              }
            } catch {
              mcpContent = raw
            }
          }
          await writeFile(targetPath, mcpContent, 'utf-8')
          await upsertEntry(repoId, {
            name: item.name, description: '', tags: [], group: '', type: 'mcp-config' as const,
            path: 'mcp/configs/' + item.name + '.json', version: '0.1.0', contentHash: computeContentHash(mcpContent),
          })
        } else {
          // hook, rule 等其他类型，放到对应目录
          const content = await readFile(item.path, 'utf-8')
          const targetDir = join(repoPath(repoId), item.kind + 's')
          await mkdir(targetDir, { recursive: true })
          const targetPath = join(targetDir, item.name + (fileName.includes('.') ? '' : '.md'))
          await writeFile(targetPath, content, 'utf-8')
          await upsertEntry(repoId, {
            name: item.name, description: '', tags: [], group: '', type: 'prompt' as const,
            path: item.kind + 's/' + item.name + (fileName.includes('.') ? '' : '.md'), version: '0.1.0', contentHash: computeContentHash(content),
          })
        }
        imported++
        results.push({ ...item, status: 'imported' })
      } catch (e: any) {
        skipped++
        results.push({ ...item, status: 'failed', reason: e.message })
      }
    }

    return { imported, skipped, results }
  })

  // 读取扫描到的文件内容
  app.post<{ Body: { path: string; kind: string } }>('/api/platforms/file-content', async (req, reply) => {
    console.log('[file-content] GOT REQUEST:', req.body)
    const { path, kind } = req.body
    if (!path) return reply.status(400).send({ error: 'path is required' })
    const { readFile, readdir, stat } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')
    try {
      if (!existsSync(path)) return reply.status(404).send({ error: 'File not found: ' + path })

      if (kind === 'skill') {
        // 读取 SKILL.md 内容：path 可能是目录或文件
        const { statSync } = await import('node:fs')
        let mdPath = path
        try {
          if (statSync(path).isDirectory()) {
            if (existsSync(join(path, 'SKILL.md'))) mdPath = join(path, 'SKILL.md')
            else if (existsSync(join(path, 'skill.md'))) mdPath = join(path, 'skill.md')
            else return reply.status(404).send({ error: 'SKILL.md not found in: ' + path })
          }
        } catch { /* path not found, try as file */ }
        if (!existsSync(mdPath)) return reply.status(404).send({ error: 'File not found: ' + mdPath })
        const content = await readFile(mdPath, 'utf-8')
        return { content, path: mdPath, kind }
      }

      if (kind === 'mcp') {
        const content = await readFile(path, 'utf-8')
        let parsed = null
        try { parsed = JSON.parse(content) } catch {}
        return { content, path, kind, parsed }
      }

      
      // hook, agent, command, rule — 直接读文件
      const content = await readFile(path, 'utf-8')
      return { content, path, kind }
    } catch (e: any) {
      return reply.status(500).send({ error: e?.message || 'Read failed' })
    }
  })
  // 检测 MCP server 的工具列表
  app.post<{ Body: { path: string; name: string } }>('/api/platforms/mcp-tools', async (req, reply) => {
    const { path, name } = req.body
    if (!path || !name) return reply.status(400).send({ error: 'path and name are required' })
    const { existsSync } = await import('node:fs')
    const { readFile } = await import('node:fs/promises')
    const { spawn } = await import('node:child_process')
    try {
      let serverConfig: any = null
      if (!existsSync(path)) return reply.status(404).send({ error: 'Config not found: ' + path })
      const raw = await readFile(path, 'utf-8')
      try {
        const parsed = JSON.parse(raw)
        serverConfig = parsed.mcpServers?.[name] || parsed
      } catch {
        try {
          const TOML = await import('smol-toml')
          const parsed = TOML.parse(raw) as any
          serverConfig = parsed.mcp_servers?.[name] || parsed
        } catch { /* ignore */ }
      }
      if (!serverConfig) return reply.status(404).send({ error: 'MCP server config not found for: ' + name })
      const command: string = serverConfig.command || serverConfig.cmd
      let rawArgs: any = serverConfig.args || []
      let args: string[] = []
      if (Array.isArray(rawArgs)) { args = rawArgs.map(String) }
      else if (typeof rawArgs === 'string') {
        if (process.platform === 'win32' && command === 'cmd') { args = ['/c', rawArgs] }
        else { args = rawArgs.split(/\s+/).filter(Boolean) }
      }
      if (!command) return reply.status(400).send({ error: 'No command in MCP config' })
      const env = { ...process.env }
      if (serverConfig.env && typeof serverConfig.env === 'object') { Object.assign(env, serverConfig.env) }
      const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env, shell: process.platform === 'win32' })
      let buffer = ''
      const pending = new Map<number, { resolve: Function; reject: Function }>()
      let requestId = 0
      child.stdout!.on('data', (chunk: Buffer) => { buffer += chunk.toString(); const lines = buffer.split('\n'); buffer = lines.pop() || ''; for (const line of lines) { if (!line.trim()) continue; try { const msg = JSON.parse(line); if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)!.resolve(msg); pending.delete(msg.id) } } catch { /* skip */ } } })
      child.stderr!.on('data', () => {})
      function sendRpc(method: string, params?: any): Promise<any> {
        return new Promise((resolve, reject) => {
          const id = ++requestId; const msg = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'; pending.set(id, { resolve, reject }); child.stdin!.write(msg)
          setTimeout(() => { if (pending.has(id)) { pending.get(id)!.reject(new Error('Timeout')); pending.delete(id) } }, 15000)
        })
      }
      const initResult = await sendRpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'like-skills', version: '0.1.0' } })
      child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      const toolsResult = await sendRpc('tools/list')
      child.kill()
      const tools = toolsResult?.result?.tools || []
      return { name, command, args: Array.isArray(serverConfig.args) ? serverConfig.args.join(' ') : serverConfig.args, toolCount: tools.length, tools: tools.map((t: any) => ({ name: t.name, description: t.description || '', inputSchema: t.inputSchema || {} })) }
  // 执行 MCP 工具
  app.post<{ Body: { path: string; name: string; toolName: string; args: Record<string, unknown> } }>('/api/platforms/mcp-call', async (req, reply) => {
    const { path, name, toolName, args } = req.body
    if (!path || !name || !toolName) return reply.status(400).send({ error: 'path, name, toolName are required' })
    const { existsSync } = await import('node:fs')
    const { readFile } = await import('node:fs/promises')
    const { spawn } = await import('node:child_process')
    try {
      let serverConfig: any = null
      if (!existsSync(path)) return reply.status(404).send({ error: 'Config not found: ' + path })
      const raw = await readFile(path, 'utf-8')
      try { const parsed = JSON.parse(raw); serverConfig = parsed.mcpServers?.[name] || parsed }
      catch { try { const TOML = await import('smol-toml'); const parsed = TOML.parse(raw) as any; serverConfig = parsed.mcp_servers?.[name] || parsed } catch {} }
      if (!serverConfig) return reply.status(404).send({ error: 'MCP server config not found for: ' + name })
      const command: string = serverConfig.command || serverConfig.cmd
      let rawArgs: any = serverConfig.args || []
      let cmdArgs: string[] = []
      if (Array.isArray(rawArgs)) { cmdArgs = rawArgs.map(String) }
      else if (typeof rawArgs === 'string') {
        if (process.platform === 'win32' && command === 'cmd') { cmdArgs = ['/c', rawArgs] }
        else { cmdArgs = rawArgs.split(/\s+/).filter(Boolean) }
      }
      if (!command) return reply.status(400).send({ error: 'No command in MCP config' })
      const env = { ...process.env }
      if (serverConfig.env && typeof serverConfig.env === 'object') { Object.assign(env, serverConfig.env) }
      const child = spawn(command, cmdArgs, { stdio: ['pipe', 'pipe', 'pipe'], env, shell: process.platform === 'win32' })
      let buffer = ''
      const pending = new Map<number, { resolve: Function; reject: Function }>()
      let requestId = 0
      child.stdout!.on('data', (chunk: Buffer) => { buffer += chunk.toString(); const lines = buffer.split('\n'); buffer = lines.pop() || ''; for (const line of lines) { if (!line.trim()) continue; try { const msg = JSON.parse(line); if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)!.resolve(msg); pending.delete(msg.id) } } catch {} } })
      child.stderr!.on('data', () => {})
      function sendRpc(method: string, params?: any): Promise<any> {
        return new Promise((resolve, reject) => {
          const id = ++requestId; const msg = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'; pending.set(id, { resolve, reject }); child.stdin!.write(msg)
          setTimeout(() => { if (pending.has(id)) { pending.get(id)!.reject(new Error('Timeout')); pending.delete(id) } }, 30000)
        })
      }
      await sendRpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'like-skills', version: '0.1.0' } })
      child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      const callResult = await sendRpc('tools/call', { name: toolName, arguments: args || {} })
      child.kill()
      return { toolName, result: callResult?.result || callResult }
    } catch (e: any) { return reply.status(500).send({ error: e?.message || 'MCP tool call failed' }) }
  })
    } catch (e: any) { return reply.status(500).send({ error: e?.message || 'MCP tools detection failed' }) }
  })
  // 执行 MCP 工具
  app.post<{ Body: { path: string; name: string; toolName: string; args: Record<string, unknown> } }>('/api/platforms/mcp-call', async (req, reply) => {
    const { path, name, toolName, args } = req.body
    if (!path || !name || !toolName) return reply.status(400).send({ error: 'path, name, toolName are required' })
    const { existsSync } = await import('node:fs')
    const { readFile } = await import('node:fs/promises')
    const { spawn } = await import('node:child_process')
    try {
      let serverConfig: any = null
      if (!existsSync(path)) return reply.status(404).send({ error: 'Config not found: ' + path })
      const raw = await readFile(path, 'utf-8')
      try { const parsed = JSON.parse(raw); serverConfig = parsed.mcpServers?.[name] || parsed }
      catch { try { const TOML = await import('smol-toml'); const parsed = TOML.parse(raw) as any; serverConfig = parsed.mcp_servers?.[name] || parsed } catch {} }
      if (!serverConfig) return reply.status(404).send({ error: 'MCP server config not found for: ' + name })
      const command: string = serverConfig.command || serverConfig.cmd
      let rawArgs: any = serverConfig.args || []
      let cmdArgs: string[] = []
      if (Array.isArray(rawArgs)) { cmdArgs = rawArgs.map(String) }
      else if (typeof rawArgs === 'string') {
        if (process.platform === 'win32' && command === 'cmd') { cmdArgs = ['/c', rawArgs] }
        else { cmdArgs = rawArgs.split(/\s+/).filter(Boolean) }
      }
      if (!command) return reply.status(400).send({ error: 'No command in MCP config' })
      const env = { ...process.env }
      if (serverConfig.env && typeof serverConfig.env === 'object') { Object.assign(env, serverConfig.env) }
      const child = spawn(command, cmdArgs, { stdio: ['pipe', 'pipe', 'pipe'], env, shell: process.platform === 'win32' })
      let buffer = ''
      const pending = new Map<number, { resolve: Function; reject: Function }>()
      let requestId = 0
      child.stdout!.on('data', (chunk: Buffer) => { buffer += chunk.toString(); const lines = buffer.split('\n'); buffer = lines.pop() || ''; for (const line of lines) { if (!line.trim()) continue; try { const msg = JSON.parse(line); if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)!.resolve(msg); pending.delete(msg.id) } } catch {} } })
      child.stderr!.on('data', () => {})
      function sendRpc(method: string, params?: any): Promise<any> {
        return new Promise((resolve, reject) => {
          const id = ++requestId; const msg = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'; pending.set(id, { resolve, reject }); child.stdin!.write(msg)
          setTimeout(() => { if (pending.has(id)) { pending.get(id)!.reject(new Error('Timeout')); pending.delete(id) } }, 30000)
        })
      }
      await sendRpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'like-skills', version: '0.1.0' } })
      child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      const callResult = await sendRpc('tools/call', { name: toolName, arguments: args || {} })
      child.kill()
      return { toolName, result: callResult?.result || callResult }
    } catch (e: any) { return reply.status(500).send({ error: e?.message || 'MCP tool call failed' }) }
  })
}

// ---- 市场/搜索路由 ----

function marketRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { q: string; adapter?: string } }>('/api/market/search', async (req) => {
    const query = req.query.q || ''
    const adapters = req.query.adapter ? [getAdapter(req.query.adapter)].filter(Boolean) : listAdapters()
    const results = []
    for (const adapter of adapters) {
      results.push(...await adapter!.search(query, { limit: 20 }))
    }
    return results
  })

  app.get<{ Querystring: { adapter: string; source: string; name: string } }>('/api/market/detail', async (req, reply) => {
    const adapterName = req.query.adapter
    const source = req.query.source
    const name = req.query.name
    if (!adapterName || !source || !name) return reply.status(400).send({ error: "adapter, source, name are required" })
    const adapter = getAdapter(adapterName)
    if (!adapter) return reply.status(404).send({ error: "Adapter not found: " + adapterName })
    if (typeof adapter.getDetail !== "function") return reply.status(404).send({ error: "Detail not supported for " + adapterName })
    return adapter.getDetail(source, name)
  })

  app.post<{ Body: { adapter?: string; id?: string; source?: string; name?: string } }>('/api/market/install', async (req, reply) => {
    const repoId = await activeRepoId()
    if (!repoId) return reply.status(400).send({ error: 'No active repo' })

    const source = req.body.source || ''
    const sourceParts = source.match(/^([^:]+):(.+)$/)
    const adapterName = req.body.adapter || sourceParts?.[1] || source
    const id = req.body.id || sourceParts?.[2] || req.body.name
    if (!adapterName || !id) return reply.status(400).send({ error: 'adapter and id are required' })

    const adapter = getAdapter(adapterName)
    if (!adapter) return reply.status(404).send({ error: `Source adapter not found: ${adapterName}` })

    const result = await adapter.install(id, { mode: 'local' })
    if (result.type === 'remote') return result.source

    const dir = repoPath(repoId)
    for (const file of result.files) {
      const target = join(dir, file.path)
      await mkdir(join(target, '..'), { recursive: true })
      if (file.content !== undefined) await writeFile(target, file.content, 'utf-8')
    }
    await upsertEntry(repoId, result.entry)
    return result.entry
  })
}

// ---- settings 路由 ----

function settingsRoutes(app: FastifyInstance) {
  app.get('/api/settings', async () => {
    return await getSettings()
  })

  app.post<{ Body: { defaultScope?: 'global' | 'local'; autoBackup?: boolean } }>('/api/settings', async (req) => {
    await updateSettings(req.body)
    return await getSettings()
  })
}

// ---- git status ----

function gitRoutes(app: FastifyInstance) {
  app.get('/api/git/status', async () => {
    const repoId = await activeRepoId()
    if (!repoId) return { isClean: true, commitCount: 0, branch: '', hasRemote: false, ahead: 0, behind: 0 }
    const status = await getRepoStatus(repoId)
    return {
      isClean: status.isClean,
      commitCount: status.commitCount,
      branch: status.branch,
      hasRemote: status.hasRemote,
      ahead: status.ahead,
      behind: status.behind,
    }
  })

  
  // 打开指定路径的文件夹
  app.post<{ Body: { path: string } }>('/api/open-folder', async (req, reply) => {
    const { path } = req.body
    if (!path) return reply.status(400).send({ error: 'path is required' })
    const { existsSync } = await import('node:fs')
    if (!existsSync(path)) return reply.status(404).send({ error: 'Path not found: ' + path })
    openFolder(path)
    return { success: true, path }
  })
app.post<{ Body: { message: string } }>('/api/publish', async (req) => {
    const repoId = await activeRepoId()
    if (!repoId) return { success: false, merged: [], message: 'No active repo' }
    return publishRepo(repoId, req.body.message)
  })
}

// ---- 注册所有路由 ----

export function registerRoutes(app: FastifyInstance) {
  repoRoutes(app)
  indexRoutes(app)
  importRoutes(app)
  sourcesRoutes(app)
  presetsRoutes(app)
  platformsRoutes(app)
  marketRoutes(app)
  settingsRoutes(app)
  gitRoutes(app)
}
