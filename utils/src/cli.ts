import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { searchSkills, formatInstalls } from './search.js'
import { installSkill } from './installer.js'
import { addSkillEntry, readIndex } from './indexer.js'
import { initRepo, commitAll } from './git-ops.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const TEST_REPO = resolve(__dirname, '..', '..', 'test-repo')

async function cmdSearch(query: string): Promise<void> {
  console.log(`\n🔍 搜索 skills.sh: "${query}"\n`)
  const results = await searchSkills(query, 10)
  if (results.length === 0) {
    console.log('  无结果')
    return
  }
  results.forEach((s, i) => {
    console.log(
      `  ${i + 1}. ${s.name}  (${formatInstalls(s.installs)} installs)`,
    )
    console.log(`     source: ${s.source}`)
  })
}

async function cmdInstall(source: string, skillName: string): Promise<void> {
  console.log(`\n📦 安装 skill: ${skillName} from ${source}\n`)
  const result = await installSkill(source, skillName, TEST_REPO)
  console.log(`  ✅ 已安装: ${result.entry.name}`)
  console.log(`     path: ${result.entry.path}`)
  console.log(`     hash: ${result.entry.contentHash}`)
  console.log(`     desc: ${result.entry.description.slice(0, 80)}`)

  const index = await addSkillEntry(TEST_REPO, result.entry)
  console.log(`  📇 index.json 已更新，共 ${index.skills.length} 个 skill`)
}

async function cmdInit(): Promise<void> {
  console.log(`\n🔧 初始化测试仓库: ${TEST_REPO}\n`)
  await initRepo(TEST_REPO)
  console.log('  ✅ 已初始化')
}

async function cmdCommit(message: string): Promise<void> {
  console.log(`\n📝 git commit: ${message}\n`)
  await commitAll(TEST_REPO, message)
  console.log('  ✅ 已提交')
}

/** 端到端：init → search → install → index → commit */
async function cmdRun(): Promise<void> {
  console.log('=== 端到端测试 ===\n')

  await cmdInit()
  await cmdSearch('react')

  const results = await searchSkills('react', 3)
  if (results.length > 0) {
    const first = results[0]
    await cmdInstall(first.source, first.name)
    await cmdCommit(`feat: add skill ${first.name}`)
  }

  console.log('\n=== 完成 ===')
  const index = await readIndex(TEST_REPO)
  console.log('\n最终 index.json:')
  console.log(JSON.stringify(index, null, 2))
}

const [cmd, ...args] = process.argv.slice(2)

switch (cmd) {
  case 'search':
    await cmdSearch(args[0] || 'react')
    break
  case 'install':
    if (!args[0] || !args[1]) {
      console.error('用法: cli.ts install <source> <skillName>')
      process.exit(1)
    }
    await cmdInstall(args[0], args[1])
    break
  case 'init':
    await cmdInit()
    break
  case 'commit':
    await cmdCommit(args[0] || 'update')
    break
  case 'run':
    await cmdRun()
    break
  default:
    console.log(`like-skills utils CLI

用法:
  cli.ts search <query>            搜索 skills.sh
  cli.ts install <source> <name>   安装 skill 到 test-repo
  cli.ts init                      初始化 test-repo
  cli.ts commit <message>          git commit test-repo
  cli.ts run                       端到端测试
`)
}
