/**
 * CodexAdapter — OpenAI Codex 目标平台
 *
 * Paths:
 * - Skills: ~/.agents/skills/ (global), <project>/.agents/skills/ (local)
 *   **注意: 是 .agents 不是 .codex**
 * - MCP: ~/.codex/config.toml (global), <project>/.codex/config.toml (local)
 *   **格式: TOML**
 * - Prompts: AGENTS.md 追加
 * - 项目级: 自动标记 trust_level='trusted'
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises'
import * as TOML from 'smol-toml'
import type { TargetAdapter, InstallReport, PlatformResource } from './base.js'
import { registerTargetAdapter, rollback, installSkillTo, withFileBackup, scanSkillDir, scanFileDir } from './base.js'
import type { Preset } from '../../core/presets.js'
import { backupPlatformConfig, scanSkillBackupItems } from '../../core/presets.js'
import type { IndexEntry } from '../../core/indexer.js'
import { repoPath } from '../../core/repo.js'

const CODEX_HOME = process.env.CODEX_HOME ? join(homedir(), process.env.CODEX_HOME.replace('~', '')) : join(homedir(), '.codex')
const AGENTS_DIR = join(homedir(), '.agents')

class CodexAdapter implements TargetAdapter {
  name = 'codex'
  label = 'Codex'

  async detect(): Promise<{ installed: boolean; path?: string }> {
    return { installed: existsSync(CODEX_HOME), path: CODEX_HOME }
  }

  paths(opts: { scope: 'global' | 'local'; projectDir?: string }): { skillDir: string; mcpConfigPath: string; promptsDir?: string } {
    if (opts.scope === 'local' && opts.projectDir) {
      return {
        skillDir: join(opts.projectDir, '.agents', 'skills'),
        mcpConfigPath: join(opts.projectDir, '.codex', 'config.toml'),
        promptsDir: opts.projectDir,
      }
    }
    return {
      skillDir: join(AGENTS_DIR, 'skills'),
      mcpConfigPath: join(CODEX_HOME, 'config.toml'),
      promptsDir: CODEX_HOME,
    }
  }

  supportedPromptForms(): string[] { return ['agents-md'] }
  defaultPromptForm(): string { return 'agents-md' }

  async scanResources(_opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
    const paths = this.paths(_opts)
    const resources: PlatformResource[] = []

    resources.push(...(await scanSkillDir(paths.skillDir, '.agents/skills')))

    // hooks
    const hooksDir = join(CODEX_HOME, 'hooks')
    resources.push(...(await scanFileDir(hooksDir, 'hook', '.codex/hooks')))

    // Codex MCP 是 TOML 格式，单独处理
    const { existsSync } = await import('node:fs')
    const { readFile } = await import('node:fs/promises')
    if (existsSync(paths.mcpConfigPath)) {
      try {
        const content = await readFile(paths.mcpConfigPath, 'utf-8')
        const config = TOML.parse(content) as Record<string, unknown>
        const servers = (config.mcp_servers || {}) as Record<string, unknown>
        for (const [name, srv] of Object.entries(servers)) {
          resources.push({
            kind: 'mcp',
            name,
            description: (srv as any)?.description || `MCP Server: ${name}`,
            path: paths.mcpConfigPath,
            exists: true,
            extra: srv,
          })
        }
      } catch { /* ignore */ }
    }

    return resources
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

      // 项目级自动标记信任
      if (opts.scope === 'local' && opts.projectDir) {
        await this._trustProject(opts.projectDir)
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
              const sourceDir = join(repoPath(preset.repoId), 'skills', item.name)
              const targetDir = join(paths.skillDir, item.name)
              const w = await installSkillTo(sourceDir, targetDir)
              written.push(...w)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: `已安装到 ${targetDir}` })
            } else if (item.type === 'mcp') {
              await this._installMcp(paths.mcpConfigPath, entry, preset.repoId)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: '已合并到 config.toml' })
            } else if (item.type === 'prompt') {
              const msg = await this._installPrompt(paths, entry, preset.repoId)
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

  /** 自动标记项目为可信 */
  private async _trustProject(projectDir: string): Promise<void> {
    const configPath = join(projectDir, '.codex', 'config.toml')
    let config: Record<string, unknown> = {}

    try {
      const content = await readFile(configPath, 'utf-8')
      config = TOML.parse(content) as Record<string, unknown>
    } catch {
      // 文件不存在或解析失败，创建新的
    }

    const projects = (config.projects || {}) as Record<string, unknown>
    const projectPath = projectDir.replace(/\\/g, '/')

    if (!projects[projectPath]) {
      projects[projectPath] = { trust_level: 'trusted' }
      config.projects = projects

      await mkdir(join(configPath, '..'), { recursive: true })
      await writeFile(configPath, TOML.stringify(config), 'utf-8')
    }
  }

  /** MCP 安装: TOML 格式合并 [mcp_servers.*] */
  private async _installMcp(configPath: string, entry: IndexEntry, repoId: string): Promise<void> {
    await mkdir(join(configPath, '..'), { recursive: true })

    let config: Record<string, unknown> = {}
    try {
      const content = await readFile(configPath, 'utf-8')
      config = TOML.parse(content) as Record<string, unknown>
    } catch { /* ignore */ }

    const mcpServers = (config.mcp_servers || {}) as Record<string, unknown>

    // 读取 MCP 配置（JSON 格式，转换为 TOML 结构）
    const sourcePath = join(repoPath(repoId), entry.path)
    if (!existsSync(sourcePath)) {
      throw new Error(`MCP 配置文件不存在: ${entry.path}`)
    }

    const jsonConfig = JSON.parse(await readFile(sourcePath, 'utf-8'))
    const servers = jsonConfig.mcpServers || jsonConfig

    for (const [name, serverConfig] of Object.entries(servers)) {
      if (mcpServers[name]) {
        // 同名冲突，跳过
        continue
      }
      mcpServers[name] = serverConfig as Record<string, unknown>
    }

    config.mcp_servers = mcpServers
    await writeFile(configPath, TOML.stringify(config), 'utf-8')
  }

  /** Prompt → AGENTS.md 追加 */
  private async _installPrompt(
    paths: { skillDir: string; mcpConfigPath: string; promptsDir?: string },
    entry: IndexEntry,
    repoId: string,
  ): Promise<string> {
    const agentsMd = join(paths.promptsDir || homedir(), 'AGENTS.md')
    const sourcePath = join(repoPath(repoId), entry.path)
    const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description

    const section = `\n\n<!-- like-skills: ${entry.name} -->\n## ${entry.name}\n${content}\n<!-- /like-skills: ${entry.name} -->\n`

    await appendFile(agentsMd, section, 'utf-8')
    return `已追加到 AGENTS.md`
  }
}

const adapter = new CodexAdapter()
registerTargetAdapter(adapter)
export default adapter
