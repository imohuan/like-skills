import simpleGit from 'simple-git'
import { mkdir, writeFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { writeIndex } from './indexer.js'
import { createEmptyIndex } from './types.js'

const GITIGNORE_CONTENT = 'state.json\nsecrets.json\n'

/** 初始化仓库：git init + 空 index.json + .gitignore + skills/ 目录 */
export async function initRepo(repoDir: string): Promise<void> {
  await mkdir(join(repoDir, 'skills'), { recursive: true })

  const git = simpleGit(repoDir)
  try {
    await access(join(repoDir, '.git'))
  } catch {
    await git.init()
  }

  // 空 index.json
  try {
    await access(join(repoDir, 'index.json'))
  } catch {
    await writeIndex(repoDir, createEmptyIndex())
  }

  // .gitignore
  try {
    await access(join(repoDir, '.gitignore'))
  } catch {
    await writeFile(join(repoDir, '.gitignore'), GITIGNORE_CONTENT, 'utf-8')
  }
}

/** git add -A + commit（无变更则抛错） */
export async function commitAll(
  repoDir: string,
  message: string,
): Promise<void> {
  const git = simpleGit(repoDir)
  await git.raw(['add', '-A'])
  const status = await git.status()
  if (status.isClean()) {
    throw new Error('没有变更可提交')
  }
  await git.commit(message)
}

/** pull --rebase + push（无 remote 则抛错提示仅本地） */
export async function pushWithRebase(repoDir: string): Promise<void> {
  const git = simpleGit(repoDir)
  const remotes = await git.getRemotes()
  if (remotes.length === 0) {
    throw new Error('未配置 remote，跳过 push（仅本地 commit）')
  }
  try {
    await git.raw(['pull', '--rebase'])
  } catch {
    // 首次 push 无远程分支，忽略 pull 失败
  }
  // 用 -u origin HEAD：首次 push 自动设 upstream，非首次则 -u 为 no-op
  await git.raw(['push', '-u', 'origin', 'HEAD'])
}

/** 获取 git 状态摘要（用于测试断言） */
export async function getGitStatus(repoDir: string): Promise<{
  isRepo: boolean
  isClean: boolean
  commitCount: number
}> {
  const git = simpleGit(repoDir)
  try {
    const status = await git.status()
    // 空仓库（无 commit）git.log() 会抛错，单独处理
    let commitCount = 0
    try {
      const log = await git.log()
      commitCount = log.total
    } catch {
      // 仓库刚 init，无 commit
    }
    return {
      isRepo: true,
      isClean: status.isClean(),
      commitCount,
    }
  } catch {
    return { isRepo: false, isClean: false, commitCount: 0 }
  }
}
