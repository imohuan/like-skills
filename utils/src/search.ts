import type { SearchSkill } from './types.js'

const SEARCH_API_BASE = 'https://skills.sh'

/**
 * 搜索 skills.sh 上的技能
 * @param query 搜索关键词
 * @param limit 返回数量上限（默认 10）
 */
export async function searchSkills(
  query: string,
  limit = 10,
): Promise<SearchSkill[]> {
  if (!query.trim()) {
    throw new Error('搜索关键词不能为空')
  }

  const url = `${SEARCH_API_BASE}/api/search?q=${encodeURIComponent(query)}&limit=${limit}`

  let res: Response
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json' },
    })
  } catch (e) {
    throw new Error(`skills.sh 网络请求失败: ${(e as Error).message}`)
  }

  if (!res.ok) {
    throw new Error(`skills.sh 搜索失败: HTTP ${res.status} ${res.statusText}`)
  }

  const data = (await res.json()) as { skills: SearchSkill[]; count: number }
  return data.skills
}

/** 格式化安装数显示（1.2K / 1M） */
export function formatInstalls(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}
