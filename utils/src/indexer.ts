import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { IndexFile, IndexEntry } from './types.js'
import { createEmptyIndex } from './types.js'

const INDEX_FILE = 'index.json'

/** 读取仓库 index.json，不存在返回空索引 */
export async function readIndex(repoDir: string): Promise<IndexFile> {
  const p = join(repoDir, INDEX_FILE)
  try {
    const content = await readFile(p, 'utf-8')
    return JSON.parse(content) as IndexFile
  } catch {
    return createEmptyIndex()
  }
}

/** 写入 index.json（自动更新 updatedAt） */
export async function writeIndex(
  repoDir: string,
  index: IndexFile,
): Promise<void> {
  index.updatedAt = new Date().toISOString()
  await mkdir(repoDir, { recursive: true })
  const p = join(repoDir, INDEX_FILE)
  await writeFile(p, JSON.stringify(index, null, 2) + '\n', 'utf-8')
}

/**
 * 添加 skill 条目（按 name 去重，已存在则替换）
 * @returns 更新后的完整索引
 */
export async function addSkillEntry(
  repoDir: string,
  entry: IndexEntry,
): Promise<IndexFile> {
  const index = await readIndex(repoDir)
  const idx = index.skills.findIndex((s) => s.name === entry.name)
  if (idx >= 0) {
    index.skills[idx] = entry // 替换
  } else {
    index.skills.push(entry)
  }
  await writeIndex(repoDir, index)
  return index
}

/** 删除 skill 条目（按 name） */
export async function removeSkillEntry(
  repoDir: string,
  name: string,
): Promise<IndexFile> {
  const index = await readIndex(repoDir)
  index.skills = index.skills.filter((s) => s.name !== name)
  await writeIndex(repoDir, index)
  return index
}
