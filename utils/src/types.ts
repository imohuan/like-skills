// like-skills 核心类型定义

/** skills.sh 搜索结果条目 */
export interface SearchSkill {
  id: string // "owner/repo/skillName"
  skillId: string
  name: string
  installs: number
  source: string // "owner/repo"
}

/** 仓库索引条目（index.json 中的单项） */
export interface IndexEntry {
  name: string
  description: string
  tags: string[]
  group: string
  type: 'skill' | 'prompt' | 'mcp-config' | 'mcp-code'
  path: string
  version: string
  contentHash: string
  origin?: SkillOrigin
}

/** 远程来源信息（从外部下载的条目带） */
export interface SkillOrigin {
  adapter: string
  url: string
  originalPath: string
  syncedAt: string
  updatable: boolean
}

/** index.json 完整结构 */
export interface IndexFile {
  version: number
  updatedAt: string
  skills: IndexEntry[]
  prompts: IndexEntry[]
  mcp: IndexEntry[]
}

/** 扫描发现的 skill（discoverSkills 返回） */
export interface DiscoveredSkill {
  name: string
  description: string
  path: string // 相对 baseDir 的路径
  fullPath: string // 绝对路径
}

/** 安装结果 */
export interface InstallResult {
  entry: IndexEntry
  files: string[] // 写入的文件路径列表
}

/** 创建空索引 */
export function createEmptyIndex(): IndexFile {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    skills: [],
    prompts: [],
    mcp: [],
  }
}
