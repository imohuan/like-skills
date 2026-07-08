/**
 * CursorAdapter — Cursor 目标平台
 *
 * Paths:
 * - Skills: ~/.cursor/skills/ (global), <project>/.agents/skills/ (local)
 * - MCP: ~/.cursor/mcp.json (global), <project>/.cursor/mcp.json (local)
 * - Prompts: rules (.cursor/rules/<name>.mdc, **必须 .mdc**)
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { TargetAdapter, InstallReport, PlatformResource } from './base.js'
import { registerTargetAdapter, rollback, installSkillTo, readJsonFile, writeJsonFile, mergeMcpConfig, withFileBackup, scanSkillDir, scanMdDir, scanMcpJson } from './base.js'
import type { Preset, PresetItem } from '../../core/presets.js'
import { backupPlatformConfig, scanSkillBackupItems } from '../../core/presets.js'
import type { IndexEntry } from '../../core/indexer.js'
import { repoPath } from '../../core/repo.js'

const CURSOR_DIR = join(homedir(), '.cursor')

class CursorAdapter implements TargetAdapter {
  name = 'cursor'
  label = 'Cursor'

  async detect(): Promise<{ installed: boolean; path?: string }> {
    return { installed: existsSync(CURSOR_DIR), path: CURSOR_DIR }
  }

  paths(opts: { scope: 'global' | 'local'; projectDir?: string }): { skillDir: string; mcpConfigPath: string; promptsDir?: string } {
    if (opts.scope === 'local' && opts.projectDir) {
      return {
        skillDir: join(opts.projectDir, '.agents', 'skills'),
        mcpConfigPath: join(opts.projectDir, '.cursor', 'mcp.json'),
        promptsDir: join(opts.projectDir, '.cursor', 'rules'),
      }
    }
    return {
      skillDir: join(CURSOR_DIR, 'skills'),
      mcpConfigPath: join(CURSOR_DIR, 'mcp.json'),
      promptsDir: join(CURSOR_DIR, 'rules'),
    }
  }

  supportedPromptForms(): string[] { return ['rules'] }
  defaultPromptForm(): string { return 'rules' }

  async scanResources(_opts: { scope: 'global' | 'local'; projectDir?: string }): Promise<PlatformResource[]> {
    const paths = this.paths(_opts)
    const resources: PlatformResource[] = []

    resources.push(...(await scanSkillDir(paths.skillDir, '.cursor/skills')))

    // rules (.mdc files)
    if (paths.promptsDir) {
      resources.push(...(await scanMdDir(paths.promptsDir, 'rule', '.cursor/rules')))
    }

    resources.push(...(await scanMcpJson(paths.mcpConfigPath, '~/.cursor/mcp.json')))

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
              report.results.push({ item: { type: item.type, name: item.name }, status: 'installed', message: '已合并 MCP 配置' })
            } else if (item.type === 'prompt') {
              const targetForm = item.targetForm || this.defaultPromptForm()
              const msg = await this._installPrompt(paths, entry, preset.repoId)
              report.results.push({ item: { type: item.type, name: item.name }, status: 'converted', message: msg })
            }
          } catch (err: unknown) {
            report.results.push({ item: { type: item.type, name: item.name }, status: 'failed', message: String(err instanceof Error ? err.message : err) })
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

  private async _installMcp(mcpPath: string, entry: IndexEntry, repoId: string): Promise<void> {
    const existing = await readJsonFile(mcpPath) || { mcpServers: {} }
    const sourcePath = join(repoPath(repoId), entry.path)
    if (!existsSync(sourcePath)) throw new Error(`MCP 配置文件不存在: ${entry.path}`)

    const newConfig = JSON.parse(await readFile(sourcePath, 'utf-8'))
    const newServers = newConfig.mcpServers || { [entry.name]: newConfig }
    const { merged } = mergeMcpConfig(existing, newServers)
    await writeJsonFile(mcpPath, merged)
  }

  private async _installPrompt(
    paths: { skillDir: string; mcpConfigPath: string; promptsDir?: string },
    entry: IndexEntry,
    repoId: string,
  ): Promise<string> {
    if (!paths.promptsDir) throw new Error('rules 目录不可用')
    await mkdir(paths.promptsDir, { recursive: true })

    const sourcePath = join(repoPath(repoId), entry.path)
    const content = existsSync(sourcePath) ? await readFile(sourcePath, 'utf-8') : entry.description

    // .mdc format with frontmatter
    const ruleContent = `---
description: ${entry.description}
globs: **/*
alwaysApply: false
---

${content}
`

    const rulePath = join(paths.promptsDir, `${entry.name}.mdc`)
    await writeFile(rulePath, ruleContent, 'utf-8')
    return `已转换为 rules → .cursor/rules/${entry.name}.mdc`
  }
}

const adapter = new CursorAdapter()
registerTargetAdapter(adapter)
export default adapter
