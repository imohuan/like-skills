import { mkdtemp, rm, cp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { discoverSkills } from './discover.js'
import type { IndexEntry, InstallResult, SkillOrigin } from './types.js'

const execAsync = promisify(exec)

/** git clone --depth=1 到目标目录 */
async function gitClone(source: string, dest: string): Promise<void> {
  const url = `https://github.com/${source}`
  await execAsync(`git clone --depth=1 "${url}" "${dest}"`, {
    timeout: 120000,
    env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' },
  })
}

/** 计算 SKILL.md 内容的 SHA-256 */
async function computeContentHash(filePath: string): Promise<string> {
  const content = await readFile(filePath, 'utf-8')
  return 'sha256:' + createHash('sha256').update(content).digest('hex')
}

/**
 * 从 GitHub 仓库安装 skill 到本地仓库
 * @param source owner/repo 格式
 * @param skillName 要安装的 skill 名（匹配 frontmatter name）
 * @param targetRepoDir 目标仓库目录（skill 装到 <dir>/skills/<name>/）
 */
export async function installSkill(
  source: string,
  skillName: string,
  targetRepoDir: string,
): Promise<InstallResult> {
  const tempDir = await mkdtemp(join(tmpdir(), 'like-skills-'))
  try {
    // 1. clone
    await gitClone(source, tempDir)

    // 2. 发现 skills
    const skills = await discoverSkills(tempDir)
    const target = skills.find(
      (s) =>
        s.name === skillName || s.name.toLowerCase() === skillName.toLowerCase(),
    )
    if (!target) {
      const available = skills.map((s) => s.name).join(', ') || '无'
      throw new Error(
        `仓库 ${source} 中未找到 skill "${skillName}"，可用: ${available}`,
      )
    }

    // 3. 复制 skill 目录到目标仓库（扁平化：skills/<name>/）
    const skillDir = join(tempDir, target.path).replace(/[/\\]SKILL\.md$/, '')
    const destSkillDir = join(targetRepoDir, 'skills', target.name)
    await cp(skillDir, destSkillDir, { recursive: true, force: true })

    // 4. 计算 contentHash
    const destSkillMd = join(destSkillDir, 'SKILL.md')
    const contentHash = await computeContentHash(destSkillMd)

    // 5. 构造 index entry
    const origin: SkillOrigin = {
      adapter: 'vercel-skills',
      url: `https://github.com/${source}`,
      originalPath: target.path,
      syncedAt: new Date().toISOString(),
      updatable: true,
    }

    const entry: IndexEntry = {
      name: target.name,
      description: target.description,
      tags: [],
      group: '',
      type: 'skill',
      path: `skills/${target.name}/SKILL.md`,
      version: '0.1.0',
      contentHash,
      origin,
    }

    return { entry, files: [destSkillMd] }
  } finally {
    // 6. 清理临时目录
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
