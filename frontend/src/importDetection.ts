export type ImportType = 'skill' | 'prompt' | 'mcp-config' | 'mcp-code'

export interface DroppedFileLike {
  name: string
  webkitRelativePath?: string
}

export interface ImportCandidate {
  type: ImportType
  name: string
  files: string[]
}

function stripExtension(name: string): string {
  return name.replace(/\.(md|json|zip)$/i, '')
}

function normalizePath(file: DroppedFileLike): string {
  return file.webkitRelativePath || file.name
}

export function detectImportCandidate(files: DroppedFileLike[]): ImportCandidate | null {
  if (files.length === 0) return null

  const paths = files.map(normalizePath)
  const skillPath = paths.find(path => /(^|[/\\])SKILL\.md$/i.test(path))
  if (skillPath) {
    const parts = skillPath.split(/[/\\]/).filter(Boolean)
    const name = parts.length > 1 ? parts[parts.length - 2] : stripExtension(files[0].name)
    return { type: 'skill', name, files: paths }
  }

  const first = files[0]
  const firstPath = paths[0]
  const lower = first.name.toLowerCase()

  if (lower.endsWith('.json')) {
    return { type: 'mcp-config', name: stripExtension(first.name), files: [firstPath] }
  }

  if (lower.endsWith('.md')) {
    return { type: 'prompt', name: stripExtension(first.name), files: [firstPath] }
  }

  if (lower.endsWith('.zip')) {
    return { type: 'skill', name: stripExtension(first.name), files: [firstPath] }
  }

  return null
}
