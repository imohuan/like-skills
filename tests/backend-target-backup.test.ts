import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, access, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('target adapter installPreset creates a backup when backup is enabled', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-target-backup-'))
  process.env.LIKE_SKILLS_ROOT_DIR = root

  try {
    const adapter = (await import(`../backend/src/adapters/target/codex.ts?backup-test=${Date.now()}`)).default

    const projectDir = join(root, 'project')
    await mkdir(join(projectDir, '.agents', 'skills', 'old-skill'), { recursive: true })
    await writeFile(join(projectDir, '.agents', 'skills', 'old-skill', 'SKILL.md'), 'old', 'utf-8')

    const report = await adapter.installPreset({
      id: 'empty',
      name: 'empty',
      description: '',
      tags: [],
      repoId: 'main',
      items: [],
      source: 'manual',
      platform: '',
      scope: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, new Map(), { scope: 'local', projectDir, backup: true })

    assert.ok(report.backupPresetId)
    await access(join(root, 'backups', report.backupPresetId!, 'skills', 'old-skill', 'SKILL.md'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('codex exportPreset creates non-empty backup preset from existing skill files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'like-skills-export-'))
  process.env.LIKE_SKILLS_ROOT_DIR = root

  try {
    const adapter = (await import(`../backend/src/adapters/target/codex.ts?export-test=${Date.now()}`)).default
    const projectDir = join(root, 'project')
    await mkdir(join(projectDir, '.agents', 'skills', 'old-skill'), { recursive: true })
    await writeFile(join(projectDir, '.agents', 'skills', 'old-skill', 'SKILL.md'), '---\nname: old-skill\ndescription: old\n---\n', 'utf-8')

    const result = await adapter.exportPreset({ scope: 'local', projectDir })
    assert.ok(result.backupDir.includes('backups'))
    assert.equal(result.preset.items.length, 1)
    assert.equal(result.preset.items[0].name, 'old-skill')
    assert.equal(result.preset.items[0].type, 'skill')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
