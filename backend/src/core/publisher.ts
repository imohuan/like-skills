/**
 * 发布同步 — git add/commit/pull/push + JSON 按键合并冲突策略
 *
 * 冲突处理：
 * - index.json/presets.json/sources.json：按唯一键合并，保留 updatedAt 较新的
 * - 内容文件（skills/xxx/SKILL.md 等）：无法自动合并，提示用户手动解决
 */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import simpleGit, { type SimpleGit } from 'simple-git'
import { repoPath } from './repo.js'
import { readIndex, writeIndex, createEmptyIndex } from './indexer.js'
import type { IndexFile, IndexEntry } from './indexer.js'
import { readPresets, writePresets } from './presets.js'
import type { PresetsFile } from './presets.js'

// ---- 冲突结果 ----

export interface MergeResult {
  file: string
  status: 'auto-merged' | 'conflict' | 'unchanged'
  message?: string
}

export interface PublishResult {
  success: boolean
  merged: MergeResult[]
  message: string
}

// ---- sources.json ----

interface SourcesFile {
  version: number
  sources: Array<{ id: string; name: string; url: string; adapter: string; [key: string]: unknown }>
}

async function readSources(repoId: string): Promise<SourcesFile> {
  const p = join(repoPath(repoId), 'sources.json')
  try {
    return JSON.parse(await readFile(p, 'utf-8'))
  } catch {
    return { version: 1, sources: [] }
  }
}

async function writeSources(repoId: string, data: SourcesFile): Promise<void> {
  await writeFile(
    join(repoPath(repoId), 'sources.json'),
    JSON.stringify(data, null, 2) + '\n',
    'utf-8',
  )
}

// ---- JSON 按键合并 ----

/**
 * 合并两个 IndexFile：按 (type+name) 去重，冲突保留 updatedAt 较新的
 */
function mergeIndex(local: IndexFile, remote: IndexFile): { merged: IndexFile; count: number } {
  const merged = createEmptyIndex()
  const localTime = new Date(local.updatedAt).getTime()
  const remoteTime = new Date(remote.updatedAt).getTime()
  let mergeCount = 0

  // Helper: 合并两个列表
  function mergeList<T extends IndexEntry>(
    localList: T[],
    remoteList: T[],
    targetList: T[],
  ) {
    const map = new Map<string, { entry: T; time: number }>()

    // 先装 local
    for (const e of localList) {
      const key = `${e.type}:${e.name}`
      map.set(key, { entry: e, time: localTime })
    }

    // 再合并 remote
    for (const e of remoteList) {
      const key = `${e.type}:${e.name}`
      const existing = map.get(key)
      if (existing) {
        // 同键，保留较新的
        if (remoteTime > existing.time) {
          existing.entry = e
          existing.time = remoteTime
          mergeCount++
        }
      } else {
        map.set(key, { entry: e, time: remoteTime })
        mergeCount++
      }
    }

    targetList.push(...Array.from(map.values()).map(v => v.entry))
  }

  mergeList(local.skills, remote.skills, merged.skills)
  mergeList(local.prompts, remote.prompts, merged.prompts)
  mergeList(local.mcp, remote.mcp, merged.mcp)

  merged.updatedAt = new Date().toISOString()
  return { merged, count: mergeCount }
}

/**
 * 合并两个 SourcesFile：按 id 去重
 */
function mergeSources(local: SourcesFile, remote: SourcesFile): { merged: SourcesFile; count: number } {
  const map = new Map<string, SourcesFile['sources'][0]>()
  let mergeCount = 0

  for (const s of local.sources) map.set(s.id, s)
  for (const s of remote.sources) {
    if (!map.has(s.id)) {
      map.set(s.id, s)
      mergeCount++
    }
  }

  return {
    merged: {
      version: local.version,
      sources: Array.from(map.values()),
    },
    count: mergeCount,
  }
}

/**
 * 合并两个 PresetsFile：按 id 去重，冲突保留 updatedAt 较新的
 */
function mergePresets(local: PresetsFile, remote: PresetsFile): { merged: PresetsFile; count: number } {
  const map = new Map<string, PresetsFile['presets'][0]>()
  let mergeCount = 0

  for (const p of local.presets) map.set(p.id, p)
  for (const p of remote.presets) {
    const existing = map.get(p.id)
    if (existing) {
      const localTime = new Date(existing.updatedAt).getTime()
      const remoteTime = new Date(p.updatedAt).getTime()
      if (remoteTime > localTime) {
        map.set(p.id, p)
        mergeCount++
      }
    } else {
      map.set(p.id, p)
      mergeCount++
    }
  }

  return {
    merged: {
      version: local.version,
      presets: Array.from(map.values()),
    },
    count: mergeCount,
  }
}

// ---- 发布流程 ----

/**
 * 发布：git add → commit → pull --rebase → 自动合并 JSON 冲突 → push
 */
export async function publish(repoId: string, message: string): Promise<PublishResult> {
  const dir = repoPath(repoId)
  const git = simpleGit(dir)
  const merged: MergeResult[] = []

  // 1. 检查是否有未提交变更
  const status = await git.status()
  const hasWorktreeChanges = !status.isClean()
  if (hasWorktreeChanges) {
    await git.add('-A')
    await git.commit(message)
  }

  // 3. pull --rebase（远端上游分支存在时才需要）
  if (await upstreamExists(git)) {
    try {
      await git.pull({ '--rebase': 'true' })
    } catch (err: unknown) {
      const errMsg = String(err)
      if (errMsg.includes('CONFLICT') || errMsg.includes('conflict')) {
        // 有冲突，尝试自动合并 JSON 文件
        const conflictResult = await resolveJsonConflicts(repoId, git)
        merged.push(...conflictResult)

        // 检查是否还有未解决的冲突
        const conflictStatus = await git.status()
        if (!conflictStatus.isClean()) {
          const unmergedFiles = conflictStatus.conflicted || []
          const contentConflicts = unmergedFiles.filter(f => !f.endsWith('.json'))

          if (contentConflicts.length > 0) {
            // 内容文件冲突，无法自动解决
            await git.reset(['--hard', 'HEAD'])
            return {
              success: false,
              merged,
              message: `内容文件冲突，无法自动合并: ${contentConflicts.join(', ')}。请手动解决后重试。`,
            }
          }
        }
      } else {
        return { success: false, merged, message: `Pull 失败: ${errMsg}` }
      }
    }
  }

  // 4. push
  try {
    await git.push(['-u', 'origin', 'HEAD'])
    return { success: true, merged, message: '已推送到 origin' }
  } catch (err: unknown) {
    return { success: false, merged, message: `Push 失败: ${String(err)}` }
  }
}

async function upstreamExists(git: SimpleGit): Promise<boolean> {
  let upstream = ''
  try {
    upstream = (await git.raw(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])).trim()
  } catch {
    return false
  }

  await git.fetch().catch(() => {})

  try {
    await git.raw(['rev-parse', '--verify', `${upstream}^{commit}`])
    return true
  } catch {
    return false
  }
}

/**
 * 自动解决 JSON 文件冲突：按唯一键合并
 */
async function resolveJsonConflicts(repoId: string, git: SimpleGit): Promise<MergeResult[]> {
  const results: MergeResult[] = []
  const dir = repoPath(repoId)

  // 检查 .git/MERGE_HEAD 是否存在（确认在 merge 状态）
  const status = await git.status()
  const unmergedFiles = status.conflicted || []

  for (const file of unmergedFiles) {
    if (file === 'index.json') {
      try {
        // 读两个版本然后合并
        const localIndex = await readIndex(repoId)
        // 读远程版本（ours = 当前分支，theirs = 被 rebase 的分支）
        // 简化：从 git 获取远程版本
        let remoteIndex: IndexFile
        try {
          const remoteContent = await git.show([`HEAD:{file}`]) as unknown as string
          // simple-git show 返回的是 Buffer 或 string，通过读文件获取
          // 实际上在 rebase 冲突时，文件内容已经包含了冲突标记
          // 这里简化处理：直接尝试读取并清理冲突标记
          const conflictContent = await import('node:fs/promises').then(fs =>
            fs.readFile(join(dir, file), 'utf-8')
          )
          // 提取 "ours" 版本和 "theirs" 版本
          const ours = extractConflictVersion(conflictContent, 'ours')
          const theirs = extractConflictVersion(conflictContent, 'theirs')

          const localParsed = ours ? JSON.parse(ours) : localIndex
          const remoteParsed = theirs ? JSON.parse(theirs) : createEmptyIndex()

          const { merged: mergedIndex, count } = mergeIndex(localParsed as IndexFile, remoteParsed as IndexFile)
          await writeIndex(repoId, mergedIndex)
          await git.add(file)

          results.push({
            file,
            status: count > 0 ? 'auto-merged' : 'unchanged',
            message: count > 0 ? `已自动合并 ${count} 条记录` : '无需合并',
          })
        } catch {
          results.push({ file, status: 'conflict', message: '无法解析冲突内容' })
        }
      } catch {
        results.push({ file, status: 'conflict', message: '合并失败' })
      }
    } else if (file === 'presets.json') {
      try {
        const conflictContent = await import('node:fs/promises').then(fs =>
          fs.readFile(join(dir, file), 'utf-8')
        )
        const ours = extractConflictVersion(conflictContent, 'ours')
        const theirs = extractConflictVersion(conflictContent, 'theirs')

        const localParsed = ours ? JSON.parse(ours) : await readPresets(repoId)
        const remoteParsed = theirs ? JSON.parse(theirs) : { version: 1, presets: [] }

        const { merged: mergedPresets, count } = mergePresets(localParsed, remoteParsed)
        await writePresets(repoId, mergedPresets)
        await git.add(file)

        results.push({
          file,
          status: count > 0 ? 'auto-merged' : 'unchanged',
          message: count > 0 ? `已自动合并 ${count} 条记录` : '无需合并',
        })
      } catch {
        results.push({ file, status: 'conflict', message: '合并失败' })
      }
    } else if (file === 'sources.json') {
      try {
        const conflictContent = await import('node:fs/promises').then(fs =>
          fs.readFile(join(dir, file), 'utf-8')
        )
        const ours = extractConflictVersion(conflictContent, 'ours')
        const theirs = extractConflictVersion(conflictContent, 'theirs')

        const localParsed = ours ? JSON.parse(ours) : await readSources(repoId)
        const remoteParsed = theirs ? JSON.parse(theirs) : { version: 1, sources: [] }

        const { merged: mergedSources, count } = mergeSources(localParsed, remoteParsed)
        await writeSources(repoId, mergedSources)
        await git.add(file)

        results.push({
          file,
          status: count > 0 ? 'auto-merged' : 'unchanged',
          message: count > 0 ? `已自动合并 ${count} 条记录` : '无需合并',
        })
      } catch {
        results.push({ file, status: 'conflict', message: '合并失败' })
      }
    } else {
      // 内容文件冲突，不自动处理
      results.push({ file, status: 'conflict', message: '内容文件冲突，需手动解决' })
    }
  }

  return results
}

/**
 * 从 Git 冲突标记中提取版本
 * <<<<<<< ours
 * ... ours content ...
 * =======
 * ... theirs content ...
 * >>>>>>> theirs
 */
function extractConflictVersion(content: string, version: 'ours' | 'theirs'): string | null {
  const oursMarker = /^<{7}\s.*$/m
  const divider = /^={7}$/m
  const theirsMarker = /^>{7}\s.*$/m

  const lines = content.split('\n')
  let inOurs = false
  let inTheirs = false
  let oursLines: string[] = []
  let theirsLines: string[] = []

  for (const line of lines) {
    if (oursMarker.test(line)) {
      inOurs = true
      inTheirs = false
      continue
    }
    if (divider.test(line)) {
      inOurs = false
      inTheirs = true
      continue
    }
    if (theirsMarker.test(line)) {
      inTheirs = false
      continue
    }

    if (inOurs) oursLines.push(line)
    if (inTheirs) theirsLines.push(line)
  }

  const result = version === 'ours' ? oursLines.join('\n') : theirsLines.join('\n')
  return result.trim() || null
}
