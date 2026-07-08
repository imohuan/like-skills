import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { Dirent } from 'node:fs'
import type { DiscoveredSkill } from './types.js'

/** 解析 SKILL.md frontmatter（支持单行和多行 | 块 description） */
export function parseFrontmatter(content: string): {
  name: string
  description: string
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return { name: '', description: '' }
  const fm = match[1]
  const lines = fm.split(/\r?\n/)

  let name = ''
  let description = ''

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    const nameMatch = line.match(/^name:\s*(.+)$/)
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, '')
      continue
    }

    const descSingle = line.match(/^description:\s*(.+)$/)
    if (descSingle) {
      const val = descSingle[1].trim()
      if (val === '|' || val === '>') {
        // 多行块：收集后续缩进行
        const blockLines: string[] = []
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].match(/^[ \t]/)) {
            blockLines.push(lines[j].trim())
          } else {
            break
          }
        }
        description = blockLines.join(' ')
      } else {
        description = val.replace(/^["']|["']$/g, '')
      }
      continue
    }
  }

  return { name, description }
}

async function findSkillMd(dir: string): Promise<string | null> {
  const p = join(dir, 'SKILL.md')
  try {
    await readFile(p, 'utf-8')
    return p
  } catch {
    return null
  }
}

/**
 * 扫描 baseDir/skills/ 下的 skill
 * - depth-1: skills/<name>/SKILL.md（扁平，优先）
 * - depth-2: skills/<category>/<name>/SKILL.md（分类）
 * - 浅层命中则不深入该子目录（shadowing）
 * - 按 name 去重（先发现者优先）
 */
export async function discoverSkills(baseDir: string): Promise<DiscoveredSkill[]> {
  const skillsDir = join(baseDir, 'skills')
  const results: DiscoveredSkill[] = []
  const seen = new Set<string>()

  let entries: Dirent[]
  try {
    entries = await readdir(skillsDir, { withFileTypes: true })
  } catch {
    return results
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const childDir = join(skillsDir, entry.name)

    // depth-1
    const skillMd = await findSkillMd(childDir)
    if (skillMd) {
      const content = await readFile(skillMd, 'utf-8')
      const { name, description } = parseFrontmatter(content)
      const skillName = name || entry.name
      if (!seen.has(skillName)) {
        seen.add(skillName)
        results.push({
          name: skillName,
          description,
          path: relative(baseDir, skillMd).replace(/\\/g, '/'),
          fullPath: skillMd,
        })
      }
      continue // 命中则不深入
    }

    // depth-2
    let subEntries: Dirent[]
    try {
      subEntries = await readdir(childDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const sub of subEntries) {
      if (!sub.isDirectory()) continue
      const grandDir = join(childDir, sub.name)
      const subSkillMd = await findSkillMd(grandDir)
      if (subSkillMd) {
        const content = await readFile(subSkillMd, 'utf-8')
        const { name, description } = parseFrontmatter(content)
        const skillName = name || sub.name
        if (!seen.has(skillName)) {
          seen.add(skillName)
          results.push({
            name: skillName,
            description,
            path: relative(baseDir, subSkillMd).replace(/\\/g, '/'),
            fullPath: subSkillMd,
          })
        }
      }
    }
  }

  return results
}
