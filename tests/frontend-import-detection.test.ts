import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import { detectImportCandidate } from '../frontend/src/importDetection.ts'

describe('frontend import detection', () => {
  test('detects a dropped skill directory by SKILL.md path', () => {
    const result = detectImportCandidate([
      { name: 'SKILL.md', webkitRelativePath: 'my-skill/SKILL.md' },
      { name: 'notes.md', webkitRelativePath: 'my-skill/notes.md' },
    ])

    assert.deepEqual(result, {
      type: 'skill',
      name: 'my-skill',
      files: ['my-skill/SKILL.md', 'my-skill/notes.md'],
    })
  })

  test('detects a single markdown prompt instead of treating every md file as skill', () => {
    const result = detectImportCandidate([{ name: 'review.md' }])

    assert.deepEqual(result, {
      type: 'prompt',
      name: 'review',
      files: ['review.md'],
    })
  })

  test('detects json files as mcp config candidates', () => {
    const result = detectImportCandidate([{ name: 'github-server.json' }])

    assert.deepEqual(result, {
      type: 'mcp-config',
      name: 'github-server',
      files: ['github-server.json'],
    })
  })
})
