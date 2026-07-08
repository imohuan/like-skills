import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

test("rollback restores original MCP json after later install failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-rollback-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root
    const { writeJsonFile, readJsonFile, withFileBackup } = await import("../backend/src/adapters/target/base.ts")

    const configPath = join(root, "mcp.json")
    await mkdir(root, { recursive: true })
    await writeFile(configPath, JSON.stringify({ mcpServers: { old: { command: "old" } } }, null, 2), "utf-8")

    await assert.rejects(async () => {
      await withFileBackup([configPath], async () => {
        await writeJsonFile(configPath, { mcpServers: { old: { command: "old" }, new: { command: "new" } } })
        throw new Error("simulate later failure")
      })
    }, /simulate later failure/)

    const restored = JSON.parse(await readFile(configPath, "utf-8"))
    assert.deepEqual(restored, { mcpServers: { old: { command: "old" } } })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
