import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

async function makeApp(root: string) {
  process.env.LIKE_SKILLS_ROOT_DIR = root
  const Fastify = (await import("../backend/node_modules/fastify/fastify.js")).default
  const { ensureConfig, addRepo, setActiveRepo } = await import("../backend/src/store/config.ts")
  const { initRepo } = await import("../backend/src/core/repo.ts")
  const { registerRoutes } = await import("../backend/src/routes/index.ts")

  await ensureConfig()
  await addRepo({ id: "main", name: "Main", url: "local", active: false, addedAt: new Date().toISOString() })
  await setActiveRepo("main")
  await initRepo("main")

  const app = Fastify({ logger: false })
  registerRoutes(app)
  return app
}

test("POST /api/import imports a skill from an absolute source path", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-import-route-"))
  try {
    const source = join(root, "source-skill")
    await mkdir(source, { recursive: true })
    await writeFile(join(source, "SKILL.md"), "---\nname: demo-skill\ndescription: Demo skill\n---\n\n# Demo\n", "utf-8")

    const app = await makeApp(root)
    const response = await app.inject({
      method: "POST",
      url: "/api/import",
      payload: { sourcePath: source },
    })

    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.entry.name, "demo-skill")
    assert.equal(body.entry.type, "skill")
    assert.equal(body.conflicts, false)

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
