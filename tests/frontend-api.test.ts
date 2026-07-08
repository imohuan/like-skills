import { test } from 'node:test'
import assert from 'node:assert/strict'

test('switchRepo sends POST without an empty JSON body', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const oldFetch = globalThis.fetch

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify({
      repo: { id: 'repo-one', name: 'Repo One', url: 'local', active: true },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const { default: api } = await import(`../frontend/src/api.ts?switch-no-body=${Date.now()}`)
    await api.switchRepo('repo-one')

    assert.equal(calls[0].url, '/api/repos/repo-one/switch')
    assert.equal(calls[0].init?.method, 'POST')
    assert.equal(calls[0].init?.body, undefined)
    assert.equal((calls[0].init?.headers as Record<string, string> | undefined)?.['Content-Type'], undefined)
  } finally {
    globalThis.fetch = oldFetch
  }
})
