/**
 * NpmSkillsAdapter — 通过 npm registry 搜索 MCP server 包
 *
 * API: GET https://registry.npmjs.org/-/v1/search?text=keywords:mcp&size=20
 */
import type { SourceAdapter, SearchResult, InstallResult } from './base.js'
import { registerAdapter } from './base.js'

const NPM_REGISTRY = 'https://registry.npmjs.org'

class NpmSkillsAdapter implements SourceAdapter {
  name = 'npm'
  contentType = 'mcp' as const

  async search(query: string, opts?: { limit?: number }): Promise<SearchResult[]> {
    const limit = opts?.limit || 10
    const keywords = query ? `keywords:mcp ${query}` : 'keywords:mcp'
    const url = `${NPM_REGISTRY}/-/v1/search?text=${encodeURIComponent(keywords)}&size=${limit}`

    try {
      const res = await fetch(url, {
        headers: { 'Accept': 'application/json' },
      })
      if (!res.ok) return []

      const data = await res.json() as { objects?: Array<{ package: { name: string; description?: string; version: string; keywords?: string[] } }> }
      return (data.objects || []).map(obj => ({
        name: obj.package.name,
        description: obj.package.description || '',
        type: 'mcp',
        source: `npm:${obj.package.name}`,
        tags: obj.package.keywords || [],
        adapter: 'npm',
      }))
    } catch {
      return []
    }
  }

  async list(opts?: { limit?: number }): Promise<SearchResult[]> {
    return this.search('', opts)
  }

  async install(id: string, opts: { mode: 'local' | 'remote' | 'auto' }): Promise<InstallResult> {
    // npm 包的安装主要是 remote（登记 sources.json），运行时 npm install
    return {
      type: 'remote',
      source: {
        id: `npm-${id.replace('/', '-')}`,
        name: id,
        type: 'mcp',
        adapter: 'npm',
        url: `https://www.npmjs.com/package/${id}`,
        installCmd: `npm install ${id}`,
        tags: ['npm'],
        addedAt: new Date().toISOString(),
      },
    }
  }
}

const adapter = new NpmSkillsAdapter()
registerAdapter(adapter)
export default adapter
