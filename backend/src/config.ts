import os from 'node:os'
import path from 'node:path'

function expandHomeDir(value: string, homeDir = os.homedir()) {
  if (value === '~') return homeDir
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homeDir, value.slice(2))
  return value
}

// 运行时根目录（所有持久化数据存这里）
export const RUNTIME_ROOT = path.resolve(
  expandHomeDir(process.env.LIKE_SKILLS_ROOT_DIR || path.join(os.homedir(), '.like-skills'))
)

export const CONFIG_FILE = path.join(RUNTIME_ROOT, 'config.json')
export const REPOS_DIR = path.join(RUNTIME_ROOT, 'repos')
export const BACKUPS_DIR = path.join(RUNTIME_ROOT, 'backups')

// 服务端口
export const PORT = parseInt(process.env.PORT || '3121', 10)

// 前端构建产物路径（开发时找 ../../frontend/dist，发布后找 process.cwd() 下的）
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const FRONTEND_DIST = [
  path.resolve(__dirname, '../../frontend/dist'),
  path.resolve(process.cwd(), 'frontend/dist'),
].find(dir => fs.existsSync(path.join(dir, 'index.html'))) || ''
