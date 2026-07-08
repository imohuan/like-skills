import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

async function setup(root: string) {
  process.env.LIKE_SKILLS_ROOT_DIR = root
  const Fastify = (await import("../backend/node_modules/fastify/fastify.js")).default
  const { ensureConfig, addRepo, setActiveRepo } = await import("../backend/src/store/config.ts")
  const { initRepo } = await import("../backend/src/core/repo.ts")
  const { registerAdapter } = await import("../backend/src/adapters/source/base.ts")
  const { registerRoutes } = await import("../backend/src/routes/index.ts")

  await ensureConfig()
  await addRepo({ id: "main", name: "Main", url: "local", active: false, addedAt: new Date().toISOString() })
  await setActiveRepo("main")
  await initRepo("main")

  registerAdapter({
    name: "fake-source",
    contentType: "skill",
    async search(query: string) {
      return [{ name: `found-${query}`, description: "from fake source", type: "skill", source: "fake-id", tags: [], adapter: "fake-source" }]
    },
    async list() { return [] },
    async install(id: string) {
      return {
        type: "local",
        entry: {
          name: id,
          description: "installed from fake source",
          tags: [],
          group: "",
          type: "skill",
          path: `skills/${id}/SKILL.md`,
          version: "0.1.0",
          contentHash: "sha256:fake",
        },
        files: [{ path: `skills/${id}/SKILL.md`, content: "---\nname: fake-skill\ndescription: fake\n---\n" }],
      }
    },
  })

  const app = Fastify({ logger: false })
  registerRoutes(app)
  return app
}

test("market search uses selected SourceAdapter", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-market-search-"))
  try {
    const app = await setup(root)
    const response = await app.inject({ method: "GET", url: "/api/market/search?q=abc&adapter=fake-source" })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json()[0].name, "found-abc")
    assert.equal(response.json()[0].adapter, "fake-source")
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("market install writes local install result into index", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-market-install-"))
  try {
    const app = await setup(root)
    const response = await app.inject({
      method: "POST",
      url: "/api/market/install",
      payload: { adapter: "fake-source", id: "fake-skill" },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().name, "fake-skill")

    const indexResponse = await app.inject({ method: "GET", url: "/api/skills" })
    assert.equal(indexResponse.json()[0].name, "fake-skill")
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("market install accepts adapter-prefixed source ids", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-market-source-install-"))
  try {
    const app = await setup(root)
    const response = await app.inject({
      method: "POST",
      url: "/api/market/install",
      payload: { source: "fake-source:fake-skill" },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().name, "fake-skill")
    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("npm market search separates mcp keyword and query terms", async () => {
  const calls: string[] = []
  const oldFetch = globalThis.fetch
  globalThis.fetch = (async (url: string | URL | Request) => {
    calls.push(String(url))
    return new Response(JSON.stringify({ objects: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }) as typeof fetch

  try {
    const { default: adapter } = await import(`../backend/src/adapters/source/npm.ts?npm-query=${Date.now()}`)
    await adapter.search("tdd", { limit: 5 })
    const url = new URL(calls[0])
    assert.equal(url.searchParams.get("text"), "keywords:mcp tdd")
  } finally {
    globalThis.fetch = oldFetch
  }
})
