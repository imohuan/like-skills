import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { rm, mkdir, access, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { searchSkills, formatInstalls } from '../utils/src/search.js'
import { parseFrontmatter } from '../utils/src/discover.js'
import { installSkill } from '../utils/src/installer.js'
import { readIndex, writeIndex, addSkillEntry } from '../utils/src/indexer.js'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { initRepo, commitAll, getGitStatus, pushWithRebase } from '../utils/src/git-ops.js'

const execAsync = promisify(exec)
import { createEmptyIndex } from '../utils/src/types.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const TEST_REPO = resolve(__dirname, '..', 'test-repo')

// ---- 纯函数测试（无网络，快）----
describe('纯函数: parseFrontmatter', () => {
  test('单行 name + description', () => {
    const content = '---\nname: my-skill\ndescription: A test skill\n---\n# Body'
    const { name, description } = parseFrontmatter(content)
    assert.equal(name, 'my-skill')
    assert.equal(description, 'A test skill')
  })

  test('多行 description (| 块)', () => {
    const content =
      '---\nname: my-skill\ndescription: |\n  Line one\n  Line two\n---\n# Body'
    const { name, description } = parseFrontmatter(content)
    assert.equal(name, 'my-skill')
    assert.ok(description.includes('Line one'))
    assert.ok(description.includes('Line two'))
  })

  test('无 frontmatter 返回空', () => {
    const { name, description } = parseFrontmatter('# Just markdown')
    assert.equal(name, '')
    assert.equal(description, '')
  })

  test('带引号的 name', () => {
    const content = '---\nname: "quoted-name"\ndescription: "desc"\n---\n# Body'
    const { name, description } = parseFrontmatter(content)
    assert.equal(name, 'quoted-name')
    assert.equal(description, 'desc')
  })
})

describe('纯函数: formatInstalls', () => {
  test('格式化安装数', () => {
    assert.equal(formatInstalls(500), '500')
    assert.equal(formatInstalls(1500), '1.5K')
    assert.equal(formatInstalls(1_500_000), '1.5M')
  })
})

// ---- indexer 测试（文件系统）----
describe('indexer: 读写 index.json', () => {
  test('写入后能读回空索引', async () => {
    const tmp = join(TEST_REPO, '_tmp_index')
    await mkdir(tmp, { recursive: true })
    await writeIndex(tmp, createEmptyIndex())
    const idx = await readIndex(tmp)
    assert.equal(idx.version, 1)
    assert.equal(idx.skills.length, 0)
    await rm(tmp, { recursive: true, force: true })
  })

  test('addSkillEntry 按 name 去重（替换）', async () => {
    const tmp = join(TEST_REPO, '_tmp_dedup')
    await mkdir(tmp, { recursive: true })
    await writeIndex(tmp, createEmptyIndex())
    await addSkillEntry(tmp, {
      name: 'a',
      description: '',
      tags: [],
      group: '',
      type: 'skill',
      path: 'skills/a/SKILL.md',
      version: '0.1.0',
      contentHash: 'h1',
    })
    await addSkillEntry(tmp, {
      name: 'a',
      description: 'updated',
      tags: [],
      group: '',
      type: 'skill',
      path: 'skills/a/SKILL.md',
      version: '0.1.0',
      contentHash: 'h2',
    })
    const idx = await readIndex(tmp)
    assert.equal(idx.skills.length, 1, '同 name 应去重为 1 条')
    assert.equal(idx.skills[0].description, 'updated')
    assert.equal(idx.skills[0].contentHash, 'h2')
    await rm(tmp, { recursive: true, force: true })
  })
})

// ---- git-ops 测试 ----
describe('git-ops: init + commit', () => {
  before(async () => {
    await rm(TEST_REPO, { recursive: true, force: true })
  })

  test('initRepo 创建 git 仓库 + index.json', async () => {
    await initRepo(TEST_REPO)
    const status = await getGitStatus(TEST_REPO)
    assert.ok(status.isRepo, '应是 git 仓库')
    await access(join(TEST_REPO, 'index.json'))
    await access(join(TEST_REPO, '.gitignore'))
  })

  test('commitAll 提交初始文件', async () => {
    await commitAll(TEST_REPO, 'init: 初始化仓库')
    const status = await getGitStatus(TEST_REPO)
    assert.ok(status.commitCount >= 1, '应有至少 1 条 commit')
  })

  test('commitAll 无变更时抛错', async () => {
    await assert.rejects(
      () => commitAll(TEST_REPO, '空提交'),
      /没有变更/,
    )
  })

  test('pushWithRebase 无 remote 时抛错', async () => {
    await assert.rejects(
      () => pushWithRebase(TEST_REPO),
      /未配置 remote/,
    )
  })
})

// ---- git push 测试（本地 bare 仓库模拟 remote）----
describe('git-ops: push 到 bare remote', () => {
  const BARE_REMOTE = resolve(__dirname, '..', 'test-bare-remote.git')
  const PUSH_REPO = resolve(__dirname, '..', 'test-push-repo')

  before(async () => {
    // 清理旧环境
    await rm(BARE_REMOTE, { recursive: true, force: true })
    await rm(PUSH_REPO, { recursive: true, force: true })

    // 创建 bare 仓库作为 remote
    await execAsync(`git init --bare "${BARE_REMOTE}"`)
  })

  test('pushWithRebase 推送到 bare remote', { timeout: 30000 }, async () => {
    // 初始化工作仓库
    await initRepo(PUSH_REPO)
    await commitAll(PUSH_REPO, 'init: push 测试仓库')

    // 添加 bare 仓库为 origin
    await execAsync(`git -C "${PUSH_REPO}" remote add origin "${BARE_REMOTE}"`)

    // 首次 push
    await pushWithRebase(PUSH_REPO)

    // 验证 bare 仓库收到 commit
    const { stdout } = await execAsync(`git -C "${BARE_REMOTE}" log --oneline`)
    assert.ok(stdout.includes('push 测试仓库'), 'bare remote 应包含推送的 commit')
    console.log(`  bare remote log:\n${stdout.trim().split('\n').map(l => '    ' + l).join('\n')}`)
  })

  test('push 后再 commit + push 增量推送', { timeout: 30000 }, async () => {
    // 新增一个文件并 commit
    await writeFile(join(PUSH_REPO, 'skills', 'test.md'), '# Test\n', 'utf-8')
    await commitAll(PUSH_REPO, 'feat: add test skill')

    // 再次 push
    await pushWithRebase(PUSH_REPO)

    // bare remote 应有 2 条 commit
    const { stdout } = await execAsync(`git -C "${BARE_REMOTE}" log --oneline`)
    const lines = stdout.trim().split('\n')
    assert.ok(lines.length >= 2, 'bare remote 应有至少 2 条 commit')
    assert.ok(stdout.includes('add test skill'), '应包含增量 commit')
    console.log(`  增量推送后 bare remote 有 ${lines.length} 条 commit`)
  })

  // 清理
  test('清理 push 测试环境', async () => {
    await rm(BARE_REMOTE, { recursive: true, force: true })
    await rm(PUSH_REPO, { recursive: true, force: true })
  })
})

// ---- 网络测试: skills.sh 搜索 ----
describe('网络: skills.sh 搜索', () => {
  test('searchSkills 返回结果', { timeout: 30000 }, async () => {
    const results = await searchSkills('react', 3)
    assert.ok(results.length > 0, '应返回至少 1 条结果')
    assert.ok(results[0].name, '结果应有 name')
    assert.ok(results[0].source, '结果应有 source')
    console.log(`  搜索到 ${results.length} 条，第一条: ${results[0].name}`)
  })
})

// ---- 安装测试: 真实 clone ----
describe('网络: 安装真实 skill', () => {
  test('installSkill clone + 复制 + hash', { timeout: 120000 }, async () => {
    const result = await installSkill(
      'vercel-labs/agent-skills',
      'vercel-react-best-practices',
      TEST_REPO,
    )
    assert.ok(result.entry.name, '应有 name')
    assert.ok(
      result.entry.contentHash.startsWith('sha256:'),
      'contentHash 应是 sha256 前缀',
    )
    assert.ok(result.entry.origin, '应有 origin')
    assert.equal(result.entry.origin!.adapter, 'vercel-skills')

    // 文件确实存在
    await access(join(TEST_REPO, 'skills', result.entry.name, 'SKILL.md'))

    // 更新 index
    await addSkillEntry(TEST_REPO, result.entry)
    const idx = await readIndex(TEST_REPO)
    assert.ok(
      idx.skills.some((s) => s.name === result.entry.name),
      'index.json 应含该 skill',
    )
    console.log(`  安装成功: ${result.entry.name} (${result.entry.contentHash.slice(0, 20)}...)`)
  })
})

// ---- 端到端 ----
describe('端到端: search → install → index → commit', () => {
  test('完整链路', { timeout: 120000 }, async () => {
    const results = await searchSkills('tdd', 3)
    assert.ok(results.length > 0)
    const target = results[0]
    console.log(`  搜索 tdd → ${target.name} (${target.source})`)

    const result = await installSkill(target.source, target.name, TEST_REPO)
    await addSkillEntry(TEST_REPO, result.entry)

    const idx = await readIndex(TEST_REPO)
    assert.ok(idx.skills.some((s) => s.name === target.name))

    await commitAll(TEST_REPO, `feat: add skill ${target.name}`)
    const status = await getGitStatus(TEST_REPO)
    assert.ok(status.commitCount >= 2, '应有至少 2 条 commit')

    console.log(`  端到端完成，共 ${idx.skills.length} 个 skill，${status.commitCount} 条 commit`)
  })
})
