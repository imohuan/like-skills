/**
 * WorkBuddyAdapter — WorkBuddy 目标平台
 *
 * Paths:
 * - Skills: ~/.workbuddy/skills/
 * - MCP: ~/.workbuddy/mcp.json
 * - Prompts: 封装为 skill（无独立 prompt 目录）
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { TargetAdapter, InstallReport, PlatformResource } from './base.js'
import { registerTargetAdapter, rollback, installSkillTo, readJsonFile, writeJsonFile, mergeMcpConfig, withFileBackup, scanSkillDir, scanMcpJson } from './base.js'
import type { Preset } from '../../core/presets.js'
import { backupPlatformConfig, scanSkillBackupItems } from '../../core/presets.js'
import type { IndexEntry } from '../../core/indexer.js'
import { repoPath } from '../../core/repo.js'

const WORKBUDDY_DIR = join(homedir(), '.workbuddy')
const WORKBUDDY_MCP = join(homedir(), '.workbuddy', 'mcp.json')

class WorkBuddyAdapter implements TargetAdapter {
  name = 'workbuddy'
  label = 'WorkBuddy'

  async detect(): Promise<{ installed: boolean; path?: string }> {
    return { installed: existsSync(WORKBUDDY_DIR), path: WORKBUDDY_DIR }
  }

  paths(): { skillDir: string; mcpConfigPath: string } {
    return {
      skillDir: join(WORKBUDDY_DIR, 'skills'),
      mcpConfigPath: WORKBUDDY_MCP,
    }
  }

  supportedPromptForms(): string[] { return ['skill'] }
  defaultPromptForm(): string { return 'skill' }

  async scanResources(_opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
    const paths = this.paths()
    const resources: PlatformResource[] = []

    resources.push(...(await scanSkillDir(paths.skillDir, '.workbuddy/skills')))
    resources.push(...(await scanMcpJson(paths.mcpConfigPath, '~/.workbuddy/mcp.json')))

    return resources
  }

  async installPreset(
    preset: Preset,
    entries: Map<string, IndexEntry>,
    opts: { scope: 'global' | 'local'; projectDir?: string; backup: boolean },
  ): Promise<InstallReport> {
    const paths = this.paths()
    const report: InstallReport = { platform: this.name, results: [] }
    const written: string[] = []

    try {
      if (opts.backup) {
        const backupPresetId = `backup-${this.name}-${Date.now()}`
        await backupPlatformConfig(backupPresetId, paths.skillDir, paths.mcpConfigPath)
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
              const sourceDir = join(repoPath(preset.repoId), 'skills', item.name)
              const targetDir = join(paths.skillDir, item.name)
              const w = await installSkillTo(sourceDir, targetDir)
              written.push(...w)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: `已安装到 ${targetDir}` })
            } else if (item.type === 'mcp') {
              await this._installMcp(paths.mcpConfigPath, entry, preset.repoId)
              written.push(paths.mcpConfigPath)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: '已合并到 mcp.json' })
            } else if (item.type === 'prompt') {
              const msg = await this._installPrompt(paths.skillDir, entry, preset.repoId)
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

  async exportPreset(opts?: { scope: 'global' | 'local'; projectDir?: string }): Promise<{ preset: Preset; backupDir: string }> {
    const paths = this.paths()
    const id = `export-${this.name}-${Date.now()}`
    const backupDir = await backupPlatformConfig(id, paths.skillDir, paths.mcpConfigPath)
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
        scope: opts?.scope || 'global',
        backupDir,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      backupDir,
    }
  }

  private async _installMcp(mcpPath: string, entry: IndexEntry, repoId: string): Promise<void> {
    const existing = await readJsonFile(mcpPath) || { mcpServers: {} }
    const sourcePath = join(repoPath(repoId), entry.path)
    if (!existsSync(sourcePath)) {
      throw new Error(`MCP 配置文件不存在: ${entry.path}`)
    }

    const newConfig = JSON.parse(await readFile(sourcePath, 'utf-8'))
    const newServers = newConfig.mcpServers || { [entry.name]: newConfig }
    const { merged } = mergeMcpConfig(existing, newServers)
    await writeJsonFile(mcpPath, merged)
  }

  /** Prompt → 封装为 skill */
  private async _installPrompt(skillDir: string, entry: IndexEntry, repoId: string): Promise<string> {
    const promptSkillDir = join(skillDir, entry.name)
    await mkdir(promptSkillDir, { recursive: true })

    const sourcePath = join(repoPath(repoId), entry.path)
    const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description

    const skillContent = `---
name: ${entry.name}
description: ${entry.description}
type: prompt
---

${content}
`

    await writeFile(join(promptSkillDir, 'SKILL.md'), skillContent, 'utf-8')
    return `已封装为 skill → .workbuddy/skills/${entry.name}/`
  }
}

const adapter = new WorkBuddyAdapter()
registerTargetAdapter(adapter)
export default adapter
