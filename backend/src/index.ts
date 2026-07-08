/**
 * Like Skills 后台服务 — Fastify HTTP 服务器
 *
 * 职责：API 路由 + 静态前端文件 serve + SPA fallback
 */
import Fastify from 'fastify'
import cors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import { PORT, FRONTEND_DIST } from './config.js'
import { ensureConfig } from './store/config.js'
import { registerRoutes } from './routes/index.js'

const app = Fastify({ logger: false })

// CORS
await app.register(cors, { origin: true })

// 静态文件 serve（前端构建产物）
if (FRONTEND_DIST) {
  await app.register(fastifyStatic, {
    root: FRONTEND_DIST,
    prefix: '/',
    wildcard: false,
  })

  // SPA fallback：非 /api 非 /info 请求返回 index.html
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api') || req.url === '/info') {
      return reply.status(404).send({ error: 'Not found' })
    }
    return reply.sendFile('index.html')
  })
} else {
  console.warn('[like-skills] frontend/dist not found, running API-only mode')
}

// Health & identity
app.get('/api/health', async () => ({ status: 'ok', uptime: process.uptime() }))
app.get('/info', async (_req, reply) => {
  reply.type('text/plain').send('like-skills')
})

// API 路由
registerRoutes(app)

// 启动
try {
  await ensureConfig()
  await app.listen({ port: PORT, host: '0.0.0.0' })
  console.log(`[like-skills] Server running on http://localhost:${PORT}`)
} catch (err) {
  console.error('[like-skills] Failed to start:', err)
  process.exit(1)
}
