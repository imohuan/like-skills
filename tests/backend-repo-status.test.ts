import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { isAbsolute } from "node:path"
import { tmpdir } from "node:os"

test("POST /api/repos prepares local repo and /api/git/status reads real status", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-repo-status-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const Fastify = (await import("../backend/node_modules/fastify/fastify.js")).default
    const { ensureConfig } = await import("../backend/src/store/config.ts")
    const { registerRoutes } = await import("../backend/src/routes/index.ts")

    await ensureConfig()
    const app = Fastify({ logger: false })
    registerRoutes(app)

    const addResponse = await app.inject({
      method: "POST",
      url: "/api/repos",
      payload: { id: "main", name: "Main", url: "local" },
    })
    assert.equal(addResponse.statusCode, 200)

    await app.inject({ method: "POST", url: "/api/repos/main/switch" })

    const { existsSync } = await import("node:fs")
    assert.ok(existsSync(join(root, "repos", "main")))

    await writeFile(join(root, "repos", "main", "skills", "dirty.md"), "# dirty\n", "utf-8")

    const statusResponse = await app.inject({ method: "GET", url: "/api/git/status" })
    assert.equal(statusResponse.statusCode, 200)
    const status = statusResponse.json()
    // git init default branch can be master or main depending on git config
    assert.ok(status.branch === "master" || status.branch === "main")
    assert.equal(status.isClean, false)

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("GET /api/repos includes full local path", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-repo-path-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const Fastify = (await import("../backend/node_modules/fastify/fastify.js")).default
    const { ensureConfig } = await import(`../backend/src/store/config.ts?repo-path=${Date.now()}`)
    const { registerRoutes } = await import(`../backend/src/routes/index.ts?repo-path=${Date.now()}`)

    await ensureConfig()
    const app = Fastify({ logger: false })
    registerRoutes(app)

    await app.inject({
      method: "POST",
      url: "/api/repos",
      payload: { id: "main", name: "Main", url: "local" },
    })

    const response = await app.inject({ method: "GET", url: "/api/repos" })
    assert.equal(response.statusCode, 200)
    assert.ok(isAbsolute(response.json().repos[0].localPath))
    assert.ok(response.json().repos[0].localPath.endsWith(join("repos", "main")))

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("publish skips pull when configured upstream branch does not exist yet", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-publish-no-upstream-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const { ensureConfig, addRepo, setActiveRepo } = await import(`../backend/src/store/config.ts?publish-no-upstream=${Date.now()}`)
    const { initRepo, repoPath } = await import(`../backend/src/core/repo.ts?publish-no-upstream=${Date.now()}`)
    const { publish } = await import(`../backend/src/core/publisher.ts?publish-no-upstream=${Date.now()}`)

    await ensureConfig()
    await addRepo({ id: "no-upstream", name: "No Upstream", url: "local", active: false, addedAt: new Date().toISOString() })
    await setActiveRepo("no-upstream")
    await initRepo("no-upstream")

    const remote = join(root, "remote.git")
    await mkdir(remote, { recursive: true })
    const { execFile } = await import("node:child_process")
    const { promisify } = await import("node:util")
    const execFileAsync = promisify(execFile)
    await execFileAsync("git", ["init", "--bare", remote])

    const dir = repoPath("no-upstream")
    await execFileAsync("git", ["-C", dir, "checkout", "-B", "main"])
    await execFileAsync("git", ["-C", dir, "remote", "add", "origin", remote])
    await execFileAsync("git", ["-C", dir, "config", "branch.main.remote", "origin"])
    await execFileAsync("git", ["-C", dir, "config", "branch.main.merge", "refs/heads/main"])
    await writeFile(join(dir, "skills", "dirty.md"), "# dirty\n", "utf-8")

    const result = await publish("no-upstream", "publish without upstream")
    assert.equal(result.success, true)

    const { stdout } = await execFileAsync("git", ["-C", remote, "show-ref", "refs/heads/main"])
    assert.match(stdout, /refs\/heads\/main/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("publish pushes an already committed clean repo", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-publish-clean-ahead-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const { ensureConfig, addRepo, setActiveRepo } = await import(`../backend/src/store/config.ts?publish-clean-ahead=${Date.now()}`)
    const { initRepo, repoPath } = await import(`../backend/src/core/repo.ts?publish-clean-ahead=${Date.now()}`)
    const { publish } = await import(`../backend/src/core/publisher.ts?publish-clean-ahead=${Date.now()}`)

    await ensureConfig()
    await addRepo({ id: "clean-ahead", name: "Clean Ahead", url: "local", active: false, addedAt: new Date().toISOString() })
    await setActiveRepo("clean-ahead")
    await initRepo("clean-ahead")

    const remote = join(root, "remote.git")
    await mkdir(remote, { recursive: true })
    const { execFile } = await import("node:child_process")
    const { promisify } = await import("node:util")
    const execFileAsync = promisify(execFile)
    await execFileAsync("git", ["init", "--bare", remote])

    const dir = repoPath("clean-ahead")
    await execFileAsync("git", ["-C", dir, "checkout", "-B", "main"])
    await execFileAsync("git", ["-C", dir, "remote", "add", "origin", remote])
    await writeFile(join(dir, "skills", "committed.md"), "# committed\n", "utf-8")
    await execFileAsync("git", ["-C", dir, "add", "-A"])
    await execFileAsync("git", ["-C", dir, "commit", "-m", "already committed"])

    const result = await publish("clean-ahead", "nothing new")
    assert.equal(result.success, true)

    const { stdout } = await execFileAsync("git", ["-C", remote, "log", "--oneline", "refs/heads/main"])
    assert.match(stdout, /already committed/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("publish refreshes status so pushed commits are no longer shown as ahead", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-publish-refresh-status-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const { ensureConfig, addRepo, setActiveRepo } = await import(`../backend/src/store/config.ts?publish-refresh=${Date.now()}`)
    const { initRepo, repoPath, getRepoStatus } = await import(`../backend/src/core/repo.ts?publish-refresh=${Date.now()}`)
    const { publish } = await import(`../backend/src/core/publisher.ts?publish-refresh=${Date.now()}`)

    await ensureConfig()
    await addRepo({ id: "refresh", name: "Refresh", url: "local", active: false, addedAt: new Date().toISOString() })
    await setActiveRepo("refresh")
    await initRepo("refresh")

    const remote = join(root, "remote.git")
    await mkdir(remote, { recursive: true })
    const { execFile } = await import("node:child_process")
    const { promisify } = await import("node:util")
    const execFileAsync = promisify(execFile)
    await execFileAsync("git", ["init", "--bare", remote])

    const dir = repoPath("refresh")
    await execFileAsync("git", ["-C", dir, "checkout", "-B", "main"])
    await execFileAsync("git", ["-C", dir, "remote", "add", "origin", remote])
    await writeFile(join(dir, "skills", "refresh.md"), "# refresh\n", "utf-8")

    const before = await getRepoStatus("refresh")
    assert.equal(before.isClean, false)

    const result = await publish("refresh", "publish refresh")
    assert.equal(result.success, true)

    const after = await getRepoStatus("refresh")
    assert.equal(after.isClean, true)
    assert.equal(after.ahead, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("git status reports clean commits that still need pushing", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-status-ahead-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const { ensureConfig, addRepo, setActiveRepo } = await import(`../backend/src/store/config.ts?status-ahead=${Date.now()}`)
    const { initRepo, repoPath, getRepoStatus } = await import(`../backend/src/core/repo.ts?status-ahead=${Date.now()}`)

    await ensureConfig()
    await addRepo({ id: "ahead", name: "Ahead", url: "local", active: false, addedAt: new Date().toISOString() })
    await setActiveRepo("ahead")
    await initRepo("ahead")

    const remote = join(root, "remote.git")
    await mkdir(remote, { recursive: true })
    const { execFile } = await import("node:child_process")
    const { promisify } = await import("node:util")
    const execFileAsync = promisify(execFile)
    await execFileAsync("git", ["init", "--bare", remote])

    const dir = repoPath("ahead")
    await execFileAsync("git", ["-C", dir, "checkout", "-B", "main"])
    await execFileAsync("git", ["-C", dir, "remote", "add", "origin", remote])
    await writeFile(join(dir, "skills", "ahead.md"), "# ahead\n", "utf-8")
    await execFileAsync("git", ["-C", dir, "add", "-A"])
    await execFileAsync("git", ["-C", dir, "commit", "-m", "ahead commit"])

    const status = await getRepoStatus("ahead")
    assert.equal(status.isClean, true)
    assert.equal(status.hasRemote, true)
    assert.equal(status.ahead, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("git status treats matching remote branch as not ahead even without tracking ref", async () => {
  const root = await mkdtemp(join(tmpdir(), "like-skills-status-no-tracking-"))
  try {
    process.env.LIKE_SKILLS_ROOT_DIR = root

    const { ensureConfig, addRepo, setActiveRepo } = await import(`../backend/src/store/config.ts?status-no-tracking=${Date.now()}`)
    const { initRepo, repoPath, getRepoStatus } = await import(`../backend/src/core/repo.ts?status-no-tracking=${Date.now()}`)

    await ensureConfig()
    await addRepo({ id: "no-tracking", name: "No Tracking", url: "local", active: false, addedAt: new Date().toISOString() })
    await setActiveRepo("no-tracking")
    await initRepo("no-tracking")

    const remote = join(root, "remote.git")
    await mkdir(remote, { recursive: true })
    const { execFile } = await import("node:child_process")
    const { promisify } = await import("node:util")
    const execFileAsync = promisify(execFile)
    await execFileAsync("git", ["init", "--bare", remote])

    const dir = repoPath("no-tracking")
    await execFileAsync("git", ["-C", dir, "checkout", "-B", "main"])
    await execFileAsync("git", ["-C", dir, "remote", "add", "origin", remote])
    await writeFile(join(dir, "skills", "same.md"), "# same\n", "utf-8")
    await execFileAsync("git", ["-C", dir, "add", "-A"])
    await execFileAsync("git", ["-C", dir, "commit", "-m", "same commit"])
    await execFileAsync("git", ["-C", dir, "push", "origin", "HEAD:main"])
    await execFileAsync("git", ["-C", dir, "config", "branch.main.remote", "origin"])
    await execFileAsync("git", ["-C", dir, "config", "branch.main.merge", "refs/heads/main"])
    await execFileAsync("git", ["-C", dir, "update-ref", "-d", "refs/remotes/origin/main"]).catch(() => {})

    const status = await getRepoStatus("no-tracking")
    assert.equal(status.isClean, true)
    assert.equal(status.hasRemote, true)
    assert.equal(status.ahead, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
