import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const SHARED_ROOT = join(tmpdir(), `like-skills-routes-${Date.now()}`)
process.env.LIKE_SKILLS_ROOT_DIR = SHARED_ROOT

test('POST /api/repos returns the repo it stored', async () => {
  const root = SHARED_ROOT

  try {
    const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
    const { registerRoutes } = await import('../backend/src/routes/index.ts')
    const { ensureConfig } = await import('../backend/src/store/config.ts')

    await ensureConfig()
    const app = Fastify({ logger: false })
    registerRoutes(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { id: 'main', name: '主技能仓库', url: 'local' },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(response.json().repo.id, 'main')
    assert.equal(response.json().repo.name, '主技能仓库')
    assert.equal(response.json().repo.url, 'local')
    assert.equal(response.json().repo.active, true)
    assert.ok(response.json().repo.localPath)

    await app.close()
  } finally {}
})

test('POST /api/repos makes the first repo active so repo-scoped APIs work', async () => {
  const root = join(tmpdir(), `like-skills-first-repo-active-${Date.now()}`)
  process.env.LIKE_SKILLS_ROOT_DIR = root

  try {
    const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
    const { registerRoutes } = await import(`../backend/src/routes/index.ts?first-active=${Date.now()}`)
    const { ensureConfig } = await import(`../backend/src/store/config.ts?first-active=${Date.now()}`)

    await ensureConfig()
    const app = Fastify({ logger: false })
    registerRoutes(app)

    await app.inject({
      method: 'POST',
      url: '/api/repos',
      payload: { id: 'first', name: 'First', url: 'local' },
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/presets',
      payload: {
        id: 'preset-one',
        name: 'Preset One',
        description: '',
        tags: [],
        repoId: 'first',
        items: [],
        source: 'manual',
        platform: '',
        scope: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    })

    assert.equal(response.statusCode, 200)
    assert.equal(response.json().id, 'preset-one')

    await app.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('POST /api/install installs the requested preset through target adapters', async () => {
  const root = SHARED_ROOT

  try {
    const Fastify = (await import('../backend/node_modules/fastify/fastify.js')).default
    const { registerRoutes } = await import(`../backend/src/routes/index.ts?install-route-test=${Date.now()}`)
    const { ensureConfig, addRepo, setActiveRepo } = await import('../backend/src/store/config.ts')
    const { registerTargetAdapter } = await import('../backend/src/adapters/target/base.ts')

    await ensureConfig()
    await addRepo({ id: 'main', name: '主技能仓库', url: 'local', active: false, addedAt: new Date().toISOString() })
    await setActiveRepo('main')

    const repoDir = join(root, 'repos', 'main')
    await mkdir(join(repoDir, 'skills', 'frontend-design'), { recursive: true })
    await writeFile(join(repoDir, 'skills', 'frontend-design', 'SKILL.md'), '---\nname: frontend-design\ndescription: frontend\n---\n', 'utf-8')
    await writeFile(join(repoDir, 'index.json'), JSON.stringify({
      version: 1,
      updatedAt: new Date().toISOString(),
      skills: [{
        name: 'frontend-design',
        description: 'frontend',
        tags: [],
        group: '',
        type: 'skill',
        path: 'skills/frontend-design/SKILL.md',
        version: '1.0.0',
        contentHash: 'sha256:test',
      }],
      prompts: [],
      mcp: [],
    }), 'utf-8')
    await writeFile(join(repoDir, 'presets.json'), JSON.stringify({
      version: 1,
      presets: [{
        id: 'frontend-kit',
        name: '前端开发套件',
        description: '',
        tags: [],
        repoId: 'main',
        items: [{ type: 'skill', name: 'frontend-design', version: '1.0.0', contentHash: 'sha256:test' }],
        source: 'manual',
        platform: '',
        scope: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }],
    }), 'utf-8')

    registerTargetAdapter({
      name: 'fake-target',
      label: 'Fake Target',
      async detect() { return { installed: true, path: root } },
      paths() { return { skillDir: root, mcpConfigPath: join(root, 'mcp.json') } },
      supportedPromptForms() { return ['skill'] },
      defaultPromptForm() { return 'skill' },
      async installPreset(preset, entries) {
        const entry = entries.get('skill:frontend-design')
        return {
          platform: this.name,
          results: [{
            item: { type: preset.items[0].type, name: preset.items[0].name },
            status: entry ? 'installed' : 'failed',
            message: entry?.path,
          }],
        }
      },
      async exportPreset() {
        throw new Error('not used')
      },
    })

    const app = Fastify({ logger: false })
    registerRoutes(app)

    const response = await app.inject({
      method: 'POST',
      url: '/api/install',
      payload: { presetId: 'frontend-kit', platforms: ['fake-target'], scope: 'global', backup: false },
    })

    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), [{
      platform: 'fake-target',
      results: [{
        item: { type: 'skill', name: 'frontend-design' },
        status: 'installed',
        message: 'skills/frontend-design/SKILL.md',
      }],
    }])

    await app.close()
  } finally {}
})

test('cleanup backend route temp dir', async () => {
  await rm(SHARED_ROOT, { recursive: true, force: true })
})
