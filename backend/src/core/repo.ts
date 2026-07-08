/**
 * 仓库管理 — clone 到统一目录 ~/.like-skills/repos/<id>/
 *
 * 职责：
 * - git clone / pull / status
 * - GitHub API owner 比对（判断他人仓库只读）
 * - 仓库初始化（git init + 创建 index/sources/presets.json）
 */
import { mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { REPOS_DIR } from '../config.js'
import simpleGit, { type SimpleGit } from 'simple-git'

// ---- 核心操作 ----

/** 获取仓库本地路径 */
export function repoPath(repoId: string): string {
  return join(REPOS_DIR, repoId)
}

/** 确保仓库已 clone 到本地 */
export async function ensureRepo(repoId: string, url: string): Promise<string> {
  const dir = repoPath(repoId)

  if (existsSync(join(dir, '.git'))) {
    const git = simpleGit(dir)
    await git.pull({ '--rebase': 'true' }).catch(() => {
      // pull 失败不影响继续，可能离线
    })
    return dir
  }

  // Clone
  await mkdir(REPOS_DIR, { recursive: true })
  if (existsSync(dir)) await rm(dir, { recursive: true, force: true })
  await simpleGit().clone(url, dir, { '--depth': '1' })
  return dir
}

/** 获取仓库 git 状态 */
export async function getRepoStatus(repoId: string): Promise<{
  exists: boolean
  isClean: boolean
  commitCount: number
  branch: string
  hasRemote: boolean
  ahead: number
  behind: number
}> {
  const dir = repoPath(repoId)
  if (!existsSync(join(dir, '.git'))) {
    return { exists: false, isClean: true, commitCount: 0, branch: '', hasRemote: false, ahead: 0, behind: 0 }
  }

  const git = simpleGit(dir)
  const status = await git.status()
  const log = await git.log().catch(() => ({ total: 0 }))
  const branch = status.current || 'main'
  const remotes = await git.getRemotes().catch(() => [])
  const hasRemote = remotes.length > 0
  let ahead = status.ahead || 0
  const behind = status.behind || 0

  if (hasRemote && ahead === 0 && log.total > 0) {
    const upstream = await git.raw(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).then(v => v.trim()).catch(() => '')
    const remoteMatchesHead = await remoteBranchMatchesHead(git, branch)
    if (!upstream) {
      ahead = remoteMatchesHead ? 0 : log.total
    } else {
      const upstreamExists = await git.raw(['rev-parse', '--verify', `${upstream}^{commit}`]).then(() => true).catch(() => false)
      if (!upstreamExists) ahead = remoteMatchesHead ? 0 : log.total
    }
  }
  if (hasRemote && ahead > 0 && await remoteBranchMatchesHead(git, branch)) {
    ahead = 0
  }

  return {
    exists: true,
    isClean: status.isClean(),
    commitCount: log.total,
    branch,
    hasRemote,
    ahead,
    behind,
  }
}

async function remoteBranchMatchesHead(git: SimpleGit, branch: string): Promise<boolean> {
  const head = await git.raw(['rev-parse', 'HEAD']).then(v => v.trim()).catch(() => '')
  if (!head) return false

  const remote = await git.raw(['ls-remote', '--heads', 'origin', branch]).catch(() => '')
  const remoteHead = remote.trim().split(/\s+/)[0] || ''
  return remoteHead === head
}

/** 初始化一个新仓库（本地 git init + 创建基础文件） */
export async function initRepo(repoId: string): Promise<string> {
  const dir = repoPath(repoId)
  await mkdir(dir, { recursive: true })
  const git = simpleGit(dir)

  if (!existsSync(join(dir, '.git'))) {
    await git.init()
  }

  // 创建必要的基础文件
  const files: Record<string, string> = {
    '.gitignore': 'state.json\nsecrets.json\n',
    'index.json': JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), skills: [], prompts: [], mcp: [] }, null, 2),
    'sources.json': JSON.stringify({ version: 1, sources: [] }, null, 2),
    'presets.json': JSON.stringify({ version: 1, presets: [] }, null, 2),
  }

  const { writeFile } = await import('node:fs/promises')
  for (const [file, content] of Object.entries(files)) {
    const p = join(dir, file)
    if (!existsSync(p)) {
      await writeFile(p, content, 'utf-8')
    }
  }

  // 确保必要的目录存在
  for (const d of ['skills', 'prompts', 'mcp/configs', 'mcp/servers']) {
    await mkdir(join(dir, d), { recursive: true })
  }

  return dir
}

/** 删除本地仓库 */
/** 准备仓库连接：URL 是 Git 时 clone，否则 init 本地 repo */
export async function prepareRepoConnection(repoId: string, url: string): Promise<string> {
  if (url === 'local' || url.trim() === '') {
    return initRepo(repoId)
  }
  return ensureRepo(repoId, url)
}

export async function deleteRepo(repoId: string): Promise<void> {
  const dir = repoPath(repoId)
  if (existsSync(dir)) {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- GitHub 操作 ----

/** 解析 GitHub URL 为 owner/repo */
export function parseGitHubUrl(url: string): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/\s.]+?)(?:\.git)?$/)
  if (!match) return null
  return { owner: match[1], repo: match[2] }
}

/**
 * 判断仓库是否属于当前用户（仅 GitHub）。
 * 返回 null 表示非 GitHub 仓库（一律可写）。
 */
export async function isOwnRepo(
  url: string,
  token?: string | null,
): Promise<boolean | null> {
  const parsed = parseGitHubUrl(url)
  if (!parsed) return null // 非 GitHub，无法判断

  if (!token) return null // 无 token，无法判断

  try {
    const [repoRes, userRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repo}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      }),
      fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      }),
    ])

    if (!repoRes.ok || !userRes.ok) return null

    const repoData = await repoRes.json() as { owner: { login: string } }
    const userData = await userRes.json() as { login: string }

    return repoData.owner.login === userData.login
  } catch {
    return null
  }
}

/**
 * Fork GitHub 仓库
 * @returns fork 后的 URL
 */
export async function forkRepo(
  owner: string,
  repo: string,
  token: string,
): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/forks`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  })

  if (!res.ok) {
    throw new Error(`Fork failed: ${res.status} ${await res.text()}`)
  }

  const data = await res.json() as { full_name: string; clone_url: string }
  return data.clone_url
}

// ---- git commit / push ----

/** git add -A + commit */
export async function commitAll(repoId: string, message: string): Promise<void> {
  const dir = repoPath(repoId)
  const git = simpleGit(dir)

  // 检查是否有变更
  const status = await git.status()
  if (status.isClean()) {
    throw new Error('No changes to commit')
  }

  await git.add('-A')
  await git.commit(message)
}

/** git pull --rebase + push */
export async function pushWithRebase(repoId: string): Promise<void> {
  const dir = repoPath(repoId)
  const git = simpleGit(dir)

  const remotes = await git.getRemotes()
  if (remotes.length === 0) {
    throw new Error('No remote configured')
  }

  await git.pull({ '--rebase': 'true' })
  await git.push(['-u', 'origin', 'HEAD'])
}
