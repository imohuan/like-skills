/**
 * 管理工具本地配置 — ~/.like-skills/config.json
 *
 * 存储：仓库连接列表、平台 token、全局设置
 * Token 安全：优先系统 keychain，降级明文+警告
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { CONFIG_FILE, RUNTIME_ROOT } from '../config.js'

// ---- 类型 ----

export interface RepoConnection {
  id: string
  name: string
  url: string
  active: boolean
  addedAt: string
}

export interface TokenEntry {
  store: 'keychain' | 'plaintext'
  value: string | null  // keychain 模式为 null，plaintext 模式存明文
}

export interface AppSettings {
  defaultScope: 'global' | 'local'
  autoBackup: boolean
}

export interface AppConfig {
  version: number
  repos: RepoConnection[]
  tokens: Record<string, TokenEntry>
  settings: AppSettings
}

// ---- 默认配置 ----

const DEFAULT_CONFIG: AppConfig = {
  version: 1,
  repos: [],
  tokens: {},
  settings: {
    defaultScope: 'global',
    autoBackup: true,
  },
}

// ---- 运行时缓存 ----

let _config: AppConfig | null = null

// ---- 读 ----

export async function readConfig(): Promise<AppConfig> {
  if (_config) return _config
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf-8')
    _config = { ...DEFAULT_CONFIG, ...JSON.parse(raw) } as AppConfig
    return _config!
  } catch {
    _config = { ...DEFAULT_CONFIG }
    return _config
  }
}

// ---- 写 ----

export async function writeConfig(config?: AppConfig): Promise<void> {
  if (config) _config = config
  if (!_config) _config = { ...DEFAULT_CONFIG }
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true })
  await fs.writeFile(CONFIG_FILE, JSON.stringify(_config, null, 2))
}

// ---- Token ----

/**
 * 读取 token 实际值。
 * keychain 模式暂返回 null（TODO: 集成系统密钥库）。
 * plaintext 模式返回 config 中存储的明文值。
 */
export async function getToken(provider: string): Promise<string | null> {
  const config = await readConfig()
  const entry = config.tokens[provider]
  if (!entry) return null

  if (entry.store === 'keychain') {
    // TODO: 集成系统 keychain（macOS Keychain / Windows Credential Manager / Linux secret-service）
    // 当前降级处理：回退到环境变量
    const envKey = `${provider.toUpperCase()}_TOKEN`
    return process.env[envKey] || null
  }

  return entry.value
}

/**
 * 保存 token。
 * @param store 'keychain' 优先存系统密钥库；'plaintext' 降级明文
 */
export async function setToken(provider: string, value: string, store: 'keychain' | 'plaintext' = 'keychain'): Promise<void> {
  const config = await readConfig()
  config.tokens[provider] = { store, value: store === 'plaintext' ? value : null }
  await writeConfig(config)
}

export async function removeToken(provider: string): Promise<void> {
  const config = await readConfig()
  delete config.tokens[provider]
  await writeConfig(config)
}

// ---- 仓库连接 ----

export async function getRepos(): Promise<RepoConnection[]> {
  const config = await readConfig()
  return config.repos
}

export async function getActiveRepo(): Promise<RepoConnection | null> {
  const config = await readConfig()
  const active = config.repos.find(r => r.active)
  if (active) return active
  const first = config.repos[0]
  if (!first) return null
  first.active = true
  await writeConfig(config)
  return first
}

export async function addRepo(repo: RepoConnection): Promise<void> {
  const config = await readConfig()
  const shouldActivate = repo.active || !config.repos.some(r => r.active)
  repo.active = shouldActivate
  if (shouldActivate) config.repos.forEach(r => r.active = false)
  // 唯一 id 去重
  const existing = config.repos.findIndex(r => r.id === repo.id)
  if (existing >= 0) {
    config.repos[existing] = repo
  } else {
    config.repos.push(repo)
  }
  await writeConfig(config)
}

export async function removeRepo(id: string): Promise<void> {
  const config = await readConfig()
  config.repos = config.repos.filter(r => r.id !== id)
  await writeConfig(config)
}

export async function setActiveRepo(id: string): Promise<RepoConnection | null> {
  const config = await readConfig()
  const repo = config.repos.find(r => r.id === id)
  if (!repo) return null
  config.repos.forEach(r => r.active = r.id === id)
  await writeConfig(config)
  return repo
}

// ---- 设置 ----

export async function getSettings(): Promise<AppSettings> {
  const config = await readConfig()
  return config.settings
}

export async function updateSettings(settings: Partial<AppSettings>): Promise<void> {
  const config = await readConfig()
  config.settings = { ...config.settings, ...settings }
  await writeConfig(config)
}

// ---- 初始化 ----

/** 确保配置文件和目录存在 */
export async function ensureConfig(): Promise<AppConfig> {
  await fs.mkdir(RUNTIME_ROOT, { recursive: true })
  try {
    return await readConfig()
  } catch {
    await writeConfig(DEFAULT_CONFIG)
    return DEFAULT_CONFIG
  }
}
