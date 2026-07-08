/**
 * ClaudeCodeAdapter — Claude Code 目标平台
 *
 * Paths:
 * - Skills: ~/.claude/skills/ (global), <project>/.claude/skills/ (local)
 * - MCP: ~/.claude.json (global), <project>/.mcp.json (local)
 * - Prompts: commands (.claude/commands/<name>.md) / agent (.claude/agents/) / skill
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, cp, writeFile, readFile } from 'node:fs/promises'
import type { TargetAdapter, InstallReport, InstallResultItem, PlatformResource } from './base.js'
import { registerTargetAdapter, rollback, installSkillTo, readJsonFile, writeJsonFile, mergeMcpConfig, withFileBackup } from './base.js'
import type { Preset, PresetItem } from '../../core/presets.js'
import { backupPlatformConfig, scanSkillBackupItems } from '../../core/presets.js'
import type { IndexEntry } from '../../core/indexer.js'
import { repoPath } from '../../core/repo.js'

const CLAUDE_DIR = join(homedir(), '.claude')
const CLAUDE_MCP = join(homedir(), '.claude.json')

class ClaudeCodeAdapter implements TargetAdapter {
  name = 'claude-code'
  label = 'Claude Code'

  async detect(): Promise<{ installed: boolean; path?: string }> {
    const dir = process.env.CLAUDE_CONFIG_DIR || CLAUDE_DIR
    return {
      installed: existsSync(dir),
      path: dir,
    }
  }

  paths(opts: { scope: 'global' | 'local'; projectDir?: string }): { skillDir: string; mcpConfigPath: string; promptsDir?: string } {
    if (opts.scope === 'local' && opts.projectDir) {
      return {
        skillDir: join(opts.projectDir, '.claude', 'skills'),
        mcpConfigPath: join(opts.projectDir, '.mcp.json'),
        promptsDir: join(opts.projectDir, '.claude', 'commands'),
      }
    }
    return {
      skillDir: join(CLAUDE_DIR, 'skills'),
      mcpConfigPath: CLAUDE_MCP,
      promptsDir: join(CLAUDE_DIR, 'commands'),
    }
  }

  supportedPromptForms(): string[] { return ['commands', 'agent', 'skill'] }
  defaultPromptForm(): string { return 'commands' }

  async scanResources(opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
    const resources: PlatformResource[] = []
    const paths = this.paths(opts)
    const { readdir, readFile } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')

    // 1. 扫描 skills/
    if (existsSync(paths.skillDir)) {
      const entries = await readdir(paths.skillDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const skillMd = join(paths.skillDir, entry.name, 'SKILL.md')
        const exists = existsSync(skillMd)
        let description = ''
        if (exists) {
          try {
            const content = await readFile(skillMd, 'utf-8')
            const fm = this._parseFrontmatter(content)
            description = fm.description || ''
          } catch { /* ignore */ }
        }
        resources.push({
          kind: 'skill',
          name: entry.name,
          description,
          path: `.claude/skills/${entry.name}/`,
          exists,
        })
      }
    }

    // 2. 扫描 commands/
    if (paths.promptsDir && existsSync(paths.promptsDir)) {
      const entries = await readdir(paths.promptsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const cmdPath = join(paths.promptsDir, entry.name)
        let description = ''
        try {
          const content = await readFile(cmdPath, 'utf-8')
          const fm = this._parseFrontmatter(content)
          description = fm.description || ''
        } catch { /* ignore */ }
        resources.push({
          kind: 'command',
          name: entry.name.replace('.md', ''),
          description,
          path: `.claude/commands/${entry.name}`,
          exists: true,
        })
      }
    }

    // 3. 扫描 agents/
    const agentsDir = join(paths.skillDir, '..', 'agents')
    if (existsSync(agentsDir)) {
      const entries = await readdir(agentsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const agentPath = join(agentsDir, entry.name)
        let description = ''
        try {
          const content = await readFile(agentPath, 'utf-8')
          const fm = this._parseFrontmatter(content)
          description = fm.description || ''
        } catch { /* ignore */ }
        resources.push({
          kind: 'agent',
          name: entry.name.replace('.md', ''),
          description,
          path: `.claude/agents/${entry.name}`,
          exists: true,
        })
      }
    }

    // 4. 扫描 MCP 配置
    const mcpConfig = await readJsonFile(paths.mcpConfigPath)
    if (mcpConfig?.mcpServers && typeof mcpConfig.mcpServers === 'object') {
      for (const [name, config] of Object.entries(mcpConfig.mcpServers as Record<string, unknown>)) {
        resources.push({
          kind: 'mcp',
          name,
          description: (config as any)?.description || `MCP Server: ${name}`,
          path: paths.mcpConfigPath.includes('claude.json') ? '~/.claude.json' : '.mcp.json',
          exists: true,
        })
      }
    }

    return resources
  }

  /** 简单的 frontmatter 解析 */
  private _parseFrontmatter(content: string): { description?: string } {
    if (!content.startsWith('---')) return {}
    const end = content.indexOf('---', 3)
    if (end === -1) return {}
    const fm = content.slice(3, end)
    const lines = fm.split('\n')
    let description = ''
    let inDesc = false
    let descBuffer = ''
    for (const line of lines) {
      if (inDesc) {
        if (line.trim() === '' || (!line.startsWith('  ') && line.includes(':'))) {
          // end of multi-line description
          description = descBuffer.trim()
          inDesc = false
          descBuffer = ''
          // fall through to check if this line starts a new key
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
    return { description }
  }

  async installPreset(
    preset: Preset,
    entries: Map<string, IndexEntry>,
    opts: { scope: 'global' | 'local'; projectDir?: string; backup: boolean },
  ): Promise<InstallReport> {
    const paths = this.paths(opts)
    const report: InstallReport = { platform: this.name, results: [] }
    const written: string[] = []

    try {
      if (opts.backup) {
        const backupPresetId = `backup-${this.name}-${Date.now()}`
        await backupPlatformConfig(backupPresetId, paths.skillDir, paths.mcpConfigPath, paths.promptsDir)
        report.backupPresetId = backupPresetId
      }

      const configFilesToProtect = [paths.mcpConfigPath]
      await withFileBackup(configFilesToProtect, async () => {
        for (const item of preset.items) {
          const entry = entries.get(`${item.type}:${item.name}`)
          if (!entry) {
            report.results.push({ item: { type: item.type, name: item.name }, status: 'skipped', message: '条目不存在' })
            continue
          }

          try {
            if (item.type === 'skill') {
              // TODO: 优先尝试 npx skills add，降级 self-install
              const sourceDir = join(repoPath(preset.repoId), 'skills', item.name)
              const targetDir = join(paths.skillDir, item.name)
              const w = await installSkillTo(sourceDir, targetDir)
              written.push(...w)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: `已安装到 ${targetDir}` })
            } else if (item.type === 'mcp') {
              const mcpConfig = await this._installMcp(paths.mcpConfigPath, entry, preset.repoId)
              written.push(paths.mcpConfigPath)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: mcpConfig || '已合并 MCP 配置' })
            } else if (item.type === 'prompt') {
              const targetForm = item.targetForm || this.defaultPromptForm()
              const msg = await this._installPrompt(targetForm, paths, entry, preset.repoId)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'converted', message: msg })
            }
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            report.results.push({ item: { type: item.type, name: item.name }, status: 'failed', message: msg })
            await rollback(written)
          }
        }
      })
    } catch {
      await rollback(written)
    }

    return report
  }

  async exportPreset(opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<{ preset: Preset; backupDir: string }> {
    const paths = this.paths(opts)
    const id = `export-${this.name}-${Date.now()}`
    const backupDir = await backupPlatformConfig(id, paths.skillDir, paths.mcpConfigPath, paths.promptsDir)
    const items = await scanSkillBackupItems(paths.skillDir)
    return {
      preset: {
        id,
        name: `${this.label} 配置导出`,
        description: '',
        tags: [],
        repoId: '',
        items,
        source: 'export',
        platform: this.name,
        scope: opts.scope,
        backupDir,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      backupDir,
    }
  }

  private async _installMcp(mcpPath: string, entry: IndexEntry, repoId: string): Promise<string> {
    const existing = await readJsonFile(mcpPath) || { mcpServers: {} }

    const sourcePath = join(repoPath(repoId), entry.path)
    if (!existsSync(sourcePath)) {
      throw new Error(`MCP 配置文件不存在: ${entry.path}`)
    }

    const newConfig = JSON.parse(await readFile(sourcePath, 'utf-8'))
    const newServers = newConfig.mcpServers || { [entry.name]: newConfig }
    const { merged, conflicts } = mergeMcpConfig(existing, newServers)

    await writeJsonFile(mcpPath, merged)

    if (conflicts.length > 0) {
      return `已合并，跳过 ${conflicts.join(', ')}（同名冲突）`
    }
    return '已合并到 ' + (mcpPath.includes('claude.json') ? '~/.claude.json' : '.mcp.json')
  }

  private async _installPrompt(
    targetForm: string,
    paths: { skillDir: string; mcpConfigPath: string; promptsDir?: string },
    entry: IndexEntry,
    repoId: string,
  ): Promise<string> {
    const sourcePath = join(repoPath(repoId), entry.path)

    switch (targetForm) {
      case 'commands': {
        if (!paths.promptsDir) throw new Error('commands 目录不可用')
        await mkdir(paths.promptsDir, { recursive: true })
        const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description
        const cmdPath = join(paths.promptsDir, `${entry.name}.md`)
        await writeFile(cmdPath, `---\nname: ${entry.name}\ndescription: ${entry.description}\n---\n\n${content}`, 'utf-8')
        return `已转换为 commands → .claude/commands/${entry.name}.md`
      }
      case 'agent': {
        const agentsDir = join(paths.skillDir, '..', 'agents')
        await mkdir(agentsDir, { recursive: true })
        const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description
        const agentPath = join(agentsDir, `${entry.name}.md`)
        await writeFile(agentPath, `---\nname: ${entry.name}\n---\n\n${content}`, 'utf-8')
        return `已转换为 agent → .claude/agents/${entry.name}.md`
      }
      case 'skill': {
        const skillDir = join(paths.skillDir, entry.name)
        await mkdir(skillDir, { recursive: true })
        const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description
        await writeFile(join(skillDir, 'SKILL.md'), `---\nname: ${entry.name}\ndescription: ${entry.description}\n---\n\n${content}`, 'utf-8')
        return `已转换为 skill → .claude/skills/${entry.name}/`
      }
      default:
        throw new Error(`Unsupported prompt form: ${targetForm}`)
    }
  }
}

const adapter = new ClaudeCodeAdapter()
registerTargetAdapter(adapter)
export default adapter
